/**
 * This file is part of eyeo's managed-installation fragment,
 * Copyright (C) 2026-present eyeo GmbH

 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.

 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import browser from "webextension-polyfill";
import {
  isAdminInstall,
  markAdminInstallPageShown,
  shouldOpenAdminInstallPage,
  syncWaitTimeout,
} from "../../src/background/index.js";

const flagKey = "adminInstallPageShown";

describe("managed-installation background", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should return true for admin installs", async () => {
    browser.management.getSelf.mockResolvedValue({ installType: "admin" });

    expect(await isAdminInstall()).toBe(true);
  });

  it.each(["normal", "sideload", "development", "other"])(
    "should return false for %s installs",
    async (installType) => {
      browser.management.getSelf.mockResolvedValue({ installType });

      expect(await isAdminInstall()).toBe(false);
    },
  );

  it("should return false when the install type cannot be determined", async () => {
    browser.management.getSelf.mockRejectedValue(new Error("Not available"));

    expect(await isAdminInstall()).toBe(false);
  });

  describe("shouldOpenAdminInstallPage", () => {
    const { addListener, removeListener } = browser.storage.onChanged;

    function emitStorageChange(changes, areaName) {
      const [[listener]] = addListener.mock.calls;
      listener(changes, areaName);
    }

    beforeEach(() => {
      vi.useFakeTimers();
      browser.storage.sync.get.mockResolvedValue({});
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it("should return false without waiting if the flag is set", async () => {
      browser.storage.sync.get.mockResolvedValue({ [flagKey]: true });

      expect(await shouldOpenAdminInstallPage()).toBe(false);
      expect(browser.storage.sync.get).toHaveBeenCalledWith(flagKey);
      expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0][0]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("should return true if the flag doesn't arrive in time", async () => {
      const result = shouldOpenAdminInstallPage();
      let settled = false;
      void result.then(() => {
        settled = true;
      });

      await vi.advanceTimersByTimeAsync(syncWaitTimeout - 1);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(1);
      expect(await result).toBe(true);
      expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0][0]);
    });

    it("should return false if the flag arrives while waiting", async () => {
      const result = shouldOpenAdminInstallPage();
      await vi.advanceTimersByTimeAsync(1000);

      emitStorageChange({ [flagKey]: { newValue: true } }, "sync");

      expect(await result).toBe(false);
      expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0][0]);
      expect(vi.getTimerCount()).toBe(0);
    });

    it("should return false if the flag arrives while it is being read", async () => {
      let resolveGet;
      browser.storage.sync.get.mockReturnValue(
        new Promise((resolve) => {
          resolveGet = resolve;
        }),
      );

      const result = shouldOpenAdminInstallPage();
      emitStorageChange({ [flagKey]: { newValue: true } }, "sync");
      resolveGet({});

      expect(await result).toBe(false);
    });

    it.each([
      ["another storage area", { [flagKey]: { newValue: true } }, "local"],
      ["another key", { other: { newValue: true } }, "sync"],
      ["the flag being removed", { [flagKey]: { oldValue: true } }, "sync"],
    ])("should keep waiting on changes to %s", async (_, changes, areaName) => {
      const result = shouldOpenAdminInstallPage();
      await vi.advanceTimersByTimeAsync(1000);

      emitStorageChange(changes, areaName);
      await vi.advanceTimersByTimeAsync(syncWaitTimeout);

      expect(await result).toBe(true);
    });

    it("should return true without waiting if the flag cannot be read", async () => {
      browser.storage.sync.get.mockRejectedValue(new Error("Not available"));

      expect(await shouldOpenAdminInstallPage()).toBe(true);
      expect(removeListener).toHaveBeenCalledWith(addListener.mock.calls[0][0]);
      expect(vi.getTimerCount()).toBe(0);
    });
  });

  describe("markAdminInstallPageShown", () => {
    it("should set the flag", async () => {
      browser.storage.sync.set.mockResolvedValue();

      await markAdminInstallPageShown();

      expect(browser.storage.sync.set).toHaveBeenCalledWith({
        [flagKey]: true,
      });
    });

    it("should not throw if the flag cannot be written", async () => {
      browser.storage.sync.set.mockRejectedValue(new Error("Quota exceeded"));

      await expect(markAdminInstallPageShown()).resolves.toBeUndefined();
    });
  });
});
