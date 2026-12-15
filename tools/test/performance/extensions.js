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

const repositoryPath = path.resolve(import.meta.dirname, "..", "..", "..");
const READY_TIMEOUT_MS = 120000;
const QUIET_CHECKS = 5;
const CHECK_INTERVAL_MS = 1000;

/**
 * Hostnames the extensions contact by themselves, which must not be reached,
 * so that test runs are not counted as users: where builds with telemetry
 * and CDP endpoints send their data, in production and on stage, and the
 * websites of the host extensions. A name can start with a wildcard.
 */
export const blockedHosts = [
  "*.telemetry.eyeo.com",
  "*.telemetry.getadblock.com",
  "*.telemetry.adblockplus.org",
  "*.data.eyeo.it",
  "*.internal.eyeo.it",
  "ping.getadblock.com",
  "ping-retry.getadblock.com",
  "log.getadblock.com",
  "getadblock.com",
  "welcome.adblockplus.org",
];

const sdkBaselinePath = path.join(repositoryPath, "core", "sdk", "test", "performance");

function hostExtension(name, shortName) {
  return {
    shortName,
    path: path.join(repositoryPath, "host", name, "dist", "devenv", "chrome-mv3"),
    baselinePath: path.join(repositoryPath, "host", name, "test", "performance"),
  };
}

/**
 * The extensions the performance tests can run against. All of them are MV3
 * builds and expose the SDK in their service worker. Each entry has:
 * - shortName: the `short_name` of its manifest, as the browser shows it in
 *   English
 * - path: the folder of the unpacked extension
 * - baselinePath: the folder of its baseline files
 * - warning: printed when the tests run against it, if set
 */
export const extensions = {
  performance: {
    shortName: "EWE Test",
    path: path.join(repositoryPath, "core", "sdk", "dist", "performance-mv3"),
    baselinePath: sdkBaselinePath,
  },
  // Checked against the baseline of the performance extension
  "slow-performance": {
    shortName: "EWE Test",
    path: path.join(repositoryPath, "core", "sdk", "dist", "slow-performance-mv3"),
    baselinePath: sdkBaselinePath,
    warning: "The slow performance extension is being used",
  },
  adblock: hostExtension("adblock", "AdBlock"),
  adblockplus: hostExtension("adblockplus", "Adblock Plus"),
};

// The SDK is exposed as `EWE` by its test extension and as `ewe` by the host
// extensions. They only add their filter lists once it has started.
function getExtensionState(worker) {
  return worker.evaluate(`(async() => {
    let ewe = globalThis.EWE || globalThis.ewe;
    let [subscriptions, tabs, rulesets, dynamicRules, sessionRules, storageBytes] =
      await Promise.all([
        ewe ? ewe.subscriptions.getSubscriptions() : null,
        chrome.tabs.query({}),
        chrome.declarativeNetRequest.getEnabledRulesets(),
        chrome.declarativeNetRequest.getDynamicRules(),
        chrome.declarativeNetRequest.getSessionRules(),
        chrome.storage.local.getBytesInUse(null)
      ]);
    return {
      subscriptions: subscriptions && subscriptions.map(
        ({url, enabled, downloading, downloadStatus}) =>
          ({url, enabled, downloading, downloadStatus})
      ),
      rulesets: rulesets.length,
      dynamicRules: dynamicRules.length,
      sessionRules: sessionRules.length,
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

// Nothing that takes a while without changing the state is under way. A list
// adds its rules after its download, which the quiet checks wait for.
function isReady({ subscriptions, loadingTabs }) {
  return (
    subscriptions !== null &&
    subscriptions.length > 0 &&
    !subscriptions.some(isPending) &&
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
 * lists have been downloaded, and its filter lists, rules, storage and tabs
 * have stopped changing. The tabs the extension opened, like a welcome page,
 * are closed, and the wait starts again so that what closing them triggers is
 * not measured.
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
