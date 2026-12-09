/*
 * This file is part of Web Extensions Core Utilities (Web Extensions CU),
 * Copyright (C) 2024-present eyeo GmbH
 *
 * Web Extensions CU is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * Web Extensions CU is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Web Extensions CU.  If not, see <http://www.gnu.org/licenses/>.
 */

/* eslint-disable no-console */

import path from "path";

export const repositoryPath = path.resolve(import.meta.dirname, "..", "..", "..");
const READY_TIMEOUT_MS = 120000;
const QUIET_CHECKS = 5;
const CHECK_INTERVAL_MS = 1000;

// Where builds with telemetry and CDP endpoints send their data, in
// production and on stage
const TELEMETRY_HOSTS = [
  "*.telemetry.eyeo.com",
  "*.telemetry.getadblock.com",
  "*.telemetry.adblockplus.org",
  "*.data.eyeo.it",
  "*.internal.eyeo.it",
];

function hostExtension(name, shortName, blockedHosts) {
  return {
    shortName,
    getPath() {
      return path.join(repositoryPath, "host", name, "dist", "devenv", "chrome-mv3");
    },
    blockedHosts: [...TELEMETRY_HOSTS, ...blockedHosts],
  };
}

/**
 * The extensions the performance tests can run against. All of them are MV3
 * builds and expose the SDK in their service worker. Each entry has:
 * - shortName: the `short_name` of its manifest, as the browser shows it in
 *   English
 * - getPath({slow}): the folder of the unpacked extension
 * - blockedHosts: hostnames its code contacts by itself, which must not be
 *   reached, so that test runs are not counted as users. A name can start
 *   with a wildcard.
 */
export const extensions = {
  performance: {
    shortName: "EWE Test",
    getPath({ slow }) {
      const name = slow ? "slow-performance" : "performance";
      return path.join(repositoryPath, "core", "sdk", "dist", `${name}-mv3`);
    },
    blockedHosts: [],
  },
  adblock: hostExtension("adblock", "AdBlock", [
    "ping.getadblock.com",
    "ping-retry.getadblock.com",
    "log.getadblock.com",
    "getadblock.com",
  ]),
  adblockplus: hostExtension("adblockplus", "Adblock Plus", ["welcome.adblockplus.org"]),
};

// The SDK is exposed as `EWE` by its test extension and as `ewe` by the host
// extensions. They only add their filter lists once it has started.
function getExtensionState(worker) {
  return worker.evaluate(`(async() => {
    let ewe = globalThis.EWE || globalThis.ewe;
    let [subscriptions, tabs, rulesets, dynamicRules, storageBytes] = await Promise.all([
      ewe ? ewe.subscriptions.getSubscriptions() : null,
      chrome.tabs.query({}),
      chrome.declarativeNetRequest.getEnabledRulesets(),
      chrome.declarativeNetRequest.getDynamicRules(),
      chrome.storage.local.getBytesInUse(null)
    ]);
    return {
      subscriptions: subscriptions && subscriptions.map(
        ({url, enabled, downloading, downloadStatus}) =>
          ({url, enabled, downloading, downloadStatus})
      ),
      rulesets: rulesets.length,
      dynamicRules: dynamicRules.length,
      storageBytes,
      tabs: tabs.length,
      loadingTabs: tabs.filter(tab => tab.status == "loading").length
    };
  })()`);
}

// A failed download is not retried for a day, so it does not count as
// pending.
function isPending({ enabled, downloading, downloadStatus }) {
  return enabled && (downloading || !downloadStatus);
}

function isReady({ subscriptions, rulesets, loadingTabs }) {
  return (
    subscriptions !== null &&
    subscriptions.length > 0 &&
    !subscriptions.some(isPending) &&
    rulesets > 0 &&
    loadingTabs === 0
  );
}

// Resolves with the state once the extension is ready and nothing has
// changed for QUIET_CHECKS checks in a row.
async function waitUntilQuiet(driver, worker) {
  let state = null;
  let quietChecks = 0;
  await driver.wait(
    async () => {
      const nextState = await getExtensionState(worker);
      const unchanged = JSON.stringify(nextState) === JSON.stringify(state);
      quietChecks = isReady(nextState) && unchanged ? quietChecks + 1 : 0;
      state = nextState;
      return quietChecks >= QUIET_CHECKS;
    },
    READY_TIMEOUT_MS,
    () => `The extension is not ready: ${JSON.stringify(state)}`,
    CHECK_INTERVAL_MS,
  );
  return state;
}

// Closes every tab except the one the driver uses, and returns how many.
async function closeOtherTabs(driver) {
  const handle = await driver.getWindowHandle();
  const others = (await driver.getAllWindowHandles()).filter((other) => other !== handle);
  for (const other of others) {
    await driver.switchTo().window(other);
    await driver.close();
  }
  await driver.switchTo().window(handle);
  return others.length;
}

/**
 * Waits until an extension that was just loaded can be measured: its filter
 * lists have been downloaded, a ruleset is enabled, and its filter lists,
 * rules, storage and tabs have stopped changing. The tabs the extension
 * opened, like a welcome page, are closed, and the wait starts again so that
 * what closing them triggers is not measured.
 * @param {object} context
 * @param {object} context.driver
 * @param {object} context.worker The attached service worker.
 * @returns {Promise<object>} What the extension has in place.
 */
export async function prepareExtension({ driver, worker }) {
  let state = await waitUntilQuiet(driver, worker);
  while ((await closeOtherTabs(driver)) > 0) {
    state = await waitUntilQuiet(driver, worker);
  }

  const failed = state.subscriptions.filter(
    ({ enabled, downloadStatus }) => enabled && downloadStatus !== "synchronize_ok",
  );
  if (failed.length > 0) {
    console.warn("Some filter lists failed to download:", failed);
  }

  const { subscriptions, ...rest } = state;
  return { ...rest, subscriptions: subscriptions.length };
}
