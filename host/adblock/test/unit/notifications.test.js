/*
 * This file is part of AdBlock  <https://getadblock.com/>,
 * Copyright (C) 2013-present  Adblock, Inc.
 *
 * AdBlock is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * AdBlock is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with AdBlock.  If not, see <http://www.gnu.org/licenses/>.
 */

/* global global */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { syncWaitTimeout } from "@eyeo-fragments/managed-installation";

const suppressFirstRunPagePref = "suppress_first_run_page";
const adminInstallPageShownKey = "adminInstallPageShown";

const mockPrefs = {
  untilLoaded: Promise.resolve(),
  get: vi.fn(),
  [suppressFirstRunPagePref]: false,
};

vi.mock("prefs", () => ({ Prefs: mockPrefs }));

const mockInfo = {
  addonName: "ext-name",
  addonVersion: "1.1.1",
  application: "chrome",
  applicationVersion: "1.0",
  platform: "chromium",
  platformVersion: "1.0",
};

vi.mock("info", () => mockInfo);

// The managed-installation fragment imports the polyfill instead of using the
// global, so point it at the same mock
vi.mock("webextension-polyfill", () => ({ default: global.browser }));

vi.mock("../../adblock-betafish/telemetry/background", () => ({
  TELEMETRY: { untilLoaded: vi.fn(async () => "user-id") },
}));

describe("notifications", () => {
  let createTab;
  let getSelf;
  let getSynced;
  let setSynced;
  let addStorageListener;
  let onInstalled;

  function mockInstallType(installType) {
    getSelf.mockResolvedValue({ installType });
  }

  beforeEach(async () => {
    vi.resetModules();

    mockPrefs.get.mockReturnValue(false);
    mockPrefs[suppressFirstRunPagePref] = false;
    mockInfo.platform = "chromium";

    createTab = vi.fn();
    getSelf = vi.fn();
    getSynced = vi.fn(async () => ({}));
    setSynced = vi.fn(async () => {});
    addStorageListener = vi.fn();
    const addListener = vi.fn();
    Object.assign(global.browser, {
      i18n: { getUILanguage: vi.fn(() => "en-US") },
      management: { getSelf },
      runtime: { onInstalled: { addListener } },
      storage: {
        ...global.browser.storage,
        onChanged: { addListener: addStorageListener, removeListener: vi.fn() },
        sync: { get: getSynced, set: setSynced },
      },
      tabs: { create: createTab },
    });
    mockInstallType("normal");

    await import("../../adblock-betafish/notifications/background/notifications");
    [[onInstalled]] = addListener.mock.calls;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("/installed page", () => {
    it.each(["normal", "sideload", "development"])(
      "opens on install for %s installs",
      async (installType) => {
        mockInstallType(installType);

        await onInstalled({ reason: "install" });
        await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));

        const [[{ url }]] = createTab.mock.calls;
        expect(url.startsWith("https://getadblock.com/installed/?")).toBe(true);
        expect(new URL(url).searchParams.get("u")).toBe("user-id");
        expect(getSynced).not.toHaveBeenCalled();
        expect(setSynced).not.toHaveBeenCalled();
      },
    );

    it("opens on install for admin installs if it wasn't shown before", async () => {
      vi.useFakeTimers();
      mockInstallType("admin");

      const installed = onInstalled({ reason: "install" });
      await vi.advanceTimersByTimeAsync(syncWaitTimeout - 1);
      expect(createTab).not.toHaveBeenCalled();

      await vi.advanceTimersByTimeAsync(1);
      await installed;
      await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));

      const [[{ url }]] = createTab.mock.calls;
      expect(url.startsWith("https://getadblock.com/installed/?")).toBe(true);
      expect(setSynced).toHaveBeenCalledWith({
        [adminInstallPageShownKey]: true,
      });
    });

    it("writes the flag for admin installs only once the page was opened", async () => {
      vi.useFakeTimers();
      mockInstallType("admin");
      let resolveTab;
      createTab.mockReturnValue(
        new Promise((resolve) => {
          resolveTab = resolve;
        }),
      );

      const installed = onInstalled({ reason: "install" });
      await vi.advanceTimersByTimeAsync(syncWaitTimeout);
      await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));
      expect(setSynced).not.toHaveBeenCalled();

      resolveTab({ id: 1 });
      await installed;
      expect(setSynced).toHaveBeenCalledWith({
        [adminInstallPageShownKey]: true,
      });
    });

    it("doesn't write the flag for admin installs if the page cannot be opened", async () => {
      vi.useFakeTimers();
      mockInstallType("admin");
      createTab.mockRejectedValue(new Error("No window"));

      const installed = onInstalled({ reason: "install" });
      const rejected = expect(installed).rejects.toThrow("No window");
      await vi.advanceTimersByTimeAsync(syncWaitTimeout);
      await rejected;

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("doesn't open on install for admin installs if it was shown before", async () => {
      mockInstallType("admin");
      getSynced.mockResolvedValue({ [adminInstallPageShownKey]: true });

      await onInstalled({ reason: "install" });

      expect(getSelf).toHaveBeenCalledTimes(1);
      expect(getSynced).toHaveBeenCalledWith(adminInstallPageShownKey);
      expect(createTab).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("doesn't open on install for admin installs if the synced data arrives while waiting", async () => {
      vi.useFakeTimers();
      mockInstallType("admin");

      const installed = onInstalled({ reason: "install" });
      await vi.advanceTimersByTimeAsync(1000);
      const [[onChanged]] = addStorageListener.mock.calls;
      onChanged({ [adminInstallPageShownKey]: { newValue: true } }, "sync");
      await installed;
      await vi.advanceTimersByTimeAsync(syncWaitTimeout);

      expect(createTab).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("opens on install for admin installs on Firefox without using the synced data", async () => {
      mockInstallType("admin");
      mockInfo.platform = "gecko";

      await onInstalled({ reason: "install" });
      await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));

      expect(getSelf).not.toHaveBeenCalled();
      expect(getSynced).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("opens on install for admin installs if the synced data cannot be read", async () => {
      mockInstallType("admin");
      getSynced.mockRejectedValue(new Error("Not available"));

      await onInstalled({ reason: "install" });
      await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));
    });

    it("opens on install for admin installs if the synced data cannot be written", async () => {
      vi.useFakeTimers();
      mockInstallType("admin");
      setSynced.mockRejectedValue(new Error("Quota exceeded"));

      const installed = onInstalled({ reason: "install" });
      await vi.advanceTimersByTimeAsync(syncWaitTimeout);
      await installed;
      await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));
    });

    it("opens on install if the install type cannot be determined", async () => {
      getSelf.mockRejectedValue(new Error("Not available"));

      await onInstalled({ reason: "install" });
      await vi.waitFor(() => expect(createTab).toHaveBeenCalledTimes(1));
      expect(getSynced).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("doesn't open on update", async () => {
      await onInstalled({ reason: "update" });

      expect(createTab).not.toHaveBeenCalled();
    });

    it("doesn't open if suppressed by policy", async () => {
      mockPrefs[suppressFirstRunPagePref] = true;

      await onInstalled({ reason: "install" });

      expect(createTab).not.toHaveBeenCalled();
    });
  });
});
