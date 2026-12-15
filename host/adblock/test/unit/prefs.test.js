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

vi.mock("@eyeo/webext-ad-filtering-solution", () => ({
  notifications: {
    getIgnoredCategories: vi.fn().mockReturnValue([]),
    toggleIgnoreCategory: vi.fn(),
    on: vi.fn(),
  },
}));

vi.mock("../../adblockplusui/adblockpluschrome/lib/messaging/events", () => ({
  installHandler: vi.fn(),
}));

vi.mock("../../adblockplusui/adblockpluschrome/lib/messaging/port", () => ({
  port: { on: vi.fn() },
}));

describe("Prefs", () => {
  let store;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    store = new Map();
    global.browser = {
      runtime: {
        onInstalled: {
          addListener: vi.fn(),
        },
      },
      storage: {
        local: {
          set: vi.fn(async (items) => {
            for (const [key, value] of Object.entries(items)) {
              store.set(key, value);
            }
          }),
          get: vi.fn(async (keys) => {
            if (keys === null) {
              return Object.fromEntries(store);
            }
            const keyList = Array.isArray(keys) ? keys : [keys];
            const result = {};
            for (const key of keyList) {
              if (store.has(key)) {
                result[key] = store.get(key);
              }
            }
            return result;
          }),
          remove: vi.fn(async (keys) => {
            const keyList = Array.isArray(keys) ? keys : [keys];
            for (const key of keyList) {
              store.delete(key);
            }
          }),
        },
        onChanged: {
          addListener: vi.fn(),
          hasListener: vi.fn().mockReturnValue(false),
        },
      },
    };
  });

  async function loadPrefs() {
    vi.resetModules();

    const { port } = await import("../../adblockplusui/adblockpluschrome/lib/messaging/port");
    const { Prefs } = await import("../../adblock-betafish/alias/prefs");
    await Prefs.untilLoaded;

    return { Prefs, port };
  }

  it("does not register a browser.storage.onChanged listener", async () => {
    await loadPrefs();

    expect(global.browser.storage.onChanged.addListener).not.toHaveBeenCalled();
  });

  it("updates value, emits change events, and persists to storage.local via Prefs.set, property assignment, prefs.set, and prefs.toggle", async () => {
    const { Prefs, port } = await loadPrefs();

    const onBlockedTotalChanged = vi.fn();
    const onShowStatsChanged = vi.fn();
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

    const prefsSetHandler = port.on.mock.calls.find(([event]) => event === "prefs.set")[1];
    await prefsSetHandler({ key: "blocked_total", value: 42 });
    expect(Prefs.blocked_total).toBe(42);
    expect(onBlockedTotalChanged).toHaveBeenCalledTimes(3);
    expect(store.get("pref:blocked_total")).toBe(42);

    const prefsToggleHandler = port.on.mock.calls.find(([event]) => event === "prefs.toggle")[1];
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
