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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ewe from "@eyeo/webext-ad-filtering-solution";
import type { FilterWithMetadata } from "@eyeo/webext-ad-filtering-solution";
import { ORIGIN_ID as EXPERIMENT_FILTER_ORIGIN } from "@eyeo-fragments/filter-experiments/shared";
import { Prefs } from "~/alias/prefs";
import { pausedFilterText1, pausedFilterText2 } from "../../pause/shared";
import { getFacts, start } from "./facts";

function userFilter(
  text: string,
  type: string,
  overrides: Partial<FilterWithMetadata> = {},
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
    ...overrides,
  };
}

const mockLicense = vi.hoisted(() => ({
  ready: vi.fn(),
  isActiveLicense: vi.fn(),
  licenseNotifier: { on: vi.fn() },
}));

const mockStats = vi.hoisted(() => ({
  on: vi.fn(),
}));

vi.mock("@eyeo/webext-ad-filtering-solution", () => ({
  filters: {
    getUserFilters: vi.fn(),
  },
  subscriptions: {
    onAdded: { addListener: vi.fn() },
    onChanged: { addListener: vi.fn() },
    onRemoved: { addListener: vi.fn() },
  },
  remoteConfig: {
    updateFacts: vi.fn(),
  },
}));

vi.mock("~/alias/prefs", () => ({
  Prefs: {
    get: vi.fn(),
    set: vi.fn(),
    on: vi.fn(),
    untilLoaded: Promise.resolve(),
  },
}));

vi.mock("~/picreplacement/check", () => ({
  License: mockLicense,
}));

vi.mock("../../../adblockplusui/adblockpluschrome/lib/stats", () => ({
  Stats: mockStats,
}));

describe("getFacts", () => {
  beforeEach(() => {
    mockLicense.ready.mockResolvedValue(undefined);
    mockLicense.isActiveLicense.mockResolvedValue(false);
    vi.mocked(Prefs).get.mockReturnValue(undefined);
    vi.mocked(ewe.filters.getUserFilters).mockResolvedValue([]);
  });

  it("returns hasPremium from License.isActiveLicense", async () => {
    mockLicense.isActiveLicense.mockResolvedValue(true);
    const facts = await getFacts();
    expect(facts.hasPremium).toBe(true);
  });

  it("returns installDate from Prefs", async () => {
    vi.mocked(Prefs).get.mockImplementation((key: string) =>
      key === "installDate" ? "2024-01-01" : undefined,
    );
    const facts = await getFacts();
    expect(facts.installDate).toBe("2024-01-01");
  });

  it("returns blockedCount from Prefs", async () => {
    vi.mocked(Prefs).get.mockImplementation((key: string) =>
      key === "blocked_total" ? 42 : undefined,
    );
    const facts = await getFacts();
    expect(facts.blockedCount).toBe(42);
  });

  it("returns reverseTrialStartDate from Prefs", async () => {
    vi.mocked(Prefs).get.mockImplementation((key: string) =>
      key === "reverse_trial_start_date" ? "2024-06-01" : undefined,
    );
    const facts = await getFacts();
    expect(facts.reverseTrialStartDate).toBe("2024-06-01");
  });

  it("returns lastBlockthroughTagDate from Prefs", async () => {
    const timestamp = Date.now();
    vi.mocked(Prefs).get.mockImplementation((key: string) =>
      key === "lastBlockthroughTagDate" ? timestamp : undefined,
    );
    const facts = await getFacts();
    expect(facts.lastBlockthroughTagDate).toBe(timestamp);
  });

  it("returns lastBaitBlockedDate from Prefs", async () => {
    const timestamp = Date.now();
    vi.mocked(Prefs).get.mockImplementation((key: string) =>
      key === "lastBaitBlockedDate" ? timestamp : undefined,
    );
    const facts = await getFacts();
    expect(facts.lastBaitBlockedDate).toBe(timestamp);
  });

  it("returns partnerExtensionCoinstalled as true when partner extensions are found", async () => {
    vi.mocked(Prefs).get.mockImplementation((key: string) =>
      key === "partnerExtensionFound"
        ? { extesnionsIdsFound: ["cfhdojbkjhnklbpkdaibdccddilifddb"] }
        : undefined,
    );
    const facts = await getFacts();
    expect(facts.partnerExtensionCoinstalled).toBe(true);
  });

  it("returns partnerExtensionCoinstalled as false when no partner extensions are found", async () => {
    const facts = await getFacts();
    expect(facts.partnerExtensionCoinstalled).toBe(false);
  });

  it("returns customFiltersCount from ewe.filters.getUserFilters", async () => {
    vi.mocked(ewe.filters.getUserFilters).mockResolvedValue([
      {
        text: "||example.com^",
        enabled: true,
        slow: false,
        type: "blocking",
        thirdParty: null,
        selector: null,
        csp: null,
        isAddHeader: false,
      },
    ]);
    const facts = await getFacts();
    expect(facts.customFiltersCount).toBe(1);
  });

  it("returns customAllowlistingFiltersCount for enabled allowlisting filters the user added", async () => {
    vi.mocked(ewe.filters.getUserFilters).mockResolvedValue([
      userFilter("@@||example.com^$document", "allowing", { metadata: { origin: "popup" } }),
      userFilter("@@||example.org^$document", "allowing", { metadata: { origin: "web" } }),
      userFilter("@@||example.net^$document", "allowing"),
      userFilter("@@||example.info^$document", "allowing", { enabled: false }),
      userFilter("||example.com^", "blocking", { metadata: { origin: "popup" } }),
    ]);
    const facts = await getFacts();
    expect(facts.customAllowlistingFiltersCount).toBe(3);
  });

  it("does not count allowlisting filters added automatically", async () => {
    vi.mocked(ewe.filters.getUserFilters).mockResolvedValue([
      userFilter("@@||example.com^$document", "allowing", {
        metadata: { origin: EXPERIMENT_FILTER_ORIGIN, flagId: "some-flag" },
      }),
      userFilter("@@||youtube.com^$document", "allowing", {
        metadata: { origin: "yt-auto", expiresByTabId: 1 },
      }),
      userFilter("@@||example.org^$document", "allowing", {
        metadata: { origin: "some-other-fragment" },
      }),
    ]);
    const facts = await getFacts();
    expect(facts.customAllowlistingFiltersCount).toBe(0);
  });

  it("does not count the filters added by pausing AdBlock", async () => {
    vi.mocked(ewe.filters.getUserFilters).mockResolvedValue([
      userFilter(pausedFilterText1, "allowing"),
      userFilter(pausedFilterText2, "allowing"),
    ]);
    const facts = await getFacts();
    expect(facts.customAllowlistingFiltersCount).toBe(0);
  });
});

describe("start", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("registers subscription listeners that trigger updateFacts", () => {
    start();

    expect(vi.mocked(ewe.subscriptions.onAdded.addListener)).toHaveBeenCalledWith(
      ewe.remoteConfig.updateFacts,
    );
    expect(vi.mocked(ewe.subscriptions.onChanged.addListener)).toHaveBeenCalled();
    expect(vi.mocked(ewe.subscriptions.onRemoved.addListener)).toHaveBeenCalledWith(
      ewe.remoteConfig.updateFacts,
    );
  });

  it("calls updateFacts when onChanged fires", async () => {
    start();
    const listener = vi.mocked(ewe.subscriptions.onChanged.addListener).mock
      .calls[0][0] as () => Promise<void>;
    await listener();
    expect(vi.mocked(ewe.remoteConfig.updateFacts)).toHaveBeenCalled();
  });
});

describe("active days", () => {
  const now = Date.UTC(2026, 10, 9, 12);
  const today = Math.floor(now / (24 * 60 * 60 * 1000));
  let dateNow: { mockRestore: () => void };

  beforeEach(() => {
    vi.clearAllMocks();
    dateNow = vi.spyOn(Date, "now").mockReturnValue(now);
    mockLicense.ready.mockResolvedValue(undefined);
    mockLicense.isActiveLicense.mockResolvedValue(false);
    vi.mocked(ewe.filters.getUserFilters).mockResolvedValue([]);
  });

  afterEach(() => {
    dateNow.mockRestore();
  });

  function mockActiveDays(days: number[] | undefined, since: number = today - 100): void {
    vi.mocked(Prefs).get.mockImplementation((key: string) => {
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
    const call = mockStats.on.mock.calls.find(([stat]) => stat === "blocked_total");
    return call?.[1] as () => Promise<void>;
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
    expect(vi.mocked(Prefs).set.mock.calls).toEqual([["activeDaysSince", today]]);
  });

  it("keeps an existing tracking start day", async () => {
    mockActiveDays(undefined, today - 5);
    start();
    await flushPromises();
    expect(vi.mocked(Prefs).set.mock.calls).toEqual([]);
  });

  it("records today on blocked_total, dropping days older than 28 days", async () => {
    mockActiveDays([today - 28, today - 3]);
    await getBlockedTotalListener()();
    await flushPromises();
    expect(vi.mocked(Prefs).set.mock.calls).toEqual([["activeDays", [today - 3, today]]]);
  });

  it("doesn't write when today is already recorded", async () => {
    mockActiveDays([today - 3, today]);
    await getBlockedTotalListener()();
    await flushPromises();
    expect(vi.mocked(Prefs).set.mock.calls).toEqual([]);
  });
});
