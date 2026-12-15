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

import browser from "./browser.js";
import sentry from "./sentry.js";

// Temporary, to find out why `addDefaults()` doesn't finish on some new
// installs (LOVEAB-141).
const STORAGE_KEY = "ewe:debug_add_defaults";
const RUNNING = "running";
const INTERRUPTED = "interrupted";
const SKIPPED = "skipped";

// When the run in this context started, as per `performance.now()`.
let runStart = null;

/**
 * Returns the recorded state of `addDefaults()`: `skipped`, `running`,
 * `completed:<seconds>:<errors>`, `interrupted:<restart>`, or null if it
 * never ran.
 * @returns {Promise<?string>}
 */
export async function getAddDefaultsState() {
  const stored = await browser.storage.local.get(STORAGE_KEY);
  return stored[STORAGE_KEY] || null;
}

/**
 * Records in `storage.local` that `addDefaults()` started adding
 * subscriptions, and marks the run in `storage.session`, which the browser
 * clears when it quits. Replaces the result of an earlier run. Never rejects.
 */
export async function recordAddDefaultsStart() {
  runStart = performance.now();
  try {
    // Marker first, so a run is never recorded without it.
    await browser.storage.session.set({[STORAGE_KEY]: true});
    await browser.storage.local.set({[STORAGE_KEY]: RUNNING});
  }
  catch (e) {
    sentry.reportError(e);
  }
}

/**
 * Records in `storage.local` that `addDefaults()` finished, how many seconds
 * it took and how many subscriptions it failed to add. Never rejects.
 * @param {number} errorCount
 */
export async function recordAddDefaultsEnd(errorCount) {
  const seconds = Math.round(performance.now() - runStart) / 1000;
  runStart = null;
  try {
    await browser.storage.local.set({
      [STORAGE_KEY]: `completed:${seconds}:${errorCount}`
    });
    // Only after the run is recorded as finished, so a finished run is never
    // left as running without the marker.
    await browser.storage.session.remove(STORAGE_KEY);
  }
  catch (e) {
    sentry.reportError(e);
  }
}

/**
 * Records in `storage.local` that `addDefaults()` had no subscriptions to add,
 * unless an earlier run was already recorded. Never rejects.
 */
export async function recordAddDefaultsSkipped() {
  try {
    if (await getAddDefaultsState() !== null) {
      return;
    }
    await browser.storage.local.set({[STORAGE_KEY]: SKIPPED});
  }
  catch (e) {
    sentry.reportError(e);
  }
}

/**
 * Records a run of `addDefaults()` that started in an earlier context and
 * never finished as interrupted: `interrupted:same_session` if only the
 * extension's background context restarted, or
 * `interrupted:browser_restarted` if the browser quit. Never rejects.
 */
export async function detectInterruptedAddDefaults() {
  if (runStart !== null) {
    return;
  }
  try {
    if (await getAddDefaultsState() !== RUNNING) {
      return;
    }
    const session = await browser.storage.session.get(STORAGE_KEY);
    const restart = session[STORAGE_KEY] ? "same_session" : "browser_restarted";
    await browser.storage.local.set({
      [STORAGE_KEY]: `${INTERRUPTED}:${restart}`
    });
  }
  catch (e) {
    sentry.reportError(e);
  }
}
