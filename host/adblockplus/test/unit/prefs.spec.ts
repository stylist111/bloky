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

jest.mock("@eyeo/webext-ad-filtering-solution", () => ({
  notifications: {
    getIgnoredCategories: jest.fn().mockResolvedValue([]),
    toggleIgnoreCategory: jest.fn().mockResolvedValue(undefined),
    on: jest.fn()
  }
}));

jest.mock("~/core/messaging/background", () => ({
  installHandler: jest.fn(),
  port: { on: jest.fn() }
}));

jest.mock("../../src/info/background", () => ({
  info: {
    application: "chrome",
    platform: "chromium",
    platformVersion: "120.0"
  }
}));

describe("Prefs", () => {
  let store: Map<string, unknown>;

  beforeEach(() => {
    store = new Map<string, unknown>();
    (browser.storage.local.set as jest.Mock).mockImplementation(
      async (items: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(items)) {
          store.set(key, value);
        }
      }
    );
    (browser.storage.local.get as jest.Mock).mockImplementation(
      async (keys: string | string[] | null) => {
        if (keys === null) {
          return Object.fromEntries(store);
        }
        const keyList = Array.isArray(keys) ? keys : [keys];
        const result: Record<string, unknown> = {};
        for (const key of keyList) {
          if (store.has(key)) {
            result[key] = store.get(key);
          }
        }
        return result;
      }
    );
    (browser.storage.local.remove as jest.Mock).mockImplementation(
      async (keys: string | string[]) => {
        const keyList = Array.isArray(keys) ? keys : [keys];
        for (const key of keyList) {
          store.delete(key);
        }
      }
    );
  });

  async function loadPrefs(): Promise<{
    Prefs: any;
    port: { on: jest.Mock };
  }> {
    jest.resetModules();

    const ewe: any = await import("@eyeo/webext-ad-filtering-solution");
    ewe.notifications.getIgnoredCategories.mockResolvedValue([]);
    ewe.notifications.toggleIgnoreCategory.mockResolvedValue(undefined);

    const { port } = (await import("~/core/messaging/background")) as any;
    const { Prefs } = await import("../../adblockpluschrome/lib/prefs.js");
    await Prefs.untilLoaded;

    return { Prefs, port };
  }

  it("does not register a browser.storage.onChanged listener", async () => {
    await loadPrefs();

    expect(
      (browser.storage.onChanged as any).addListener
    ).not.toHaveBeenCalled();
  });

  it("updates value, emits change events, and persists to storage.local via Prefs.set, property assignment, prefs.set, and prefs.toggle", async () => {
    const { Prefs, port } = await loadPrefs();

    const onBlockedTotalChanged = jest.fn();
    const onShowStatsChanged = jest.fn();
    Prefs.on("blocked_total", onBlockedTotalChanged);
    Prefs.on("show_statsinicon", onShowStatsChanged);

    await Prefs.set("blocked_total", 10);
    expect(Prefs.blocked_total).toBe(10);
    expect(onBlockedTotalChanged).toHaveBeenCalledTimes(1);
    expect(store.get("pref:blocked_total")).toBe(10);

    Prefs.blocked_total = 25;
    expect(Prefs.blocked_total).toBe(25);
    expect(onBlockedTotalChanged).toHaveBeenCalledTimes(2);
    expect(store.get("pref:blocked_total")).toBe(25);

    const prefsSetHandler = port.on.mock.calls.find(
      ([event]: [string]) => event === "prefs.set"
    )[1];
    await prefsSetHandler({ key: "blocked_total", value: 42 });
    expect(Prefs.blocked_total).toBe(42);
    expect(onBlockedTotalChanged).toHaveBeenCalledTimes(3);
    expect(store.get("pref:blocked_total")).toBe(42);

    const prefsToggleHandler = port.on.mock.calls.find(
      ([event]: [string]) => event === "prefs.toggle"
    )[1];
    expect(Prefs.show_statsinicon).toBe(true);
    const toggled = await prefsToggleHandler({ key: "show_statsinicon" });
    expect(toggled).toBe(false);
    expect(Prefs.show_statsinicon).toBe(false);
    expect(onShowStatsChanged).toHaveBeenCalledTimes(1);
    expect(store.get("pref:show_statsinicon")).toBe(false);

    await Prefs.set("blocked_total", 0);
    expect(Prefs.blocked_total).toBe(0);
    expect(onBlockedTotalChanged).toHaveBeenCalledTimes(4);
    expect(store.has("pref:blocked_total")).toBe(false);
  });
});
