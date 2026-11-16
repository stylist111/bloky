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
import {truncateTimestampToDayStart} from "#adblockpluscore/lib/time.js";
import {recommendations} from "#adblockpluscore/lib/recommendations.js";
import {sha256Prefix} from "../../all/hashing.js";
import {getAllFacts} from "../remote-config/storage.js";
import {TRACKED_URLS, toTrackedFilterListUrl}
  from "../remote-config/filter-list-urls.js";
import {Prefs} from "../prefs.js";
import sentry from "../sentry.js";
import {STATES, getEntries as getLedgerEntries}
  from "../subscription-ledger.js";
import {sumRuleCounts, getEnabledRulesetIds}
  from "../subscriptions-utils.js";

// Hashed in place of a URL for the ledger value that sums up the language
// filter lists.
const LANGUAGE_FILTER_LISTS = "language_filter_lists";

/**
 * Rounds a value to a single significant figure.
 *
 * For example, 5 stays 5, 53 rounds to 50, 753 rounds to 800.
 *
 * This allows bucketing values of varying orders of magnitude without needing
 * to specify the size of the buckets up front.
 *
 * @param {number} x - An unrounded number
 * @returns {number} The rounded value
 */
function roundSig1(x) {
  return Number(x.toPrecision(1));
}

/**
 * Picks which of two ledger entries recorded for the same tracked filter
 * list represents it. Subscribed entries win over removed ones, otherwise
 * the latest change wins.
 *
 * @param {Object} current - The entry picked so far, if any
 * @param {Object} candidate - Another entry for the same filter list
 * @returns {Object} The entry representing the filter list
 */
function pickLedgerEntry(current, candidate) {
  if (!current) {
    return candidate;
  }
  const currentRemoved = current.state === STATES.REMOVED;
  const candidateRemoved = candidate.state === STATES.REMOVED;
  if (currentRemoved !== candidateRemoved) {
    return currentRemoved ? candidate : current;
  }
  return candidate.ts > current.ts ? candidate : current;
}

/**
 * Returns the URLs that this installation subscribes to the bundled
 * language filter lists with. Those are the ads filter lists that require
 * other filter lists.
 *
 * @returns {Set<string>}
 */
function getLanguageFilterListUrls() {
  const isMV3 = !!browser.declarativeNetRequest;
  const urls = new Set();
  for (const recommendation of recommendations()) {
    if (recommendation.type == "ads" &&
        recommendation.requires && recommendation.requires.length > 0) {
      urls.add(isMV3 ? recommendation.url : recommendation.mv2URL);
    }
  }
  return urls;
}

/**
 * Builds the ledger value that sums up the language filter lists, as
 * `<hash>:requested_<n>:applied_<m>`. `requested_<n>` counts the enabled
 * language filter lists, and `applied_<m>` the ones among them whose ruleset
 * the browser reports as enabled. Manifest V2 has no rulesets, so
 * `:applied_<m>` is left out there.
 *
 * @param {Object} entries - The ledger entries, keyed by URL
 * @returns {Promise<string>}
 */
async function buildLanguageFilterListsValue(entries) {
  const languageUrls = getLanguageFilterListUrls();
  let requested = 0;
  let applied = 0;
  for (const [url, entry] of Object.entries(entries)) {
    if (entry.state == STATES.ENABLED && languageUrls.has(url)) {
      requested++;
      if (entry.rulesetEnabled) {
        applied++;
      }
    }
  }
  const hash = await sha256Prefix(LANGUAGE_FILTER_LISTS);
  const value = `${hash}:requested_${requested}`;
  return browser.declarativeNetRequest ? `${value}:applied_${applied}` : value;
}

/**
 * Builds the subscription ledger values of the filter lists included in
 * telemetry, as `<hash>:<state>:<reason>`, or `<hash>:absent` for the ones
 * that have no ledger entry. When the ledger says whether the browser has
 * enabled a filter list's bundled ruleset, `:ruleset_enabled` or
 * `:ruleset_disabled` is appended to its value. One more value sums up the
 * language filter lists (see `buildLanguageFilterListsValue()`).
 *
 * @returns {Promise<string[]|undefined>} The sorted values, or undefined if
 *   the ledger couldn't be read.
 */
async function buildFilterListsLedger() {
  let entries;
  try {
    entries = await getLedgerEntries();
  }
  catch (e) {
    sentry.reportError(e);
    return;
  }

  const entriesByTrackedUrl = new Map();
  for (const url of Object.keys(entries).sort()) {
    for (const trackedUrl of toTrackedFilterListUrl(url)) {
      entriesByTrackedUrl.set(
        trackedUrl,
        pickLedgerEntry(entriesByTrackedUrl.get(trackedUrl), entries[url])
      );
    }
  }

  const values = await Promise.all([...TRACKED_URLS].map(async url => {
    const hash = await sha256Prefix(url);
    const entry = entriesByTrackedUrl.get(url);
    if (!entry) {
      return `${hash}:absent`;
    }
    let value = `${hash}:${entry.state}:${entry.reason}`;
    if (typeof entry.rulesetEnabled == "boolean") {
      value += entry.rulesetEnabled ? ":ruleset_enabled" : ":ruleset_disabled";
    }
    return value;
  }));
  values.push(await buildLanguageFilterListsValue(entries));
  return values.sort();
}

/**
 * Reads the static rule capacity from the browser: how many static rules
 * the extension can still enable, and how many rules the rulesets the
 * browser reports as enabled contain.
 *
 * @returns {Promise<{available: number, enabled: number}|undefined>}
 *   undefined on Manifest V2, or if the browser couldn't be queried or
 *   didn't report a number.
 */
async function getStaticRuleCapacity() {
  const enabledRulesetIds = await getEnabledRulesetIds();
  if (!enabledRulesetIds) {
    return;
  }
  try {
    const available =
      await browser.declarativeNetRequest.getAvailableStaticRuleCount();
    if (typeof available != "number") {
      return;
    }
    return {available, enabled: sumRuleCounts(enabledRulesetIds)};
  }
  catch (e) {
    sentry.reportError(e);
  }
}

/**
 * Builds the client_attributes array for ping payloads.
 * @returns {Promise<Array>}
 * @ignore
 */
export async function buildClientAttributes() {
  const facts = await getAllFacts();
  const clientAttributes = [];

  if (facts.installDate) {
    clientAttributes.push({
      key: "install_time",
      value: String(truncateTimestampToDayStart(facts.installDate)),
    });
  }
  if (facts.installType) {
    clientAttributes.push({key: "install_type", value: facts.installType});
  }
  if (facts.filterLists != null) {
    clientAttributes.push({key: "filter_lists", values: facts.filterLists});
  }
  const filterListsLedger = await buildFilterListsLedger();
  if (filterListsLedger) {
    clientAttributes.push({key: "filter_lists_ledger", values: filterListsLedger});
  }
  clientAttributes.push({
    key: "language_only_filter_lists",
    value: Prefs.language_only_filter_lists || "undefined"
  });
  if (facts.customFiltersCount != null) {
    clientAttributes.push({
      key: "custom_filters_count",
      value: String(roundSig1(facts.customFiltersCount)),
    });
  }
  if (facts.dynamicRuleCount != null) {
    clientAttributes.push({
      key: "dynamic_rule_count",
      value: String(roundSig1(facts.dynamicRuleCount)),
    });
  }
  if (facts.staticRuleCount != null) {
    clientAttributes.push({
      key: "static_rule_count",
      value: String(roundSig1(facts.staticRuleCount)),
    });
  }
  const staticRuleCapacity = await getStaticRuleCapacity();
  if (staticRuleCapacity) {
    clientAttributes.push({
      key: "available_static_rule_count",
      value: String(roundSig1(staticRuleCapacity.available)),
    });
    clientAttributes.push({
      key: "enabled_static_rule_count",
      value: String(roundSig1(staticRuleCapacity.enabled)),
    });
  }

  if (facts.pingIdMintCount != null) {
    clientAttributes.push({
      key: "ping_id_mint_count",
      value: String(roundSig1(facts.pingIdMintCount)),
    });
  }
  if (facts.eventsIdMintCount != null) {
    clientAttributes.push({
      key: "events_id_mint_count",
      value: String(roundSig1(facts.eventsIdMintCount)),
    });
  }

  if (facts.clientIdRotationFrequency) {
    clientAttributes.push({
      key: "client_id_rotation_frequency",
      value: String(roundSig1(facts.clientIdRotationFrequency)),
    });
  }

  return clientAttributes;
}
