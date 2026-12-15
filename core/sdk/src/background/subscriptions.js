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

import {validate as validateSubscriptions} from "./subscriptions-validator.js";
import {rulesetExistsInManifest, getFilterText, sumRuleCounts,
        getEnabledRulesetIds} from "./subscriptions-utils.js";
import {Subscription, CountableSubscription, RegularSubscription,
        FullUpdatableSubscription, SpecialSubscription,
        DiffUpdatableSubscription}
  from "#adblockpluscore/lib/subscriptionClasses.js";
import {filterNotifier} from "#adblockpluscore/lib/filterNotifier.js";
import {recommendations} from "#adblockpluscore/lib/recommendations.js";
import {Filter} from "#adblockpluscore/lib/filterClasses.js";

import {addonBundledSubscriptions, isSafari} from "./info.js";
import {default as initializer} from "./initializer.js";
import {filterEngine} from "./core.js";
import {EventDispatcher} from "./types.js";
import {convertFilter} from "./filters.js";
import {disableDynamicRules} from "./dnr-filters.js";
import {getIncludedSubscriptionURLs} from "./combined-subscriptions.js";
import {default as sentry} from "./sentry.js";
import {Prefs} from "./prefs.js";
import {ServerLogger} from "./telemetry/server-logger.js";
import {withKeepAlive} from "./keepalive.js";
import account from "./account/index.js";
import {REASONS, KNOWN_REASONS, STATES, record as recordChange,
        getEntries as getLedgerEntries} from "./subscription-ledger.js";
import {recordAddDefaultsStart, recordAddDefaultsEnd,
        recordAddDefaultsSkipped} from "./add-defaults-trace.js";

const ACCEPTABLE_ADS_ID = "0798B6A2-94A4-4ADF-89ED-BEC112FC4C7F";
const ACCEPTABLE_ADS_MV2_URL = "https://easylist-downloads.adblockplus.org/exceptionrules.txt";
const ACCEPTABLE_ADS_MV3_URL = "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt";

const ACCEPTABLE_ADS_PRIVACY_ID = "F12E0801-A00B-49DE-B1E3-52C9C4F90C8C";
const ACCEPTABLE_ADS_PRIVACY_MV2_URL = "https://easylist-downloads.adblockplus.org/exceptionrules-privacy-friendly.txt";
const ACCEPTABLE_ADS_PRIVACY_MV3_URL = "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules-privacy-friendly.txt";

// Subscriptions that are only meant to be active with a premium plan.
const PREMIUM_SUBSCRIPTION_IDS = [
  "CDAD4CF5-2706-42CB-B404-F5B9B61B8CAA", // Distraction Control
  "588470E8-E163-4CD9-A909-521B2A3BE73F" // Cookie consent pop-ups
];

function convertSubscription(subscription) {
  const {
    id, disabled, downloadStatus, homepage, version, lastDownload, lastSuccess,
    softExpiration, expires, title, url, downloadable, downloadCount, diffURL,
    privileged, lastModified} = subscription;

  let updatable = (subscription instanceof FullUpdatableSubscription ||
                   subscription instanceof DiffUpdatableSubscription);

  return {
    id,
    enabled: !disabled,
    privileged,
    homepage,
    downloadable,
    updatable,
    diffURL,
    title,
    url,
    downloadCount,
    version,
    downloading: isSynchronizing(url),
    downloadStatus,
    lastSuccess,
    lastDownload,
    softExpiration,
    expires,
    lastModified
  };
}

function convertRecommendation({id, languages, title, includes, requires, type,
                                url, mv2URL}) {
  // Language-only lists are hidden until addDefaults(), or the migration away
  // from the lists that combine others, has picked EasyList plus
  // language-only lists, and the lists that combine others from then on.
  // Only `ads` lists, since others combine or require lists too, e.g. the
  // premium Distraction Control list.
  const otherLanguageListIds =
    Prefs.language_only_filter_lists ? includes : requires;
  const hidden = type == "ads" &&
    !!otherLanguageListIds && otherLanguageListIds.length > 0;

  if (!browser.declarativeNetRequest) {
    // In MV2 we have to switch the URL to be the mv2URL
    return {id, languages, title, requires, type, url: mv2URL, hidden};
  }

  return {id, languages, title, requires, type, url, mv2URL, hidden};
}

/**
 * @ignore
 * @param {string} url The URL of the subscription.
 * @returns {?Subscription} The added subscription, if there is one.
 */
export function getSubscription(url) {
  let subscription = Subscription.fromURL(url);

  if (filterEngine.filterStorage.hasSubscription(subscription) &&
      subscription instanceof RegularSubscription) {
    return subscription;
  }

  return null;
}

function makeListener(dispatch) {
  return subscription => {
    if (subscription instanceof RegularSubscription) {
      dispatch(convertSubscription(subscription));
    }
  };
}

/**
 * @ignore
 */
export async function hasAcceptableAdsEnabled() {
  const matches = [ACCEPTABLE_ADS_MV2_URL,
                   ACCEPTABLE_ADS_MV3_URL,
                   ACCEPTABLE_ADS_PRIVACY_MV2_URL,
                   ACCEPTABLE_ADS_PRIVACY_MV3_URL];

  for (let subscription of await getSubscriptions()) {
    if (subscription.enabled && matches.includes(subscription.url)) {
      return true;
    }
  }

  return false;
}

/**
 * Puts the bundled subscriptions that each subscription requires, directly
 * or indirectly, before it, so that a language list comes with EasyList.
 * @param {Array<Recommendation>} subscriptions The subscriptions to add.
 * @returns {Array<Recommendation>} The subscriptions and the ones they
 *   require, each one once.
 */
function withRequiredSubscriptions(subscriptions) {
  const recommendationsById = new Map(
    Array.from(recommendations(), each => [each.id, each]));
  const visitedURLs = new Set();
  const result = [];

  /**
   * Adds the bundled subscriptions that a subscription requires, and then
   * the subscription itself, unless it was added already.
   * @param {Recommendation} subscription The subscription to add.
   */
  function visit(subscription) {
    // Marking before following `requires` stops cycles from recursing.
    if (visitedURLs.has(subscription.url)) {
      return;
    }
    visitedURLs.add(subscription.url);

    for (const id of subscription.requires || []) {
      const required = recommendationsById.get(id);
      if (required) {
        visit(required);
      }
    }
    result.push(subscription);
  }

  for (const subscription of subscriptions) {
    visit(subscription);
  }
  return result;
}

/**
 * Finds the bundled subscriptions that a subscription requires, directly or
 * indirectly, once `addDefaults()`, or the migration away from the lists
 * that combine others, has picked EasyList plus language-only lists for the
 * installation.
 * @param {string} url The URL of the subscription.
 * @returns {Array<Recommendation>} The required subscriptions, each before
 *   the ones that require it. Empty for other installations, and for
 *   subscriptions that aren't bundled or don't require any.
 */
function getRequiredSubscriptions(url) {
  if (!Prefs.language_only_filter_lists) {
    return [];
  }

  const subscription = Array.from(recommendations()).find(
    each => each.url == url || each.mv2URL == url);
  if (!subscription) {
    return [];
  }

  return withRequiredSubscriptions([subscription])
    .filter(each => each !== subscription);
}

/**
 * Adds the subscriptions that another one requires, or enables the ones that
 * were added but disabled. One that fails doesn't stop the others.
 * @param {Array<Recommendation>} requiredSubscriptions The required
 *   subscriptions, each before the ones that require it.
 * @param {string} [reason] Why the subscription that requires them is added
 *   or enabled.
 * @returns {Promise<Array<Error>>} The errors of the ones that failed.
 */
async function addOrEnableRequiredSubscriptions(requiredSubscriptions,
                                                reason) {
  const errors = [];
  for (const {url, mv2URL} of requiredSubscriptions) {
    const requiredURL = browser.declarativeNetRequest ? url : mv2URL;
    try {
      const subscription = getSubscription(requiredURL);
      if (!subscription) {
        await add(requiredURL, {reason});
      }
      else if (subscription.disabled) {
        await enable(requiredURL, {reason});
      }
    }
    catch (e) {
      errors.push(e);
    }
  }
  return errors;
}

/**
 * @ignore
 * @param {string} uiLanguage UI language
 * @returns {{
*   chosenSubscriptions: Subscription[],
*   hasAA: boolean,
*   hasAntiCV: boolean,
*   hasCurrentLang: boolean,
*   hasDefaultLang: boolean
* }}
 */
export function getDefaultSubscriptions(uiLanguage) {
  let hasCurrentLang = false;
  let hasDefaultLang = false;
  let hasAA = false;
  let hasAntiCV = false;

  if (!uiLanguage) {
    // https://bugs.chromium.org/p/chromium/issues/detail?id=1159438
    if (browser.i18n.getUILanguage) {
      uiLanguage = browser.i18n.getUILanguage();
    }
    else {
      uiLanguage = navigator.language;
    }
  }

  let currentLang = uiLanguage.split("-")[0];
  let defaultLang = (browser.runtime.getManifest()
                                    .default_locale || "en").split("_")[0];

  let adSubscriptions = [];
  let adSubscriptionsDefaultLang = [];
  let aaSubscriptions = [];
  let chosenSubscriptions = [];

  for (let subscription of recommendations()) {
    switch (subscription.type) {
      case "ads":
        // A list that combines others is replaced by a language list and
        // the lists it requires.
        if (subscription.includes && subscription.includes.length > 0) {
          break;
        }

        if (subscription.languages.includes(currentLang)){
          hasCurrentLang = true;
          adSubscriptions.push(subscription);
        }

        if (subscription.languages.includes(defaultLang)) {
          hasDefaultLang = true;
          adSubscriptionsDefaultLang.push(subscription);
        }
        break;

      case "circumvention":
        chosenSubscriptions.push(subscription);
        hasAntiCV = true;
        break;

      case "allowing":
        aaSubscriptions.push(subscription);
        hasAA = true;
        break;
    }
  }

  if (adSubscriptions.length == 0) {
    adSubscriptions = adSubscriptionsDefaultLang;
  }
  adSubscriptions = withRequiredSubscriptions(adSubscriptions);

  // if we have the preferred AA in the list - use it only,
  // otherwise use all listed AA subscriptions
  let preferredAASubscription = aaSubscriptions.find(
    it => it.id == ACCEPTABLE_ADS_ID);
  if (preferredAASubscription) {
    aaSubscriptions = [preferredAASubscription];
  }
  // Bloky: Acceptable Ads stay available as an opt-in, but are never enabled
  // by default. hasAA is still reported so callers don't treat it as an error.
  void aaSubscriptions;

  chosenSubscriptions.unshift(...adSubscriptions);

  return {chosenSubscriptions, hasAA, hasAntiCV,
          hasCurrentLang, hasDefaultLang};
}

/**
 * @ignore
 * @returns {boolean} Whether the installation has no subscriptions that
 *   would keep `addDefaults()` from adding the default ones.
 */
export function shouldAddDefaultSubscriptions() {
  let {filterStorage} = filterEngine;
  for (let subscription of filterStorage.subscriptions()) {
    if (browser.declarativeNetRequest) {
      // `DiffUpdatableSubscription` is a subclass of `CountableSubscription`
      if (subscription instanceof CountableSubscription) {
        return false;
      }
    }

    if (subscription instanceof FullUpdatableSubscription &&
      subscription.url != ACCEPTABLE_ADS_MV2_URL) {
      return false;
    }

    if (subscription instanceof SpecialSubscription &&
        subscription.filterCount > 0) {
      return false;
    }
  }

  return true;
}

async function updateEnabledRulesets(currentEnabledRulesetIdsBefore,
                                     enableRulesetIds = [],
                                     disableRulesetIds = []) {
  const availableRuleCountBefore =
        await browser.declarativeNetRequest.getAvailableStaticRuleCount();

  try {
    await browser.declarativeNetRequest.updateEnabledRulesets({
      enableRulesetIds,
      disableRulesetIds
    });
  }
  catch (e) {
    // Update the error message with the rulesetId. Helpful for tracking
    // which rulesets failed to be enabled.
    // Internal Error: https://issues.chromium.org/issues/367440970
    e.message = `${e.message} (enableRulesetIds: ${enableRulesetIds.join(",")}, disableRulesetIds: ${disableRulesetIds.join(",")}, enabledItems: ${currentEnabledRulesetIdsBefore.length})`;

    // We suspect that there is a bug in Chrome which leads to some people
    // not getting the full static ruleset allocation. This log is to help
    // us determine how many static rules the people that have this problem
    // are using, and how many the browser says are available.
    if (e.message.includes("The set of enabled rulesets exceeds the rule count limit")) {
      const availableRuleCountAfter =
            await browser.declarativeNetRequest.getAvailableStaticRuleCount();
      const currentEnabledRulesetIdsAfter =
            await browser.declarativeNetRequest.getEnabledRulesets();

      const serverLogger = new ServerLogger("dnr_filters");
      serverLogger.debug("exceeded_static_rule_count_limit", {
        enableRulesetIds,
        enableRuleCount: sumRuleCounts(enableRulesetIds),
        disableRulesetIds,
        disableRuleCount: sumRuleCounts(disableRulesetIds),
        currentEnabledRulesetIdsBefore,
        currentEnabledRulesetIdsAfter,
        currentEnabledRuleCountBefore:
          sumRuleCounts(currentEnabledRulesetIdsBefore),
        currentEnabledRuleCountAfter:
          sumRuleCounts(currentEnabledRulesetIdsAfter),
        availableRuleCountBefore,
        availableRuleCountAfter
      });
    }

    throw e;
  }
}

async function enableRuleset(rulesetId) {
  if (browser.declarativeNetRequest) {
    if (rulesetExistsInManifest(rulesetId)) {
      // Don't enable already enabled ruleset (causes error in Safari)
      let enabledRulesetIds =
        await browser.declarativeNetRequest.getEnabledRulesets();
      if (!enabledRulesetIds.includes(rulesetId)) {
        await updateEnabledRulesets(enabledRulesetIds, [rulesetId], []);
      }
    }
  }
}

/**
 * Turns a static ruleset off, keeping the changes that diff updates made to
 * it.
 * @ignore
 * @param {string} rulesetId The ID of the ruleset.
 */
export async function disableStaticRuleset(rulesetId) {
  // Don't disable already disabled ruleset (causes error in Safari)
  const enabledRulesetIds =
    await browser.declarativeNetRequest.getEnabledRulesets();
  if (enabledRulesetIds.includes(rulesetId)) {
    await updateEnabledRulesets(enabledRulesetIds, [], [rulesetId]);
  }
}

async function disableRuleset(rulesetId) {
  if (browser.declarativeNetRequest && rulesetExistsInManifest(rulesetId)) {
    await disableStaticRuleset(rulesetId);
    await disableDynamicRules(rulesetId);

    if (!isSafari()) {
      let enableRuleIds =
        await browser.declarativeNetRequest.getDisabledRuleIds({
          rulesetId
        });
      await browser.declarativeNetRequest.updateStaticRules({
        rulesetId,
        enableRuleIds
      });
    }
  }
}

/**
 * @ignore
 * @param {Array<*>} bundledSubscriptions Bundled subscriptions
 * @param {String} bundledSubscriptionsPath Bundled subscriptions path
 */
export async function validate(bundledSubscriptions,
                               bundledSubscriptionsPath) {
  return validateSubscriptions(
    bundledSubscriptions, bundledSubscriptionsPath);
}

/**
 * Removes a subscription, without the subscriptions it requires.
 * @ignore
 * @param {string} url The URL of the subscription.
 * @param {Object} [options]
 * @param {string} [options.reason] Why it's removed.
 */
export async function remove(url, {reason} = {}) {
  let subscription = getSubscription(url);

  if (!subscription) {
    throw new Error(`Subscription does not exist: ${url}`);
  }

  if (browser.declarativeNetRequest) {
    if (subscription instanceof FullUpdatableSubscription) {
      await disableDynamicRules(subscription.url);
    }
    else {
      await disableRuleset(subscription.id);
    }
  }

  // The change is made before the ledger is written, so that anything
  // observing the subscriptions sees it right away. The ledger is still
  // persisted first, since the subscriptions are only saved later.
  filterEngine.filterStorage.removeSubscription(subscription);
  await recordChange(subscription, STATES.REMOVED, reason);
}

async function migrateSubscriptionToMv3(subscription) {
  let subscriptionInfo = addonBundledSubscriptions.find(
    it => it.mv2_url == subscription.url);
  let url = subscriptionInfo ? subscriptionInfo.url : subscription.url;
  await add(url, {
    downloadCount: subscription.downloadCount,
    version: subscription.version,
    reason: REASONS.MIGRATION
  });
  if (!subscription.enabled) {
    await disable(url, {reason: REASONS.MIGRATION});
  }
}

/**
 * @ignore
 */
export async function recoverMigrationErrorSubscriptions() {
  let sucessfullyRecoveredIndices = [];

  let errors = Prefs.migration_subscription_errors;

  if (!Array.isArray(errors)) {
    errors = [];
  }

  for (let i = 0; i < errors.length; i++) {
    let migrationError = errors[i];

    try {
      await migrateSubscriptionToMv3(migrationError.subscription);
      sucessfullyRecoveredIndices.push(i);
    }
    catch (e) {
      // Nothing extra to do here. We just weren't able to recover this one.
    }
  }

  if (sucessfullyRecoveredIndices.length > 0) {
    errors = errors.filter((_e, index) =>
      !sucessfullyRecoveredIndices.includes(index));
    Prefs.migration_subscription_errors = errors;
  }
}

/**
 * @ignore
 */
export async function updateSubscriptionInformation() {
  let removeUrls = [];

  for (let subscription of filterEngine.filterStorage.subscriptions()) {
    if (subscription instanceof RegularSubscription) {
      let subscriptionInfo = addonBundledSubscriptions.find(
        x => x.url == subscription.url);
      if (!subscriptionInfo && !subscription.hasBundledFilters) {
        // A downloadable subscription still on a bundled subscription's MV2
        // URL was left behind by an MV2 to MV3 migration that was marked as
        // done before its changes were saved (LOVEAB-86).
        subscriptionInfo = addonBundledSubscriptions.find(
          x => x.mv2_url == subscription.url);
      }

      if (subscription.hasBundledFilters) {
        if (subscriptionInfo) {
          // Existing bundled subscription, after the update it's still a
          // bundled subscription.

          try {
            let {filterText} = await getFilterText(subscriptionInfo);
            subscription.setFilterText(filterText);
          }
          catch (e) {
            // We already warn if the file doesn't exist on startup, so
            // we can ignore an error loading the bundled file here.
          }

          subscription.diffURL = subscriptionInfo.diff_url;
          subscription.title = subscriptionInfo.title;
          subscription.homepage = subscriptionInfo.homepage;
        }
        else {
          // Existing bundled subscription, but after the update it's been
          // removed from the extension's bundled subscriptions.

          removeUrls.push(subscription.url);
        }
      }
      else if (subscriptionInfo) {
        // Existing custom user subscription, after the update it's now bundled
        // so we should migrate to the bundled one.

        let migrateToBundled = async() => {
          await add(subscriptionInfo.url, {
            downloadCount: subscription.downloadCount,
            version: subscription.version,
            reason: REASONS.MIGRATION
          });
          if (subscription.disabled) {
            await disable(subscriptionInfo.url, {reason: REASONS.MIGRATION});
          }
        };

        if (subscriptionInfo.url === subscription.url) {
          // Same URL, so the custom one has to be removed before the bundled
          // one can be created.
          await remove(subscription.url, {reason: REASONS.MIGRATION});
          await migrateToBundled();
        }
        else {
          // Add the bundled one before removing the one on its MV2 URL, so
          // being stopped in between leaves a duplicate to clean up on the
          // next start rather than neither. If the bundled one is already
          // there, there's only the duplicate to remove.
          if (!getSubscription(subscriptionInfo.url)) {
            await migrateToBundled();
          }
          await remove(subscription.url, {reason: REASONS.MIGRATION});
        }
      }
    }
  }

  for (let url of removeUrls) {
    await remove(url, {reason: REASONS.MIGRATION});
  }
}

export function getSubscriptions() {
  let result = [];

  for (let subscription of filterEngine.filterStorage.subscriptions()) {
    if (subscription instanceof RegularSubscription) {
      result.push(convertSubscription(subscription));
    }
  }

  return result;
}

/**
 * @ignore
 * @param {boolean} url Is synchronizing for passed URL?
 * @returns {boolean}
 */
export function isSynchronizing(url) {
  return filterEngine.filterStorage.synchronizer.isExecuting(url);
}

/**
 * Adds a subscription, without the subscriptions it requires.
 * @ignore
 * @param {string} url The URL of the subscription.
 * @param {Object} [properties] Set on the new subscription, see `add()`.
 */
export async function add(url, properties = {}) {
  if (!Subscription.isValidURL(url)) {
    throw new Error(`Invalid subscription URL provided: ${url}`);
  }

  let {filterStorage} = filterEngine;

  let subscription = Subscription.fromURL(url);

  if (browser.declarativeNetRequest && !subscription.downloadable) {
    let subscriptionInfo = addonBundledSubscriptions.find(x => x.url == url);
    let filterText;
    let params;
    try {
      ({filterText, params} = await getFilterText(subscriptionInfo));
    }
    catch (e) {
      // We already warn if the file doesn't exist on startup, so
      // we can ignore an error loading the bundled file here.
    }

    if (filterText) {
      subscription.setFilterText(filterText);
    }

    if (params) {
      subscription.setParams(params);
    }
  }

  if ("title" in properties) {
    subscription.title = properties.title;
  }
  if ("homepage" in properties) {
    subscription.homepage = properties.homepage;
  }
  if ("downloadCount" in properties) {
    subscription.downloadCount = properties.downloadCount;
  }
  if ("version" in properties) {
    subscription.version = properties.version;
  }
  if ("lastDownload" in properties) {
    subscription.lastDownload = properties.lastDownload;
  }
  if ("privileged" in properties) {
    subscription.privileged = properties.privileged;
  }
  if ("diffURL" in properties) {
    subscription.diffURL = properties.diffURL;
  }
  if ("lastModified" in properties) {
    subscription.lastModified = properties.lastModified;
  }

  let isNew = !filterStorage.hasSubscription(subscription);
  filterStorage.addSubscription(subscription);
  if (isNew) {
    await recordChange(
      subscription,
      subscription.disabled ? STATES.DISABLED : STATES.ENABLED,
      properties.reason
    );
  }

  if (browser.declarativeNetRequest && !subscription.downloadable) {
    await enableRuleset(subscription.id);
  }

  if (!subscription.lastDownload &&
      !isSynchronizing(subscription.url)) {
    filterStorage.synchronizer.execute(subscription);
  }
}

/**
 * Adds the missing ones among the lists that a combined list includes, in
 * its place. Unlike `add()` of them, it skips the ones that are added
 * already.
 * @param {Array<string>} urls The URLs of the lists it includes.
 * @param {string} [reason] Why the combined list is added.
 */
async function addIncludedSubscriptions(urls, reason) {
  const errors = [];
  for (const url of urls) {
    if (getSubscription(url)) {
      continue;
    }

    try {
      await addWithRequiredSubscriptions(url, {reason});
    }
    catch (e) {
      errors.push(...(e instanceof AggregateError ? e.errors : [e]));
    }
  }
  throwErrors(errors);
}

/**
 * The public `add()`. Only it and the public `enable()` bring the required
 * subscriptions. Restoring subscriptions from the ledger and moving them to
 * Manifest V3 call the internal functions instead, to keep their recorded
 * state.
 * @ignore
 * @param {string} url The URL of the subscription.
 * @param {Object} [properties] See `add()`.
 */
export async function addWithRequiredSubscriptions(url, properties = {}) {
  const includedURLs = getIncludedSubscriptionURLs(url);
  if (includedURLs.length > 0) {
    await addIncludedSubscriptions(includedURLs, properties.reason);
    return;
  }

  const errors = [];
  const requiredSubscriptions = getRequiredSubscriptions(url);
  // A subscription that is already added keeps its required subscriptions in
  // whatever state the user left them.
  if (requiredSubscriptions.length > 0 && !getSubscription(url)) {
    errors.push(...await addOrEnableRequiredSubscriptions(
      requiredSubscriptions, properties.reason));
  }

  try {
    await add(url, properties);
  }
  catch (e) {
    errors.push(e);
  }
  throwErrors(errors);
}

/**
 * Enables a subscription, without the subscriptions it requires.
 * @ignore
 * @param {string} url The URL of the subscription.
 * @param {Object} [options]
 * @param {string} [options.reason] Why it's enabled.
 */
export async function enable(url, {reason} = {}) {
  const subscription = getSubscription(url);

  if (!subscription) {
    throw new Error(`Subscription does not exist: ${url}`);
  }

  if (browser.declarativeNetRequest) {
    await enableRuleset(subscription.id);
  }

  // Note: we must mark the subscription as enabled after
  // we actually finish with the restoring of dynamic rules
  // as marking subscription as enabled triggers the subscription update,
  // and the diff update processing which includes dynamic rules operations
  // can happen in parallel with restoring of dynamic rules here.
  const wasDisabled = subscription.disabled;
  subscription.disabled = false;
  if (wasDisabled) {
    await recordChange(subscription, STATES.ENABLED, reason);
  }
}

async function enableWithRequiredSubscriptions(url, options = {}) {
  const errors = [];
  const subscription = getSubscription(url);
  // Only turning a disabled subscription back on brings the ones it requires
  const requiredSubscriptions = subscription && subscription.disabled ?
    getRequiredSubscriptions(url) : [];
  if (requiredSubscriptions.length > 0) {
    errors.push(...await addOrEnableRequiredSubscriptions(
      requiredSubscriptions, options.reason));
  }

  try {
    await enable(url, options);
  }
  catch (e) {
    errors.push(e);
  }
  throwErrors(errors);
}

/**
 * Disables a subscription.
 * @ignore
 * @param {string} url The URL of the subscription.
 * @param {Object} [options]
 * @param {string} [options.reason] Why it's disabled.
 */
export async function disable(url, {reason} = {}) {
  let subscription = getSubscription(url);

  if (!subscription) {
    throw new Error(`Subscription does not exist: ${url}`);
  }

  let wasDisabled = subscription.disabled;
  subscription.disabled = true;
  if (!wasDisabled) {
    await recordChange(subscription, STATES.DISABLED, reason);
  }

  if (browser.declarativeNetRequest) {
    if (subscription instanceof FullUpdatableSubscription) {
      await disableDynamicRules(subscription.url);
    }
    else {
      await disableRuleset(subscription.id);
    }
  }
}

function migrationNeeded() {
  if (browser.runtime.getManifest().manifest_version == 2) {
    return false;
  }

  for (let subscription of filterEngine.filterStorage.subscriptions()) {
    if (subscription.downloadable) {
      return true;
    }
  }

  return false;
}

/**
 * @ignore
 * @param {Subscription} subscription
 * @param {string} error
 */
export function saveMigrationError(subscription, error) {
  let errors = Prefs.migration_subscription_errors;
  errors.push({subscription, error});
  Prefs.migration_subscription_errors = errors;
}

/**
 * @ignore
 */
export async function migrate() {
  await initializer.start();

  if (!migrationNeeded()) {
    return;
  }

  let downloadables = await getSubscriptions();
  for (let downloadable of downloadables) {
    // some subscriptions are already `CountableSubscription`,
    // that were migrated from MV2 to MV3 without diff updated.
    if (!downloadable.downloadable) {
      continue;
    }

    await remove(downloadable.url, {reason: REASONS.MIGRATION}); // MV2 URL
    try {
      await migrateSubscriptionToMv3(downloadable);
    }
    catch (e) {
      sentry.reportError(e);
      saveMigrationError(downloadable, e.message);
    }
  }
}

/**
 * Throws the given errors, one on its own, several together.
 * @ignore
 * @param {Array<Error>} errors The errors.
 */
export function throwErrors(errors) {
  if (errors.length === 1) {
    throw errors[0];
  }
  if (errors.length > 1) {
    throw new AggregateError(errors, errors.map(e => e.message).join("; "));
  }
}

/**
 * @ignore
 */
export async function ensureDNRRulesetsEnabled() {
  if (browser.declarativeNetRequest) {
    const enableRulesetIds = [];

    let enabledItems = await browser.declarativeNetRequest.getEnabledRulesets();
    let toDisable = new Set(enabledItems);

    for (let subscription of filterEngine.filterStorage.subscriptions()) {
      const alreadyEnabled = enabledItems.includes(subscription.id);
      const shouldBeEnabled = !subscription.disabled;

      if (!alreadyEnabled && shouldBeEnabled &&
          rulesetExistsInManifest(subscription.id)) {
        enableRulesetIds.push(subscription.id);
      }

      if (shouldBeEnabled) {
        toDisable.delete(subscription.id);
      }
    }

    const disableRulesetIds = Array.from(toDisable);
    if (enableRulesetIds.length === 0 && disableRulesetIds.length === 0) {
      return;
    }

    try {
      await updateEnabledRulesets(
        enabledItems,
        enableRulesetIds,
        disableRulesetIds
      );
      return;
    }
    catch (e) {
      if (enableRulesetIds.length + disableRulesetIds.length === 1) {
        throw e;
      }
    }

    // Retry one ruleset at a time, so that a ruleset that doesn't fit within
    // the browser's static rule count limit doesn't keep the others from
    // being enabled or disabled.
    let errors = [];
    let retry = async(enableIds, disableIds) => {
      try {
        await updateEnabledRulesets(
          await browser.declarativeNetRequest.getEnabledRulesets(),
          enableIds,
          disableIds
        );
      }
      catch (e) {
        errors.push(e);
      }
    };

    if (disableRulesetIds.length > 0) {
      await retry([], disableRulesetIds);
    }
    for (let rulesetId of enableRulesetIds) {
      await retry([rulesetId], []);
    }

    throwErrors(errors);
  }
}

export default {
  /**
   * The URL of the Acceptable Ads subscription.
   * @type {string}
   */
  get ACCEPTABLE_ADS_URL() {
    return browser.declarativeNetRequest ?
      ACCEPTABLE_ADS_MV3_URL :
      ACCEPTABLE_ADS_MV2_URL;
  },

  /**
   * The UUID of the Acceptable Ads subscription.
   * @type {string}
   */
  ACCEPTABLE_ADS_ID,

  /**
   * The URL of the Acceptable Ads
   * without third-party tracking subscription.
   * @type {string}
   */
  get ACCEPTABLE_ADS_PRIVACY_URL() {
    return browser.declarativeNetRequest ?
      ACCEPTABLE_ADS_PRIVACY_MV3_URL :
      ACCEPTABLE_ADS_PRIVACY_MV2_URL;
  },

  /**
   * The UUID of the Acceptable Ads without third-party tracking subscription.
   * @type {string}
   */
  ACCEPTABLE_ADS_PRIVACY_ID,

  /**
   * The reasons that can be passed when adding, enabling, disabling or
   * removing a subscription. The latest change of every subscription is
   * recorded together with its reason, also after the subscription has
   * been removed.
   * - `DEFAULT` - Added as one of the default subscriptions.
   * - `USER_ACTION` - Changed by the user.
   * - `ADMIN_POLICY` - Changed by an administrator policy.
   * - `MIGRATION` - Changed while migrating or updating the extension's
   *   subscriptions.
   * - `REDIRECT` - Replaced because the subscription's server redirected it
   *   to another URL.
   * - `PLAN_CHANGE` - Changed because the user's plan changed.
   * - `RECOVERY` - Restored after being lost.
   * - `SNAPSHOT` - Recorded from the existing subscriptions when nothing had
   *   been recorded yet. Not meant to be passed by callers.
   * - `UNKNOWN` - No reason was provided.
   * @type {Object<string, string>}
   */
  REASONS,

  /**
   * A resource that provides a list of filters that decide what to block.
   * @typedef {Object} Subscription
   * @property {boolean} downloadable Indicates whether this subscription is
   *                                  downloaded and updated with full update
   *                                  over the network.
   * @property {boolean} updatable Indicates whether this subscription can be
   *                               updated with either full or diff update
   *                               over the network.
   * @property {?string} diffURL The URL of diff updates endpoint for
   *                             DiffUpdatableSubscriptions in MV3.
   * @property {?boolean} downloading Indicates whether the subscription is
   *                                  currently downloading (updatable
   *                                  subscriptions only).
   * @property {?string} downloadStatus The status of the most recent download
   *   attempt (updatable subscriptions only). It can have the following values:
   * - `synchronize_ok` - The subscription is perfectly fine.
   * - `synchronize_connection_error` - An error has occurred when trying to
   *   download the subscription.
   * - `synchronize_invalid_url` - The subscription URL is invalid.
   * - `synchronize_invalid_data` - The downloaded data does not have the
   *   expected format.
   * - `synchronize_too_many_filters` - A custom user subscription cannot
   *   update because there aren't enough dynamic rules available.
   * - `synchronize_dnr_error` - Downloading succeeded but, an error occurred
   *   while updating the custom subscription.
   * - `synchronize_diff_too_many_filters` - A diff updatable subscription
   *   cannot update because there aren't enough dynamic rules available.
   * - `synchronize_diff_too_old` - An error occurred when trying to download
   *   the diffs. The bundled subscription is too old.
   * - `synchronize_diff_error` - Downloading succeeded but, an error occurred
   *   while updating the diff updatable subscription.
   * - null - The initial download is not completed yet, or the subscription is
   *   not updatable.
   * @property {boolean} enabled Indicates whether this subscription will
   *                             be applied.
   * @property {?boolean} rulesetEnabled Whether the browser reports the
   *   subscription's static ruleset as enabled. Only on Manifest V3, only
   *   for subscriptions bundled with the extension, and only on the
   *   subscriptions returned by `getSubscriptions()`. An enabled
   *   subscription with `rulesetEnabled: false` has none of its static
   *   network-blocking rules applied, e.g. because its ruleset didn't fit
   *   the static rule limit shared by all extensions.
   * @property {?number} expires Epoch time when the subscription must be
   *                             downloaded (downloadable subscriptions
   *                             only).
   * @property {?string} homepage Website of the project that manages
   *                              this filter list.
   * @property {?number} lastDownload Epoch time when the subscription
   *                                  was last downloaded to your machine
   *                                  (downloadable subscriptions only).
   * @property {?string} lastModified String representation of the date when the
   *                                  filter list was last modified. In case of
   *                                  a DiffUpdatableSubscription, it is the
   *                                  base date used to calculate the diffs.
   * @property {?number} lastSuccess Epoch time when this subscription was last
   *                                 successfully downloaded (downloadable
   *                                 subscriptions only).
   * @property {?boolean} privileged True if this subscription can load filters
   *                                 that require privileged access, like
   *                                 snippets.
   * @property {?number} softExpiration Epoch time for the next attempt to
   *                                    download the subscription. Can be
   *                                    updated even if the subscription was
   *                                    not downloaded. If `expires` is closer,
   *                                    then `expires` prevail. (downloadable
   *                                    subscriptions only).
   * @property {string} title The display name of the subscription.
   *                          If not provided, falls back to the URL.
   * @property {string} url Where the subscription can be found in plain text.
   *                        Used a the identifier.
   * @property {string} version The version provided by the subscription's
   *                            metadata. Defaults to '0' if not provided. It
   *                            might be set if the subscription is not
   *                            downloadable.
   */

  /**
   * Creates a new subscription from a given URL. The subscription also gets
   * synchronised if it had not been previously downloaded.
   * Once `addDefaults()`, or the migration away from the lists that combine
   * others, has picked EasyList plus language-only lists for the
   * installation (also when that's EasyList alone), adding a bundled
   * subscription that isn't added yet first handles the bundled subscriptions
   * that it `requires`, directly or indirectly: the missing ones are added,
   * and the disabled ones are enabled, both with the same `reason`. If one of
   * them fails, the subscription is still added, and the errors are thrown
   * afterwards.
   * From then on, a list that combines a language list with EasyList, such
   * as "EasyList Germany+EasyList", isn't added. The missing ones among the
   * lists it includes are added instead, with only the `reason` of
   * `properties`, so `onAdded` and `has()` don't report the list itself. This
   * keeps working once the combined lists are no longer bundled.
   * @param {string} url The URL of the subscription to be added.
   * @param {object} [properties] An object containing properties to be
   *                              set on the new subscription.
   * @param {string} [properties.title] The display name of the subscription.
   *                                    If not provided, falls back to the URL.
   * @param {string} [properties.homepage] Website of the project that
   *                                       manages this filter list.
   * @param {boolean} [properties.privileged] Whether or not this subscription
   *                                          is allowed to run snippets.
   * @param {string} [properties.reason] Why the subscription is added.
   *                                     One of `REASONS`.
   * @return {Promise}
   * @throws {Error} Invalid subscription URL provided.
   */
  add: addWithRequiredSubscriptions,

  /**
   * Adds a list of default subscriptions based on the provided bundled
   * subscriptions from the EWE.start() call.
   * Subscriptions are selected based on relevant language, type of
   * circumvention, and type of allowing.
   * Lists that combine other lists (those with `includes`) aren't selected.
   * Instead, each selected list brings the bundled lists it `requires`,
   * including the ones those require in turn.
   * @param {string} [uiLanguage] The relevant language used for determining
   * which subscriptions to add. If omitted or null, browser.i18n.getUILanguage
   * will be used. If browser.i18n.getUILanguage is unavailable,
   * navigator.language is used.
   * @param {bool} [force = false]
   * @param {object} [options]
   * @param {string} [options.reason = REASONS.DEFAULT] Why the subscriptions
   *   are added. One of `REASONS`.
   * @throws {Error} No default language subscription
   * @throws {Error} No anti-circumvention subscription
   * @throws {Error} No allowing subscription
   * @see {@link #start|start()}
   * @return {Promise}
   */
  async addDefaults(uiLanguage, force = false,
                    {reason = REASONS.DEFAULT} = {}) {
    let subscriptions = [];

    if (force || shouldAddDefaultSubscriptions()) {
      let defaultSubscriptions = getDefaultSubscriptions(uiLanguage);
      if (!defaultSubscriptions.hasDefaultLang) {
        throw Error("No default language subscription");
      }

      if (!defaultSubscriptions.hasAntiCV) {
        throw Error("No anti-circumvention subscription");
      }

      if (!defaultSubscriptions.hasAA) {
        throw Error("No allowing subscription");
      }

      subscriptions.push(...defaultSubscriptions.chosenSubscriptions);
    }

    if (subscriptions.length === 0) {
      await recordAddDefaultsSkipped();
      return;
    }

    // Set before adding, so that it holds even if the extension stops part
    // way. Keep the first reason, so that the recovery after a partly failed
    // first run doesn't report a new install as a recovery.
    if (!Prefs.language_only_filter_lists) {
      Prefs.language_only_filter_lists =
        KNOWN_REASONS.has(reason) ? reason : REASONS.UNKNOWN;
    }

    // Keep adding the remaining subscriptions if one fails, e.g. when its
    // ruleset doesn't fit within the browser's static rule count limit.
    let errors = [];
    await withKeepAlive(async () => {
      await recordAddDefaultsStart();
      for (let subscription of subscriptions) {
        try {
          // The required subscriptions are already in the list, in order.
          await add(browser.declarativeNetRequest ?
            subscription.url : subscription.mv2URL, {reason});
        }
        catch (e) {
          errors.push(e);
        }
      }
      await recordAddDefaultsEnd(errors.length);
    });

    throwErrors(errors);
  },

  /**
   * Returns an array of subscription objects for all subscriptions that are
   * downloaded and updated over the network.
   * @return {Promise<Array<Subscription>>}
   * @deprecated Use {@link #getSubscriptions|getSubscriptions()} instead
   */
  async getDownloadable() {
    const subscriptions = getSubscriptions();
    return subscriptions.map(each => {
      delete each.updatable; // newly introduced
      return each;
    });
  },

  /**
   * Returns an array of subscription objects for all subscriptions that are
   * downloaded and updated over the network.
   * @return {Promise<Array<Subscription>>}
   */
  async getSubscriptions() {
    const enabledRulesetIds = await getEnabledRulesetIds();
    const subscriptions = getSubscriptions();
    return subscriptions.map(each => {
      delete each.downloadable; // deprecated
      if (enabledRulesetIds && rulesetExistsInManifest(each.id)) {
        each.rulesetEnabled = enabledRulesetIds.includes(each.id);
      }
      return each;
    });
  },

  /**
   * Returns an array of subscription objects for a given filter.
   * @param {string} text The filter rule for which to look.
   * @return {Promise<Array<Subscription>>}
   */
  async getForFilter(text) {
    return text ? Array.from(filterEngine.filterStorage.subscriptions(text),
                             convertSubscription) : [];
  },

  /**
   * Returns the filter list of a given subscription URL.
   * @param {string} url The URL of the subscription.
   * @return {Promise<Array<Filter>>} Filters from the subscription.
   */
  async getFilters(url) {
    let subscription = getSubscription(url);
    if (subscription) {
      return Array.from(subscription.filterText(),
                        text => convertFilter(Filter.fromText(text)));
    }

    return [];
  },

  /**
   * Checks if a subscription has been added.
   * @param {string} url The URL of the subscription to be checked.
   * @return {Promise<boolean>} True if a subscription has been added.
   * @throws {TypeError} Invalid URL provided.
   */
  async has(url) {
    return getSubscription(new URL(url).href) != null;
  },

  /**
   * Enables a previously disabled subscription. Has no effect otherwise.
   * Once `addDefaults()`, or the migration away from the lists that combine
   * others, has picked EasyList plus language-only lists for the
   * installation (also when that's EasyList alone), enabling a disabled
   * bundled subscription first handles the bundled subscriptions that it
   * `requires`, like `add()` does. If one of them fails, the subscription is
   * still enabled, and the errors are thrown afterwards.
   * @param {string} url The URL of the subscription to be enabled.
   * @param {object} [options]
   * @param {string} [options.reason] Why the subscription is enabled.
   *                                  One of `REASONS`.
   * @return {Promise}
   * @throws {Error} Subscription does not exist.
   */
  enable: enableWithRequiredSubscriptions,

  /**
   * Disables a subscription so that it doesn't have any
   * effect until it gets enabled again.
   * @param {string} url The URL of the subscription to be disabled.
   * @param {object} [options]
   * @param {string} [options.reason] Why the subscription is disabled.
   *                                  One of `REASONS`.
   * @return {Promise}
   * @throws {Error} Subscription does not exist.
   */
  disable,

  /**
   * Removes the subscription for the given URL.
   * It will no longer have any effect.
   * @param {string} url The URL of the subscription to be removed.
   * @param {object} [options]
   * @param {string} [options.reason] Why the subscription is removed.
   *                                  One of `REASONS`.
   * @return {Promise}
   * @throws {Error} Subscription does not exist.
   */
  remove,

  /**
   * The latest recorded change of a subscription.
   * @typedef {Object} SubscriptionLedgerEntry
   * @property {string} url The URL of the subscription.
   * @property {string} state The state the subscription was changed to:
   *                          `enabled`, `disabled` or `removed`.
   * @property {string} reason Why the subscription was changed. One of
   *                           `REASONS`.
   * @property {number} ts Epoch time in milliseconds when the change was
   *                       recorded.
   * @property {?boolean} rulesetEnabled Whether the browser reports the
   *   subscription's static ruleset as enabled. Only on Manifest V3, and only
   *   for subscriptions bundled with the extension. Worked out from the
   *   browser when the ledger is read, not recorded in it.
   */

  /**
   * Returns the latest recorded change of every subscription, including
   * subscriptions that have since been removed.
   * @return {Promise<Array<SubscriptionLedgerEntry>>}
   */
  async getLedger() {
    let entries = await getLedgerEntries();
    return Object.entries(entries).map(([url, entry]) => ({url, ...entry}));
  },

  /**
   * Restores the subscriptions that were recorded as enabled or disabled but
   * are missing, and re-enables the ones that were recorded as enabled but
   * are disabled. Subscriptions recorded as removed are left untouched, and
   * no subscription is ever removed or disabled unless it is being restored
   * in its disabled state. Premium subscriptions are only restored if the
   * user has a premium plan. Restored subscriptions are recorded with
   * `REASONS.RECOVERY`.
   * @return {Promise<{restored: Array<string>,
   *   skipped: Array<{url: string, reason: string}>,
   *   errors: Array<{url: string, error: string}>}>} The URLs of the restored
   *   subscriptions, the ones that needed restoring but were skipped and why
   *   (`no_premium`), and the errors of the ones that couldn't be restored.
   */
  async restoreFromLedger() {
    let restored = [];
    let skipped = [];
    let errors = [];
    let options = {reason: REASONS.RECOVERY};
    let entries = await getLedgerEntries();
    let hasPremium = await account.hasPremium();

    await withKeepAlive(async () => {
      for (let [url, {state}] of Object.entries(entries)) {
        if (state === STATES.REMOVED) {
          continue;
        }

        try {
          let subscription = getSubscription(url);
          let needsRestoring = !subscription ||
            (state === STATES.ENABLED && subscription.disabled);
          if (!needsRestoring) {
            continue;
          }

          let {id} = subscription || Subscription.fromURL(url);
          if (!hasPremium && PREMIUM_SUBSCRIPTION_IDS.includes(id)) {
            skipped.push({url, reason: "no_premium"});
            continue;
          }

          if (!subscription) {
            await add(url, options);
            if (state === STATES.DISABLED) {
              await disable(url, options);
            }
          }
          else {
            await enable(url, options);
          }
          restored.push(url);
        }
        catch (e) {
          errors.push({url, error: e.message});
        }
      }
    });

    return {restored, skipped, errors};
  },

  /**
   * Forces a new version of a subscription with the
   * given URL to be downloaded immediately.
   * @param {?string} [url] The URL of the subscription to be synchronized.
   *   If omitted, all subscriptions will be synchronized.
   * @return {Promise} Resolves when syncing has been successfully
   *   triggered. Syncing may not be completed when this promise
   *   resolves.
   * @throws {Error} Subscription does not exist.
   */
  async sync(url) {
    let subscriptions = [];
    let {filterStorage} = filterEngine;

    if (url) {
      let subscription = getSubscription(url);

      if (!subscription) {
        throw new Error(`Subscription does not exist: ${url}`);
      }

      subscriptions.push(subscription);
    }
    else {
      for (let subscription of filterStorage.subscriptions()) {
        if (subscription instanceof RegularSubscription) {
          subscriptions.push(subscription);
        }
      }
    }
    for (let subscription of subscriptions) {
      if (!isSynchronizing(subscription.url)) {
        filterStorage.synchronizer.execute(subscription, true);
      }
    }
  },

  /**
   * Defines the recommended filter subscriptions per language.
   * @typedef {Object} Recommendation
   * @property {string} id The identifier for this subscription.
   * @property {Array<string>} languages The languages that this recommendation
   *                                      would match to.
   * @property {string} title The display name of the recommended subscription.
   * @property {Array<string>} requires A list of subscriptions that this
   *                                    one depends on.
   * @property {?boolean} privileged True if this subscription can load filters
   *                                 that require privileged access, like
   *                                 snippets.
   * @property {string} type The kind of content targeted by this
   *                         recommended subscription.
   * @property {string} url Where the recommended subscription can be found
   *                        in plain text.
   * @property {?string} mv2URL Where the recommended subscription can be found
   *                            for MV2 in plain text (Manifest V3 only).
   * @property {boolean} hidden True if the subscription shouldn't be offered
   *   to users, because it belongs to the other way of picking language lists
   *   than the one this installation uses. Until `addDefaults()`, or the
   *   migration away from the lists that combine others, has picked
   *   EasyList plus language-only lists for the installation (also when
   *   that's EasyList alone), those language-only lists (`ads` lists that
   *   `requires` others) are hidden. From then on, the `ads` lists that
   *   combine others, such as "EasyList Germany+EasyList", are hidden
   *   instead. Lists of other types are never hidden.
   */

  /**
   * Returns an array of all recommended subscriptions, including the hidden
   * ones.
   * @return {Array<Recommendation>}
   */
  getRecommendations() {
    return Array.from(recommendations(), convertRecommendation);
  },

  /**
   * Returns the URLs of the lists that a combined list such as
   * "EasyList Germany+EasyList" includes, which `add()` adds in its place if
   * they're missing, once `addDefaults()`, or the migration away from the
   * lists that combine others, has picked EasyList plus language-only lists
   * for the installation. This keeps working once the combined lists are no
   * longer bundled, for admin policies. Call it once `EWE.start()` has
   * resolved.
   * @param {string} url The URL of the list, on either manifest version.
   * @return {Array<string>} The URLs, for the manifest version in use. Empty
   *   if `add()` adds the list itself.
   */
  getIncludedSubscriptionURLs,

  /**
   * Returns whether Acceptable Ads or Acceptable Ads Privacy subscription
   * is added and enabled.
   * @return {Boolean}
   */
  hasAcceptableAdsEnabled,

  /**
   * Returns an array of MV2 to MV3 migration errors and the related
   * subscription.
   * @return {Promise<Array<Subscription, string>>} The migration errors.
   */
  async getMigrationErrors() {
    let errors = Prefs.migration_subscription_errors;

    if (!Array.isArray(errors)) {
      errors = [];
    }

    return errors;
  },

  /**
   * Clears the migration errors.
   * @return {Promise}
   */
  async clearMigrationErrors() {
    Prefs.migration_subscription_errors = [];
  },

  /**
   * Emitted when a new subscription is added.
   * @event
   * @type {EventDispatcher<Subscription>}
   */
  onAdded: new EventDispatcher(dispatch => {
    filterNotifier.on("subscription.added", makeListener(dispatch));
  }),

  /**
   * Emitted when any property of the subscription has changed.
   * The name of the specific property is provided as a string, except
   * when the subscription has been updated, where it will be null.
   *
   * @event
   * @type {EventDispatcher<Subscription, string>}
   */
  onChanged: new EventDispatcher(dispatch => {
    function makeChangeListener(property) {
      // This name differs between EWE and adblockpluscore.
      if (property == "disabled") {
        property = "enabled";
      }

      return subscription => {
        // the subscription might be already removed,
        // so we might need to skip emitting events
        if ((subscription instanceof RegularSubscription) &&
             getSubscription(subscription.url)) {
          dispatch(convertSubscription(subscription), property);
        }
      };
    }

    let properties = ["disabled", "title", "homepage", "lastDownload",
                      "downloadStatus", "downloading", "privileged",
                      "lastModified"];
    for (let property of properties) {
      filterNotifier.on(`subscription.${property}`,
                        makeChangeListener(property));
    }

    filterNotifier.on("subscription.updated", makeChangeListener(null));
  }),

  /**
   * Emitted when a subscription is removed.
   * @event
   * @type {EventDispatcher<Subscription>}
   */
  onRemoved: new EventDispatcher(dispatch => {
    filterNotifier.on("subscription.removed", makeListener(dispatch));
  })
};
