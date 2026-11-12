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

import { Prefs } from "~/alias/prefs";
import { License } from "~/picreplacement/check";
import * as ewe from "@eyeo/webext-ad-filtering-solution";
import type { Facts, FilterWithMetadata } from "@eyeo/webext-ad-filtering-solution";
import { FilterOrigin } from "../../filters/shared";
import { pausedFilterText1, pausedFilterText2 } from "../../pause/shared";
import { Stats } from "../../../adblockplusui/adblockpluschrome/lib/stats";

const MILLIS_IN_DAY = 24 * 60 * 60 * 1000;
const ACTIVE_DAYS_WINDOW = 28;

/**
 * The origins of filters added through the extension's own UI. Filters added
 * automatically by fragments, e.g. filter experiments or the YouTube wall
 * detection, use other origins.
 */
const hostFilterOrigins: string[] = Object.values(FilterOrigin);

/**
 * The filters that pausing AdBlock on all sites adds to the user filters.
 * They have no metadata, so they are excluded by their text.
 */
const pauseFilterTexts = new Set([pausedFilterText1, pausedFilterText2]);

/**
 * Checks whether a user filter is an allowlisting filter the user added
 * themselves (through the popup, one-click allowlisting or the options page),
 * as opposed to one added automatically, e.g. by a filter experiment, the
 * YouTube wall detection or by pausing AdBlock. Filters without an origin
 * (added before filter metadata existed) count as the user's.
 *
 * @param filter - The user filter
 * @returns whether the filter is a custom allowlisting filter
 */
function isCustomAllowlistingFilter(filter: FilterWithMetadata): boolean {
  if (filter.type !== "allowing" || pauseFilterTexts.has(filter.text)) {
    return false;
  }

  const origin: unknown = filter.metadata?.origin;
  if (typeof origin !== "string") {
    return true;
  }

  return origin !== FilterOrigin.experiment && hostFilterOrigins.includes(origin);
}

/**
 * Returns the UTC days, as days since the epoch, on which something was
 * blocked within the last 28 days including today.
 *
 * @returns {number[]}
 */
function getRecentActiveDays(): number[] {
  const today = Math.floor(Date.now() / MILLIS_IN_DAY);
  const activeDays: number[] = Prefs.get("activeDays") ?? [];
  return activeDays.filter((day) => day > today - ACTIVE_DAYS_WINDOW);
}

/**
 * Returns the number of active days, or undefined until a full 28 days
 * have been tracked, so partly tracked installs get no usage cohort.
 *
 * @returns {number | undefined}
 */
function getActiveDaysLast28(): number | undefined {
  const today = Math.floor(Date.now() / MILLIS_IN_DAY);
  const trackingStart: number = Prefs.get("activeDaysSince");
  if (!trackingStart || trackingStart > today - (ACTIVE_DAYS_WINDOW - 1)) {
    return undefined;
  }
  return getRecentActiveDays().length;
}

/**
 * Stores the day active day tracking started, if not stored yet.
 */
async function startActiveDaysTracking(): Promise<void> {
  await Prefs.untilLoaded;
  if (!Prefs.get("activeDaysSince")) {
    await Prefs.set("activeDaysSince", Math.floor(Date.now() / MILLIS_IN_DAY));
  }
}

/**
 * Adds today to the stored active days, dropping days outside the window.
 */
async function recordActiveDay(): Promise<void> {
  const today = Math.floor(Date.now() / MILLIS_IN_DAY);
  const activeDays = getRecentActiveDays();
  if (activeDays.includes(today)) {
    return;
  }
  await Prefs.set("activeDays", [...activeDays, today]);
}

/**
 * Returns the facts to be used in cohorts and experiments definition
 *
 * @returns {Promise<Facts>}
 */
export async function getFacts(): Promise<Facts> {
  await Promise.all([Prefs.untilLoaded, License.ready()]);
  const userFilters = await ewe.filters.getUserFilters();
  const enabledFilters = userFilters.filter((f) => f.enabled === true);
  const allowlistingFilters = enabledFilters.filter(isCustomAllowlistingFilter);

  return {
    hasPremium: await License.isActiveLicense(),
    installDate: Prefs.get("installDate"),
    blockedCount: Prefs.get("blocked_total"),
    reverseTrialStartDate: Prefs.get("reverse_trial_start_date"),
    lastBlockthroughTagDate: Prefs.get("lastBlockthroughTagDate"),
    lastBaitBlockedDate: Prefs.get("lastBaitBlockedDate"),
    partnerExtensionCoinstalled:
      (Prefs.get("partnerExtensionFound")?.extesnionsIdsFound?.length ?? 0) > 0,
    customFiltersCount: enabledFilters.length,
    customAllowlistingFiltersCount: allowlistingFilters.length,
    activeDaysLast28: getActiveDaysLast28(),
  };
}

/**
 * Add listeners to facts which need to be re-evaluated immediately when they
 * change, rather than waiting for the next scheduled sync.
 */
export function start(): void {
  License.licenseNotifier.on("license.status.changed", ewe.remoteConfig.updateFacts);
  Prefs.on("installDate", ewe.remoteConfig.updateFacts);
  ewe.subscriptions.onAdded.addListener(ewe.remoteConfig.updateFacts);
  ewe.subscriptions.onChanged.addListener(async () => {
    await ewe.remoteConfig.updateFacts();
  });
  ewe.subscriptions.onRemoved.addListener(ewe.remoteConfig.updateFacts);
  Stats.on("blocked_total", recordActiveDay);
  void startActiveDaysTracking();
}
