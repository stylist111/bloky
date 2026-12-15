/*
 * This file is part of eyeo's Web Extension Ad Blocking Toolkit (EWE),
 * Copyright (C) 2006-present eyeo GmbH
 *
 * EWE is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * EWE is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with EWE.  If not, see <http://www.gnu.org/licenses/>.
 */

// Configure the environment as test environment.
// Warning: must be the first line in the tests!
import env from "./environment.js";
import {mock} from "./mock/mock.js";
import expect from "expect";
import sinon from "sinon/pkg/sinon.js";

const STORAGE_KEY = "ewe:seen_counts";

describe("seen-counts", function() {
  let api;
  let clock;

  async function recordSeenTimes(type, times) {
    for (let i = 0; i < times; i++) {
      await api.recordSeen(type);
    }
  }

  async function readPersistedState() {
    const result = await env.browser.storage.local.get(STORAGE_KEY);
    return result[STORAGE_KEY];
  }

  beforeEach(async function() {
    env.configure();
    api = await mock("remote-config/seen-counts.js");
    clock = sinon.useFakeTimers({
      now: Date.UTC(2026, 10, 16, 14, 30),
      toFake: ["Date"]
    });
  });

  afterEach(function() {
    clock.restore();
  });

  it("reports zero counts and no dates before anything was seen", async function() {
    expect(await api.getSeenFacts()).toEqual({
      newTabsSeen: 0,
      onPageDialogsSeen: 0,
      reverseTrialRevealDialogsSeen: 0,
      reverseTrialEndDialogsSeen: 0
    });
  });

  it("reports new tab counts as the start of their range", async function() {
    const cases = [[1, 1], [2, 2], [4, 2], [5, 5], [20, 5]];

    let seen = 0;
    for (const [count, expected] of cases) {
      await recordSeenTimes("newTab", count - seen);
      seen = count;
      expect((await api.getSeenFacts()).newTabsSeen).toBe(expected);
    }
  });

  it("reports on-page dialog counts as the start of their range", async function() {
    const cases = [[1, 1], [2, 2], [7, 2], [8, 8], [20, 8]];

    let seen = 0;
    for (const [count, expected] of cases) {
      await recordSeenTimes("onPageDialog", count - seen);
      seen = count;
      expect((await api.getSeenFacts()).onPageDialogsSeen).toBe(expected);
    }
  });

  it("reports reverse trial dialog counts as the start of their range", async function() {
    const cases = [[1, 1], [2, 2], [3, 2], [4, 4], [10, 4]];
    const countFacts = {
      reverseTrialRevealDialog: "reverseTrialRevealDialogsSeen",
      reverseTrialEndDialog: "reverseTrialEndDialogsSeen"
    };

    for (const [type, countFact] of Object.entries(countFacts)) {
      let seen = 0;
      for (const [count, expected] of cases) {
        await recordSeenTimes(type, count - seen);
        seen = count;
        expect((await api.getSeenFacts())[countFact]).toBe(expected);
      }
    }
  });

  it("counts each type on its own", async function() {
    await recordSeenTimes("onPageDialog", 2);
    await api.recordSeen("reverseTrialEndDialog");

    expect(await api.getSeenFacts()).toEqual({
      newTabsSeen: 0,
      onPageDialogsSeen: 2,
      lastOnPageDialogSeenDate: Date.now(),
      reverseTrialRevealDialogsSeen: 0,
      reverseTrialEndDialogsSeen: 1,
      lastReverseTrialDialogSeenDate: Date.now()
    });
  });

  it("reports the date something was last seen", async function() {
    await api.recordSeen("newTab");
    clock.tick(3 * 24 * 60 * 60 * 1000);
    await api.recordSeen("newTab");

    const facts = await api.getSeenFacts();
    expect(facts.lastNewTabSeenDate).toBe(Date.UTC(2026, 10, 19, 14, 30));
  });

  it("reports the latest of the two reverse trial dialogs as last seen", async function() {
    await api.recordSeen("reverseTrialEndDialog");
    clock.tick(24 * 60 * 60 * 1000);
    await api.recordSeen("reverseTrialRevealDialog");

    let facts = await api.getSeenFacts();
    expect(facts.lastReverseTrialDialogSeenDate)
      .toBe(Date.UTC(2026, 10, 17, 14, 30));

    clock.tick(24 * 60 * 60 * 1000);
    await api.recordSeen("reverseTrialEndDialog");

    facts = await api.getSeenFacts();
    expect(facts.lastReverseTrialDialogSeenDate)
      .toBe(Date.UTC(2026, 10, 18, 14, 30));
  });

  it("counts every call when calls are made at the same time", async function() {
    await Promise.all([api.recordSeen("newTab"), api.recordSeen("newTab")]);

    const state = await readPersistedState();
    expect(state.newTab.count).toBe(2);
    expect((await api.getSeenFacts()).newTabsSeen).toBe(2);
  });

  it("stops the stored count at 100", async function() {
    await recordSeenTimes("newTab", 20);
    await recordSeenTimes("reverseTrialRevealDialog", 105);

    const state = await readPersistedState();
    expect(state.newTab.count).toBe(20);
    expect(state.reverseTrialRevealDialog.count).toBe(100);
  });

  it("keeps the counts across service worker restarts", async function() {
    await recordSeenTimes("onPageDialog", 8);

    api = await mock("remote-config/seen-counts.js");

    expect(await api.getSeenFacts()).toEqual({
      newTabsSeen: 0,
      onPageDialogsSeen: 8,
      lastOnPageDialogSeenDate: Date.now(),
      reverseTrialRevealDialogsSeen: 0,
      reverseTrialEndDialogsSeen: 0
    });
  });

  it("rejects unknown types", async function() {
    await expect(api.recordSeen("popup")).rejects.toThrow(TypeError);
    expect(await readPersistedState()).toBeUndefined();
  });

  it("lists the date facts", function() {
    expect(api.seenDateFactNames).toEqual([
      "lastNewTabSeenDate",
      "lastOnPageDialogSeenDate",
      "lastReverseTrialDialogSeenDate"
    ]);
  });

  it("clears the counts and dates on reset", async function() {
    await recordSeenTimes("newTab", 3);

    await api.reset();

    expect(await readPersistedState()).toEqual({});
    expect(await api.getSeenFacts()).toEqual({
      newTabsSeen: 0,
      onPageDialogsSeen: 0,
      reverseTrialRevealDialogsSeen: 0,
      reverseTrialEndDialogsSeen: 0
    });
  });
});
