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

import {MILLIS_IN_DAY} from "#adblockpluscore/lib/time.js";

/**
 * Returns the average number of blocked requests per day since install,
 * counting UTC days and the install day as the first day.
 *
 * @param {number} blockedCount - The number of blocked requests since
 *    install.
 * @param {number} installDate - The timestamp when the extension was
 *    installed, in milliseconds since the epoch.
 * @returns {number|undefined} The average rounded down, or undefined if the
 *    install date or the blocked count is unknown, so that cohorts using it
 *    are skipped.
 */
export function getBlockedPerDay(blockedCount, installDate) {
  if (!installDate || typeof blockedCount !== "number") {
    return;
  }

  // Clamped so that a clock set back before the install date counts as the
  // install day
  const daysSinceInstall = Math.max(
    0,
    Math.floor(Date.now() / MILLIS_IN_DAY) -
      Math.floor(installDate / MILLIS_IN_DAY)
  );
  return Math.floor(blockedCount / (daysSinceInstall + 1));
}

/**
 * Rounds the average number of blocked requests per day down to one
 * significant digit, e.g. 437 to 400. Cohort bands whose edges have one
 * significant digit, like 1, 10, 50, 200 and 1000, still contain the
 * rounded value.
 *
 * @param {number} blockedPerDay - The average, a whole number of 0 or more.
 * @returns {number} The rounded average.
 */
export function reduceBlockedPerDayPrecision(blockedPerDay) {
  const magnitude = 10 ** (String(blockedPerDay).length - 1);
  return Math.floor(blockedPerDay / magnitude) * magnitude;
}
