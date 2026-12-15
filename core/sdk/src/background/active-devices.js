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

// Experiment, may be removed once it ends:
// https://eyeo.atlassian.net/browse/LOVEAB-121

import browser from "./browser.js";
import {v4 as uuidv4} from "uuid";
import {MILLIS_IN_DAY} from "#adblockpluscore/lib/time.js";
import {default as experiments} from "./experiments.js";
import sentry from "./sentry.js";

export const ACTIVE_DEVICE_COUNT_FLAG = "active-device-count";

const DEVICE_ID_KEY = "ewe:activeDeviceId";
const DEVICE_KEY_PREFIX = "activeDevice:";
const ACTIVE_DAYS = 28;
// Keeps reset machines from filling the shared storage.sync quota.
const MAX_DEVICES = 10;

function getToday() {
  return new Date().toISOString().slice(0, 10);
}

/**
 * Whether a device last seen on the given date counts as active today.
 * Unreadable dates count as inactive, so they get pruned.
 *
 * @param {string} date - Last seen date, as `YYYY-MM-DD`
 * @param {string} today - Today's date, as `YYYY-MM-DD`
 * @returns {boolean}
 */
function isActive(date, today) {
  const ageInDays = (Date.parse(today) - Date.parse(date)) / MILLIS_IN_DAY;
  // Allow a day ahead for clock skew around midnight UTC.
  return ageInDays >= -1 && ageInDays < ACTIVE_DAYS;
}

function toBucket(count) {
  if (count >= 10) {
    return "10+";
  }
  if (count >= 5) {
    return "5-9";
  }
  return String(count);
}

async function getOrCreateDeviceId() {
  const {[DEVICE_ID_KEY]: deviceId} =
    await browser.storage.local.get(DEVICE_ID_KEY);
  if (deviceId) {
    return deviceId;
  }
  const newDeviceId = uuidv4();
  await browser.storage.local.set({[DEVICE_ID_KEY]: newDeviceId});
  return newDeviceId;
}

/**
 * Marks this device as seen today, prunes devices that are no longer active,
 * and counts the active ones, including this device.
 *
 * @returns {Promise<number>}
 */
async function recordAndCount() {
  const ownKey = DEVICE_KEY_PREFIX + await getOrCreateDeviceId();
  const today = getToday();
  const stored = await browser.storage.sync.get(null);

  const others = [];
  const toRemove = [];
  for (const [key, date] of Object.entries(stored)) {
    if (!key.startsWith(DEVICE_KEY_PREFIX) || key == ownKey) {
      continue;
    }
    if (typeof date == "string" && isActive(date, today)) {
      others.push([key, date]);
    }
    else {
      toRemove.push(key);
    }
  }

  // Newest first, so the oldest are dropped when over the limit.
  others.sort(([, a], [, b]) => (a < b ? 1 : a > b ? -1 : 0));
  for (const [key] of others.splice(MAX_DEVICES - 1)) {
    toRemove.push(key);
  }

  if (stored[ownKey] != today) {
    await browser.storage.sync.set({[ownKey]: today});
  }
  if (toRemove.length > 0) {
    await browser.storage.sync.remove(toRemove);
  }

  return others.length + 1;
}

/**
 * Removes this device's key and ID, so that nothing is left behind in
 * synced storage once an installation leaves the experiment.
 */
async function removeDevice() {
  const {[DEVICE_ID_KEY]: deviceId} =
    await browser.storage.local.get(DEVICE_ID_KEY);
  if (!deviceId) {
    return;
  }
  await browser.storage.sync.remove(DEVICE_KEY_PREFIX + deviceId);
  await browser.storage.local.remove(DEVICE_ID_KEY);
}

async function countOrRemove() {
  try {
    if (await experiments.getFlag(ACTIVE_DEVICE_COUNT_FLAG) === true) {
      return toBucket(await recordAndCount());
    }
    await removeDevice();
  }
  catch (e) {
    e.message = `storage.sync: ${e.message}`;
    sentry.reportError(e);
  }
}

// Both the CDP and server log uploaders call this, so runs are queued to
// keep them from creating two device IDs.
let lastRun = Promise.resolve();

/**
 * Records this device as active in `storage.sync`, and returns how many
 * devices this user has the extension active on, as a bucket: `1`, `2`, `3`,
 * `4`, `5-9` or `10+`. Only devices signed in to the same browser account
 * are counted.
 *
 * Only runs while the `active-device-count` experiment flag is `true`.
 * Otherwise, this device's data is removed.
 *
 * @returns {Promise<string|undefined>} undefined if the flag is off or the
 *   count couldn't be read.
 * @ignore
 */
export function recordAndCountActiveDevices() {
  const run = lastRun.then(countOrRemove);
  lastRun = run.catch(() => {});
  return run;
}
