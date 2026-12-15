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
import {TRACKED_URLS, isCombinedFilterListUrl, toTrackedFilterListUrl}
  from "../remote-config/filter-list-urls.js";
import {Prefs} from "../prefs.js";
import sentry from "../sentry.js";
import {STATES, getEntries as getLedgerEntries}
  from "../subscription-ledger.js";
import {sumRuleCounts, getEnabledRulesetIds}
  from "../subscriptions-utils.js";
import {getDataLoss} from "../idb.js";
import {getAddDefaultsState} from "../add-defaults-trace.js";
import {recordAndCountActiveDevices} from "../active-devices.js";

// Hashed in place of a URL for the ledger value that sums up the language
// filter lists.
const LANGUAGE_FILTER_LISTS = "language_filter_lists";

// The corruption types Chromium names in its message about an IndexedDB data
// loss, matched in Chromium's order, see `patterns` in
// https://chromium.googlesource.com/chromium/src/+/main/third_party/leveldatabase/env_chromium.cc#601
// The message itself isn't reported, as it can contain file paths.
const CHROMIUM_CORRUPTION_PATTERNS = [
  "missing files",
  "log record too small",
  "corrupted internal key",
  "partial record",
  "missing start of fragmented record",
  "error in middle of record",
  "unknown record type",
  "truncated record at end",
  "bad record length",
  "VersionEdit",
  "FileReader invoked with unexpected value",
  "corrupted key",
  "CURRENT file does not end with newline",
  "no meta-nextfile entry",
  "no meta-lognumber entry",
  "no last-sequence-number entry",
  "malformed WriteBatch",
  "bad WriteBatch Put",
  "bad WriteBatch Delete",
  "unknown WriteBatch tag",
  "WriteBatch has wrong count",
  "bad entry in block",
  "bad block contents",
  "bad block handle",
  "truncated block read",
  "block checksum mismatch",
  "checksum mismatch",
  "corrupted compressed block contents",
  "bad block type",
  "bad magic number",
  "file is too short"
];

const DATA_LOSS_CATEGORIES = [
  ...CHROMIUM_CORRUPTION_PATTERNS.map(pattern => [
    pattern, pattern.toLowerCase().replace(/[^a-z0-9]+/g, "_")
  ]),
  ["Unknown corruption", "unknown_corruption"],
  // Chromium's message when opening the database failed again after it
  // found it corrupt.
  ["Internal error opening backing store", "open_failed"]
];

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
 * @param {Object} entries - The ledger entries, keyed by URL
 * @returns {Promise<string[]>} The sorted values.
 */
async function buildFilterListsLedger(entries) {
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
 * Counts the filter lists that combine a language filter list with EasyList
 * (see `isCombinedFilterListUrl()`) that the subscription ledger records as
 * enabled or disabled (not removed).
 *
 * @param {Object} entries - The ledger entries, keyed by URL
 * @returns {string}
 */
function buildCombinedListsValue(entries) {
  const count = Object.entries(entries).filter(
    ([url, entry]) =>
      entry.state != STATES.REMOVED && isCombinedFilterListUrl(url)
  ).length;
  return String(count);
}

/**
 * Reads the subscription ledger, reporting it if that fails.
 *
 * @returns {Promise<Object|undefined>} The ledger entries, keyed by URL, or
 *   undefined if the ledger couldn't be read.
 */
async function readLedgerEntries() {
  try {
    return await getLedgerEntries();
  }
  catch (e) {
    sentry.reportError(e);
  }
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
 * Picks the category of the browser's message about an IndexedDB data loss.
 *
 * @param {?string} message - The `dataLossMessage` reported by the browser
 * @returns {string} One of the `DATA_LOSS_CATEGORIES`, or `other`
 */
function categorizeDataLoss(message) {
  for (const [pattern, category] of DATA_LOSS_CATEGORIES) {
    if ((message || "").includes(pattern)) {
      return category;
    }
  }
  return "other";
}

/**
 * Builds the value that says whether the browser reset the IndexedDB database
 * because it found it corrupt, as `none` or `<dataLoss>:<count>:<category>`,
 * where the category is that of the latest data loss.
 *
 * @returns {Promise<string|undefined>} undefined if it couldn't be read.
 */
async function buildDataLossValue() {
  try {
    const dataLoss = await getDataLoss();
    if (!dataLoss) {
      return "none";
    }
    const category = categorizeDataLoss(dataLoss.dataLossMessage);
    return `${dataLoss.dataLoss}:${dataLoss.count}:${category}`;
  }
  catch (e) {
    sentry.reportError(e);
  }
}

/**
 * Builds the value that says whether the last run of `addDefaults()`
 * finished, as `none`, `skipped`, `running`, `completed:<seconds>:<errors>`
 * or `interrupted:<restart>`, with the seconds rounded.
 *
 * @returns {Promise<string|undefined>} undefined if it couldn't be read.
 */
async function buildAddDefaultsValue() {
  try {
    const state = await getAddDefaultsState();
    if (!state) {
      return "none";
    }
    const [status, seconds, errors] = state.split(":");
    if (status == "completed") {
      return `${status}:${roundSig1(Number(seconds))}:${errors}`;
    }
    return state;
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
  const ledgerEntries = await readLedgerEntries();
  if (ledgerEntries) {
    clientAttributes.push({
      key: "filter_lists_ledger",
      values: await buildFilterListsLedger(ledgerEntries)
    });
    clientAttributes.push({
      key: "combined_lists",
      value: buildCombinedListsValue(ledgerEntries)
    });
  }
  clientAttributes.push({
    key: "language_only_filter_lists",
    value: Prefs.language_only_filter_lists || "undefined"
  });
  const dataLoss = await buildDataLossValue();
  if (dataLoss) {
    clientAttributes.push({key: "idb_data_loss", value: dataLoss});
  }
  const addDefaults = await buildAddDefaultsValue();
  if (addDefaults) {
    clientAttributes.push({key: "debug_add_defaults", value: addDefaults});
  }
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
  const activeDeviceCount = await recordAndCountActiveDevices();
  if (activeDeviceCount) {
    clientAttributes.push({key: "active_device_count", value: activeDeviceCount});
  }

  return clientAttributes;
}
