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
import {filterNotifier} from "#adblockpluscore/lib/filterNotifier.js";
import {Subscription} from "#adblockpluscore/lib/subscriptionClasses.js";
import {filterEngine} from "./core.js";
import {Prefs} from "./prefs.js";
import {default as sentry} from "./sentry.js";
import {REASONS} from "./subscription-ledger.js";
import {getIncludedSubscriptionURLs} from "./combined-subscriptions.js";
import {add, addWithRequiredSubscriptions, disable, disableStaticRuleset,
        enable, ensureDNRRulesetsEnabled, getSubscription, remove,
        shouldAddDefaultSubscriptions, throwErrors} from "./subscriptions.js";

/**
 * Finds the added lists that combine a language list with EasyList, such as
 * "EasyList Germany+EasyList".
 * @returns {Array<{subscription: Subscription, partURLs: Array<string>}>}
 *   The combined lists, and the URLs of the lists each one includes.
 */
function getCombinedSubscriptions() {
  const result = [];
  for (const subscription of filterEngine.filterStorage.subscriptions()) {
    const partURLs = getIncludedSubscriptionURLs(subscription.url);
    if (partURLs.length > 0) {
      result.push({subscription, partURLs});
    }
  }
  return result;
}

/**
 * Checks whether a combined list can be removed without anything it blocks
 * going unblocked, because the lists it includes have their filters. Lists
 * that the user removed or disabled meanwhile don't hold it back.
 * @param {Array<string>} partURLs The URLs of the lists it includes.
 * @returns {boolean} True if the combined list can be removed.
 */
function hasFiltersForParts(partURLs) {
  // Bundled lists come with their filters, the others have to be downloaded
  if (browser.declarativeNetRequest) {
    return true;
  }

  return partURLs.every(url => {
    const part = getSubscription(url);
    return !part || part.disabled || part.filterCount > 0;
  });
}

/**
 * Drops the filters that the disabled ones among the lists a combined list
 * includes still have from when they were disabled, since a disabled list
 * isn't downloaded anymore. Enabling it downloads it again, usually right
 * away. If that download fails or gets interrupted, the combined list is
 * kept, instead of counting the outdated filters as its replacement.
 * @param {Array<string>} partURLs The URLs of the lists it includes.
 */
function dropOutdatedFilters(partURLs) {
  for (const url of partURLs) {
    const part = getSubscription(url);
    if (part && part.disabled) {
      filterEngine.filterStorage.updateSubscriptionFilters(part, []);
    }
  }
}

// The combined lists that wait for their lists' downloads, which later runs
// leave alone
const combinedURLsAwaitingDownloads = new Set();

/**
 * Removes a combined list as soon as the lists replacing it have their
 * filters, so that nothing stops being blocked while they are downloaded.
 * @param {Object} combined The combined list, from
 *   `getCombinedSubscriptions()`.
 */
function removeCombinedListOnceReplaced({subscription, partURLs}) {
  const {url} = subscription;

  /**
   * Removes the combined list, and stops listening, on the first subscription
   * update after which `hasFiltersForParts()` lets it go.
   */
  function onUpdated() {
    if (!hasFiltersForParts(partURLs)) {
      return;
    }

    filterNotifier.off("subscription.updated", onUpdated);
    combinedURLsAwaitingDownloads.delete(url);
    if (getSubscription(url)) {
      remove(url, {reason: REASONS.MIGRATION})
        .catch(e => sentry.reportError(e));
    }
  }

  combinedURLsAwaitingDownloads.add(url);
  filterNotifier.on("subscription.updated", onUpdated);
}

/**
 * Adds a list disabled.
 * @param {string} url The URL of the list.
 * @param {string} reason Why it's added.
 * @returns {Promise} Rejected with the errors of adding and of disabling
 *   it, so that a failing `disable()` doesn't hide why adding it failed.
 */
async function addDisabled(url, reason) {
  // Saved disabled from the start, so that a run that stops before
  // `disable()` can't leave it on. On Manifest V2, its first download would
  // turn into a check, which a combined list that turns it on later in the
  // same run would wait for.
  if (browser.declarativeNetRequest) {
    Subscription.fromURL(url).disabled = true;
  }

  const errors = [];
  try {
    await add(url, {reason});
  }
  catch (e) {
    errors.push(e);
  }

  // The list is added before its ruleset is enabled, which may fail
  if (getSubscription(url)) {
    try {
      await disable(url, {reason});
    }
    catch (e) {
      errors.push(e);
    }
  }
  throwErrors(errors);
}

/**
 * Adds the missing ones among the lists that a disabled combined list
 * includes, disabled. Those that were added already are left as they are.
 * @param {Array<string>} partURLs The URLs of the lists it includes.
 */
async function addDisabledParts(partURLs) {
  for (const url of partURLs) {
    if (!getSubscription(url)) {
      await addDisabled(url, REASONS.MIGRATION);
    }
  }
}

/**
 * Turns on the lists that an enabled combined list includes. Those that
 * were added already are enabled, and `subscriptions.add()` of the combined
 * list adds the missing ones in its place.
 * @param {Object} combined The combined list, from
 *   `getCombinedSubscriptions()`.
 */
async function enableParts({subscription, partURLs}) {
  const reason = REASONS.MIGRATION;
  if (!browser.declarativeNetRequest) {
    dropOutdatedFilters(partURLs);
  }

  for (const url of partURLs) {
    // Also turns a ruleset back on that an earlier run left off
    if (getSubscription(url)) {
      await enable(url, {reason});
    }
  }
  await addWithRequiredSubscriptions(subscription.url, {reason});
}

/**
 * Replaces a combined list with the lists it includes, so that the same
 * filters are enabled as before. On Manifest V2, an enabled combined list is
 * only removed once those have their filters.
 * @param {Object} combined The combined list, from
 *   `getCombinedSubscriptions()`.
 * @returns {Promise} Rejected if a list couldn't be added or enabled, in
 *   which case the combined list is kept.
 */
async function migrateCombinedList(combined) {
  const {subscription, partURLs} = combined;
  const {url, disabled} = subscription;
  // It may have been removed while another combined list was replaced. One
  // that waits for its lists' downloads is left to that wait, so that this
  // run doesn't turn lists back on that the user turned off or removed
  // meanwhile.
  if (!getSubscription(url) || combinedURLsAwaitingDownloads.has(url)) {
    return;
  }

  // Its ruleset would count the rules of the lists it includes twice
  if (browser.declarativeNetRequest) {
    await disableStaticRuleset(subscription.id);
  }

  if (disabled) {
    await addDisabledParts(partURLs);
  }
  else {
    await enableParts(combined);
    if (!hasFiltersForParts(partURLs)) {
      removeCombinedListOnceReplaced(combined);
      return;
    }
  }

  // It may have been removed in the meantime, also by an earlier run that
  // waited for the downloads
  if (getSubscription(url)) {
    await remove(url, {reason: REASONS.MIGRATION});
  }
}

/**
 * Switches an existing installation over to language-only lists, from where
 * on the combined lists are no longer offered.
 * @returns {boolean} False for a new installation, or one without
 *   subscriptions, which gets its reason from `addDefaults()` and keeps the
 *   language-only lists hidden until then.
 */
function switchToLanguageOnlyLists() {
  if (Prefs.language_only_filter_lists) {
    return true;
  }
  if (filterEngine.filterStorage.firstRun || shouldAddDefaultSubscriptions()) {
    return false;
  }

  Prefs.language_only_filter_lists = REASONS.MIGRATION;
  return true;
}

/**
 * Migrates an existing installation from the combined "+EasyList" lists to
 * EasyList plus language-only lists. The installation is switched over
 * first, also if replacing the combined lists fails. Each combined list is
 * then replaced on its own, and the ones that fail are kept, to be retried
 * by a later call while the migration is turned on.
 *
 * This stays for installations that upgrade slowly, also once the combined
 * lists are no longer bundled. On Manifest V3, the update that stops
 * bundling them must leave them to this first, see
 * https://eyeo.atlassian.net/browse/LOVEAB-78.
 * @ignore
 * @param {boolean} enabled Whether the migration is turned on. Nothing
 *   happens otherwise.
 * @returns {Promise} Rejected if a combined list couldn't be replaced.
 */
export async function migrateToLanguageOnlyFilterLists(enabled) {
  if (!enabled || !switchToLanguageOnlyLists()) {
    return;
  }

  const errors = [];
  for (const combined of getCombinedSubscriptions()) {
    try {
      await migrateCombinedList(combined);
    }
    catch (e) {
      errors.push(e);
    }
  }

  if (errors.length > 0) {
    // Turns the rulesets of the combined lists that are kept back on
    try {
      await ensureDNRRulesetsEnabled();
    }
    catch (e) {
      errors.push(e);
    }
  }
  throwErrors(errors);
}
