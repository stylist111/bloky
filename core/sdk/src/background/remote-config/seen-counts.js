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

import browser from "../browser.js";
import {PersistentState} from "../persistence.js";

const seenState = new PersistentState("ewe:seen_counts", browser.storage.local);

// Higher than the highest range start, so that ranges can be changed later
const MAX_STORED_COUNT = 100;

// rangeStarts holds the first count of each range a count fact can report,
// e.g. 2 for 2-4
const seenTypes = {
  newTab: {
    countFact: "newTabsSeen",
    dateFact: "lastNewTabSeenDate",
    rangeStarts: [0, 1, 2, 5]
  },
  onPageDialog: {
    countFact: "onPageDialogsSeen",
    dateFact: "lastOnPageDialogSeenDate",
    rangeStarts: [0, 1, 2, 8]
  },
  reverseTrialRevealDialog: {
    countFact: "reverseTrialRevealDialogsSeen",
    dateFact: "lastReverseTrialDialogSeenDate",
    rangeStarts: [0, 1, 2, 4]
  },
  reverseTrialEndDialog: {
    countFact: "reverseTrialEndDialogsSeen",
    dateFact: "lastReverseTrialDialogSeenDate",
    rangeStarts: [0, 1, 2, 4]
  }
};

/**
 * The names of the facts holding the date something was last seen.
 * @type {string[]}
 */
export const seenDateFactNames =
  [...new Set(Object.values(seenTypes).map(({dateFact}) => dateFact))];

/**
 * Records that the user has been shown a new tab or an on-page dialog. The
 * stored count stops at 100.
 *
 * @param {string} type - What was shown: "newTab", "onPageDialog",
 *    "reverseTrialRevealDialog" or "reverseTrialEndDialog".
 * @returns {Promise<void>}
 */
export async function recordSeen(type) {
  if (!Object.prototype.hasOwnProperty.call(seenTypes, type)) {
    throw new TypeError(`Unknown seen type: ${type}`);
  }

  const state = await seenState.getStateLoaded();
  const count = state[type] ? state[type].count : 0;
  state[type] = {
    count: Math.min(count + 1, MAX_STORED_COUNT),
    lastSeen: Date.now()
  };
  await seenState.save();
}

/**
 * Returns the facts on how often and when the user was last shown new tabs
 * and on-page dialogs. Counts are reported as the start of the range they
 * fall into. Dates are left out until something was seen, so that conditions
 * using them are skipped. The reverse trial dialogs share one date, the
 * latest of the two.
 *
 * @returns {Promise<Object>}
 */
export async function getSeenFacts() {
  const state = await seenState.getStateLoaded();
  const facts = {};

  for (const [type, config] of Object.entries(seenTypes)) {
    const {count = 0, lastSeen} = state[type] || {};
    facts[config.countFact] =
      config.rangeStarts.filter(start => start <= count).pop();
    if (lastSeen) {
      facts[config.dateFact] =
        Math.max(facts[config.dateFact] || 0, lastSeen);
    }
  }

  return facts;
}

/**
 * @ignore
 */
export async function reset() {
  seenState.clearState();
  await seenState.save();
}
