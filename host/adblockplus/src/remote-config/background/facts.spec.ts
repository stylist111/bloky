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

import * as ewe from "@eyeo/webext-ad-filtering-solution";
import type { FilterWithMetadata } from "@eyeo/webext-ad-filtering-solution";
import { ORIGIN_ID as EXPERIMENT_FILTER_ORIGIN } from "@eyeo-fragments/filter-experiments/shared";
import { hasActiveLicense } from "~/premium/background";
import { Prefs } from "../../../adblockpluschrome/lib/prefs.js";
import { Stats } from "../../../adblockpluschrome/lib/stats.js";
import { getFacts, start } from "./facts";

function userFilter(
  text: string,
  type: string,
  overrides: Partial<FilterWithMetadata> = {}
): FilterWithMetadata {
  return {
    text,
    enabled: true,
    slow: false,
    type,
    thirdParty: null,
    selector: null,
    csp: null,
    isAddHeader: false,
    ...overrides
  };
}

jest.mock("@eyeo/webext-ad-filtering-solution", () => ({
  filters: {
    getUserFilters: jest.fn()
  },
  subscriptions: {
    onAdded: { addListener: jest.fn() },
    onChanged: { addListener: jest.fn() },
    onRemoved: { addListener: jest.fn() }
  },
  remoteConfig: {
    updateFacts: jest.fn()
  }
}));

jest.mock("~/premium/background", () => ({
  hasActiveLicense: jest.fn(),
  emitter: { on: jest.fn() }
}));

jest.mock("../../../adblockpluschrome/lib/prefs.js", () => ({
  Prefs: {
    get: jest.fn(),
    set: jest.fn(),
    on: jest.fn(),
    untilLoaded: Promise.resolve()
  }
}));

jest.mock("../../../adblockpluschrome/lib/stats.js", () => ({
  Stats: {
    on: jest.fn()
  }
}));

describe("getFacts", () => {
  beforeEach(() => {
    (hasActiveLicense as jest.Mock).mockResolvedValue(false);
    (Prefs.get as jest.Mock).mockReturnValue(undefined);
    (ewe.filters.getUserFilters as jest.Mock).mockResolvedValue([]);
  });

  it("returns hasPremium from hasActiveLicense", async () => {
    (hasActiveLicense as jest.Mock).mockResolvedValue(true);
    const facts = await getFacts();
    expect(facts.hasPremium).toBe(true);
  });

  it("returns installDate from Prefs", async () => {
    (Prefs.get as jest.Mock).mockImplementation((key: string) =>
      key === "installDate" ? "2024-01-01" : undefined
    );
    const facts = await getFacts();
    expect(facts.installDate).toBe("2024-01-01");
  });

  it("returns blockedCount from Prefs", async () => {
    (Prefs.get as jest.Mock).mockImplementation((key: string) =>
      key === "blocked_total" ? 42 : undefined
    );
    const facts = await getFacts();
    expect(facts.blockedCount).toBe(42);
  });

  it("returns lastBlockthroughTagDate from Prefs", async () => {
    const timestamp = Date.now();
    (Prefs.get as jest.Mock).mockImplementation((key: string) =>
      key === "lastBlockthroughTagDate" ? timestamp : undefined
    );
    const facts = await getFacts();
    expect(facts.lastBlockthroughTagDate).toBe(timestamp);
  });

  it("returns lastBaitBlockedDate from Prefs", async () => {
    const timestamp = Date.now();
    (Prefs.get as jest.Mock).mockImplementation((key: string) =>
      key === "lastBaitBlockedDate" ? timestamp : undefined
    );
    const facts = await getFacts();
    expect(facts.lastBaitBlockedDate).toBe(timestamp);
  });

  it("returns partnerExtensionCoinstalled as true when partner extensions are found", async () => {
    (Prefs.get as jest.Mock).mockImplementation((key: string) =>
      key === "partnerExtensionFound"
        ? { extesnionsIdsFound: ["cfhdojbkjhnklbpkdaibdccddilifddb"] }
        : undefined
    );
    const facts = await getFacts();
    expect(facts.partnerExtensionCoinstalled).toBe(true);
  });

  it("returns partnerExtensionCoinstalled as false when no partner extensions are found", async () => {
    const facts = await getFacts();
    expect(facts.partnerExtensionCoinstalled).toBe(false);
  });

  it("returns customFiltersCount from ewe.filters.getUserFilters", async () => {
    (ewe.filters.getUserFilters as jest.Mock).mockResolvedValue([
      {
        text: "||example.com^",
        enabled: true,
        slow: false,
        type: "blocking",
        thirdParty: null,
        selector: null,
        csp: null,
        isAddHeader: false
      }
    ]);
    const facts = await getFacts();
    expect(facts.customFiltersCount).toBe(1);
  });

  it("returns customAllowlistingFiltersCount for enabled allowlisting filters the user added", async () => {
    (ewe.filters.getUserFilters as jest.Mock).mockResolvedValue([
      userFilter("@@||example.com^$document", "allowing", {
        metadata: { origin: "popup" }
      }),
      userFilter("@@||example.org^$document", "allowing", {
        metadata: { origin: "web" }
      }),
      userFilter("@@||example.net^$document", "allowing"),
      userFilter("@@||example.info^$document", "allowing", {
        enabled: false
      }),
      userFilter("||example.com^", "blocking", {
        metadata: { origin: "popup" }
      })
    ]);
    const facts = await getFacts();
    expect(facts.customAllowlistingFiltersCount).toBe(3);
  });

  it("does not count allowlisting filters added automatically", async () => {
    (ewe.filters.getUserFilters as jest.Mock).mockResolvedValue([
      userFilter("@@||example.com^$document", "allowing", {
        metadata: { origin: EXPERIMENT_FILTER_ORIGIN, flagId: "some-flag" }
      }),
      userFilter("@@||youtube.com^$document", "allowing", {
        metadata: { origin: "yt-auto", expiresByTabId: 1 }
      }),
      userFilter("@@||example.org^$document", "allowing", {
        metadata: { origin: "some-other-fragment" }
      })
    ]);
    const facts = await getFacts();
    expect(facts.customAllowlistingFiltersCount).toBe(0);
  });
});

describe("start", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("registers subscription listeners that trigger updateFacts", () => {
    start();

    expect(
      ewe.subscriptions.onAdded.addListener as jest.Mock
    ).toHaveBeenCalledWith(ewe.remoteConfig.updateFacts);
    expect(
      ewe.subscriptions.onChanged.addListener as jest.Mock
    ).toHaveBeenCalled();
    expect(
      ewe.subscriptions.onRemoved.addListener as jest.Mock
    ).toHaveBeenCalledWith(ewe.remoteConfig.updateFacts);
  });

  it("calls updateFacts when onChanged fires", async () => {
    start();
    const listener = (ewe.subscriptions.onChanged.addListener as jest.Mock).mock
      .calls[0][0];
    await listener();
    expect(ewe.remoteConfig.updateFacts as jest.Mock).toHaveBeenCalled();
  });
});

describe("active days", () => {
  const now = Date.UTC(2026, 10, 9, 12);
  const today = Math.floor(now / (24 * 60 * 60 * 1000));
  let dateNow: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    dateNow = jest.spyOn(Date, "now").mockReturnValue(now);
    (hasActiveLicense as jest.Mock).mockResolvedValue(false);
    (ewe.filters.getUserFilters as jest.Mock).mockResolvedValue([]);
  });

  afterEach(() => {
    dateNow.mockRestore();
  });

  function mockActiveDays(
    days: number[] | undefined,
    since: number = today - 100
  ): void {
    (Prefs.get as jest.Mock).mockImplementation((key: string) => {
      if (key === "activeDays") {
        return days;
      }
      return key === "activeDaysSince" ? since : undefined;
    });
  }

  async function flushPromises(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  function getBlockedTotalListener(): () => Promise<void> {
    start();
    const call = (Stats.on as jest.Mock).mock.calls.find(
      ([stat]) => stat === "blocked_total"
    );
    return call[1];
  }

  it("returns activeDaysLast28 counting only the last 28 days", async () => {
    mockActiveDays([today - 28, today - 27, today - 1, today]);
    const facts = await getFacts();
    expect(facts.activeDaysLast28).toBe(3);
  });

  it("returns activeDaysLast28 as 0 when nothing was blocked yet", async () => {
    mockActiveDays(undefined);
    const facts = await getFacts();
    expect(facts.activeDaysLast28).toBe(0);
  });

  it("returns activeDaysLast28 once 28 days have been tracked", async () => {
    mockActiveDays([today], today - 27);
    const facts = await getFacts();
    expect(facts.activeDaysLast28).toBe(1);
  });

  it("leaves out activeDaysLast28 until 28 days have been tracked", async () => {
    mockActiveDays([today], today - 26);
    const facts = await getFacts();
    expect(facts.activeDaysLast28).toBeUndefined();
  });

  it("leaves out activeDaysLast28 when tracking hasn't started", async () => {
    mockActiveDays([today], 0);
    const facts = await getFacts();
    expect(facts.activeDaysLast28).toBeUndefined();
  });

  it("stores the tracking start day on start", async () => {
    mockActiveDays(undefined, 0);
    start();
    await flushPromises();
    expect((Prefs.set as jest.Mock).mock.calls).toEqual([
      ["activeDaysSince", today]
    ]);
  });

  it("keeps an existing tracking start day", async () => {
    mockActiveDays(undefined, today - 5);
    start();
    await flushPromises();
    expect((Prefs.set as jest.Mock).mock.calls).toEqual([]);
  });

  it("records today on blocked_total, dropping days older than 28 days", async () => {
    mockActiveDays([today - 28, today - 3]);
    await getBlockedTotalListener()();
    await flushPromises();
    expect((Prefs.set as jest.Mock).mock.calls).toEqual([
      ["activeDays", [today - 3, today]]
    ]);
  });

  it("doesn't write when today is already recorded", async () => {
    mockActiveDays([today - 3, today]);
    await getBlockedTotalListener()();
    await flushPromises();
    expect((Prefs.set as jest.Mock).mock.calls).toEqual([]);
  });
});
