/*
 * This file is part of Adblock Plus <https://adblockplus.org/>,
 * Copyright (C) 2006-present eyeo GmbH
 *
 * Adblock Plus is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * Adblock Plus is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Adblock Plus.  If not, see <http://www.gnu.org/licenses/>.
 */

import { syncWaitTimeout } from "@eyeo-fragments/managed-installation";

const localFirstRunPageUrl = "chrome-extension://abp/first-run.html";
const remoteFirstRunPageUrl = "https://example.com/installed";
const updatesVersion = 2;
const adminInstallPageShownKey = "adminInstallPageShown";

const mockPrefs: Record<string, unknown> & {
  get: jest.Mock;
  set: jest.Mock;
} = {
  get: jest.fn(),
  set: jest.fn()
};
const mockSetNotifyUserCallback = jest.fn();
const mockShowProblemNotification = jest.fn();
const mockShowUpdatesNotification = jest.fn();

jest.mock("prefs", () => ({ Prefs: mockPrefs }), { virtual: true });

jest.mock(
  "subscriptionInit",
  () => ({ setNotifyUserCallback: mockSetNotifyUserCallback }),
  { virtual: true }
);

jest.mock("../../lib/notifications", () => ({
  showProblemNotification: mockShowProblemNotification,
  showUpdatesNotification: mockShowUpdatesNotification
}));

jest.mock("../../lib/prefs", () => ({ updatesVersion: 2 }));

const mockInfo = {
  addonName: "adblockpluschrome",
  addonVersion: "1.0",
  application: "chrome",
  applicationVersion: "1.0",
  platform: "chromium",
  platformVersion: "1.0"
};

jest.mock("../../src/info/background", () => ({ info: mockInfo }));

interface NotifyUserState {
  dataCorrupted?: boolean;
  firstRun?: boolean;
  reinitialized?: boolean;
}

type ExtensionInfo = Awaited<ReturnType<typeof browser.management.getSelf>>;
type PlatformInfo = Awaited<ReturnType<typeof browser.runtime.getPlatformInfo>>;
type Tab = Awaited<ReturnType<typeof browser.tabs.create>>;

function mockInstallType(installType: string): void {
  jest
    .spyOn(browser.management, "getSelf")
    .mockResolvedValue({ installType } as unknown as ExtensionInfo);
}

function mockEvent(): { addListener: jest.Mock; removeListener: jest.Mock } {
  return { addListener: jest.fn(), removeListener: jest.fn() };
}

function mockOs(os: string): void {
  browser.runtime.getPlatformInfo = jest
    .fn()
    .mockResolvedValue({ os } as unknown as PlatformInfo);
}

describe("init", () => {
  let createTab: jest.Mock;
  let getSynced: jest.Mock;
  let setSynced: jest.Mock;
  let onStorageChanged: ReturnType<typeof mockEvent>;
  let onDOMContentLoaded: ReturnType<typeof mockEvent>;
  let notifyUser: (state: NotifyUserState) => Promise<void>;

  async function loadFirstRunPage(): Promise<void> {
    await jest.advanceTimersByTimeAsync(0);
    const listeners = onDOMContentLoaded.addListener.mock.calls as Array<
      [(details: { tabId: number }) => void]
    >;
    for (const [listener] of listeners) {
      listener({ tabId: 1 });
    }
  }

  async function notifyUserAfterSyncWait(
    state: NotifyUserState
  ): Promise<void> {
    const notified = notifyUser(state);
    await jest.advanceTimersByTimeAsync(syncWaitTimeout);
    await loadFirstRunPage();
    await notified;
  }

  beforeEach(() => {
    jest.useFakeTimers();
    jest.resetModules();

    for (const key of Object.keys(mockPrefs)) {
      if (key !== "get" && key !== "set") {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete mockPrefs[key];
      }
    }
    Object.assign(mockPrefs, {
      last_updates_page_displayed: updatesVersion,
      remote_first_run_page_url: remoteFirstRunPageUrl,
      suppress_first_run_page: false
    });
    mockPrefs.get.mockReturnValue(false);
    mockPrefs.set.mockResolvedValue(undefined);
    mockInfo.platform = "chromium";

    createTab = jest.fn().mockResolvedValue({ id: 1 } as unknown as Tab);
    browser.tabs.create = createTab;
    browser.runtime.getURL = jest.fn().mockReturnValue(localFirstRunPageUrl);
    browser.i18n.getUILanguage = jest.fn().mockReturnValue("en-US");
    onDOMContentLoaded = mockEvent();
    Object.assign(browser, {
      webNavigation: {
        onDOMContentLoaded,
        onErrorOccurred: mockEvent()
      },
      webRequest: { onCompleted: mockEvent() }
    });
    getSynced = jest.fn().mockResolvedValue({});
    setSynced = jest.fn().mockResolvedValue(undefined);
    onStorageChanged = mockEvent();
    browser.storage.sync.get = getSynced;
    browser.storage.sync.set = setSynced;
    Object.assign(browser.storage, { onChanged: onStorageChanged });
    mockOs("linux");
    mockInstallType("normal");

    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { start } = require("../../lib/init");
    start();
    [[notifyUser]] = mockSetNotifyUserCallback.mock.calls;
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe("first run page", () => {
    it.each(["normal", "sideload", "development"])(
      "opens on first run for %s installs",
      async (installType) => {
        mockInstallType(installType);

        await notifyUser({ firstRun: true });

        expect(createTab).toHaveBeenCalledTimes(1);
        expect(createTab).toHaveBeenCalledWith({
          active: true,
          url: remoteFirstRunPageUrl
        });
        expect(getSynced).not.toHaveBeenCalled();
        expect(setSynced).not.toHaveBeenCalled();
      }
    );

    it("opens on first run for admin installs if it wasn't shown before", async () => {
      mockInstallType("admin");

      await notifyUserAfterSyncWait({ firstRun: true });

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(createTab).toHaveBeenCalledWith({
        active: true,
        url: remoteFirstRunPageUrl
      });
      expect(setSynced).toHaveBeenCalledWith({
        [adminInstallPageShownKey]: true
      });
    });

    it("opens the local page on first run for admin installs with a German locale", async () => {
      mockInstallType("admin");
      browser.i18n.getUILanguage = jest.fn().mockReturnValue("de");

      await notifyUserAfterSyncWait({ firstRun: true });

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(createTab).toHaveBeenCalledWith({
        active: true,
        url: localFirstRunPageUrl
      });
      expect(setSynced).toHaveBeenCalledWith({
        [adminInstallPageShownKey]: true
      });
    });

    it("waits for the synced data before opening for admin installs", async () => {
      mockInstallType("admin");

      const notified = notifyUser({ firstRun: true });
      await jest.advanceTimersByTimeAsync(syncWaitTimeout - 1);
      expect(createTab).not.toHaveBeenCalled();

      await jest.advanceTimersByTimeAsync(1);
      await loadFirstRunPage();
      await notified;
      expect(createTab).toHaveBeenCalledTimes(1);
    });

    it("writes the flag for admin installs only once the page has loaded", async () => {
      mockInstallType("admin");

      const notified = notifyUser({ firstRun: true });
      await jest.advanceTimersByTimeAsync(syncWaitTimeout);
      expect(createTab).toHaveBeenCalledTimes(1);
      expect(setSynced).not.toHaveBeenCalled();

      await loadFirstRunPage();
      await notified;
      expect(setSynced).toHaveBeenCalledWith({
        [adminInstallPageShownKey]: true
      });
    });

    it("doesn't open on first run for admin installs if it was shown before", async () => {
      mockInstallType("admin");
      getSynced.mockResolvedValue({ [adminInstallPageShownKey]: true });

      await notifyUser({ firstRun: true });

      expect(getSynced).toHaveBeenCalledWith(adminInstallPageShownKey);
      expect(createTab).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
      expect(mockShowUpdatesNotification).not.toHaveBeenCalled();
      expect(mockShowProblemNotification).not.toHaveBeenCalled();
    });

    it("doesn't open on first run for admin installs if the synced data arrives while waiting", async () => {
      mockInstallType("admin");

      const notified = notifyUser({ firstRun: true });
      await jest.advanceTimersByTimeAsync(1000);
      const [[onChanged]] = onStorageChanged.addListener.mock.calls;
      onChanged({ [adminInstallPageShownKey]: { newValue: true } }, "sync");
      await notified;
      await jest.advanceTimersByTimeAsync(syncWaitTimeout);

      expect(createTab).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("opens on first run for admin installs on Firefox without using the synced data", async () => {
      mockInstallType("admin");
      const getSelf = jest.spyOn(browser.management, "getSelf");
      mockInfo.platform = "gecko";

      await notifyUser({ firstRun: true });

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(createTab).toHaveBeenCalledWith({
        active: true,
        url: remoteFirstRunPageUrl
      });
      expect(getSelf).not.toHaveBeenCalled();
      expect(getSynced).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("opens on first run for admin installs if the synced data cannot be read", async () => {
      mockInstallType("admin");
      getSynced.mockRejectedValue(new Error("Not available"));

      const notified = notifyUser({ firstRun: true });
      await loadFirstRunPage();
      await notified;

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(createTab).toHaveBeenCalledWith({
        active: true,
        url: remoteFirstRunPageUrl
      });
    });

    it("opens on first run for admin installs if the synced data cannot be written", async () => {
      mockInstallType("admin");
      setSynced.mockRejectedValue(new Error("Quota exceeded"));

      await notifyUserAfterSyncWait({ firstRun: true });

      expect(createTab).toHaveBeenCalledTimes(1);
    });

    it("opens on first run if the install type cannot be determined", async () => {
      jest
        .spyOn(browser.management, "getSelf")
        .mockRejectedValue(new Error("Not available"));

      await notifyUser({ firstRun: true });

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(getSynced).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("opens the local page for admin installs if data corruption was detected and no notification can be shown", async () => {
      mockInstallType("admin");
      mockOs("android");

      await notifyUser({ dataCorrupted: true, firstRun: true });

      expect(createTab).toHaveBeenCalledTimes(1);
      expect(createTab).toHaveBeenCalledWith({
        active: false,
        url: localFirstRunPageUrl
      });
      expect(getSynced).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });

    it("doesn't open if suppressed by policy", async () => {
      mockPrefs.suppress_first_run_page = true;

      await notifyUser({ firstRun: true });

      expect(createTab).not.toHaveBeenCalled();
    });

    it("doesn't open for admin installs if suppressed by policy", async () => {
      mockInstallType("admin");
      mockPrefs.suppress_first_run_page = true;

      await notifyUser({ firstRun: true });

      expect(createTab).not.toHaveBeenCalled();
      expect(getSynced).not.toHaveBeenCalled();
      expect(setSynced).not.toHaveBeenCalled();
    });
  });

  describe("notifications", () => {
    it("shows the problem notification for admin installs if data corruption was detected", async () => {
      mockInstallType("admin");

      await notifyUser({ dataCorrupted: true });

      expect(mockShowProblemNotification).toHaveBeenCalledTimes(1);
      expect(createTab).not.toHaveBeenCalled();
    });

    it("shows the updates notification for admin installs", async () => {
      mockInstallType("admin");
      mockPrefs.last_updates_page_displayed = updatesVersion - 1;

      await notifyUser({});

      expect(mockShowUpdatesNotification).toHaveBeenCalledTimes(1);
      expect(createTab).not.toHaveBeenCalled();
    });
  });
});
