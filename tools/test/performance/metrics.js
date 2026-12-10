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

import { getCurrentDriver } from "../sdk-runner/driver.js";
import { TEST_PAGES_PORT } from "../test-server/sdk-server/test-server-urls.js";

import { FIXTURE_ALLOWLISTED_HOST, FIXTURE_HITS_PER_SITE, FIXTURE_SITES } from "./fixture.js";
import { checkResults, getBaselineFilePath, saveBaseline } from "./baseline.js";

const baselineRunsPerUrl = 10;
const PAGE_TIMEOUT_MS = 60000;
// Lets the service worker finish what a page caused
const SETTLE_MS = 1000;

// Each metric may be higher than its baseline by its factor
const metrics = [
  { metric: "sw-cpu", type: "factor", factor: 1.6 }, // Time the extension's service worker spends not idle during page load
  { metric: "sw-heap-growth", type: "factor", factor: 1.5 }, // Bytes of JavaScript heap, after garbage collection, the page adds to the service worker
  { metric: "sw-storage-growth", type: "factor", factor: 1.1 }, // Bytes the page adds to storage.local
  { metric: "sw-storage-writes", type: "factor", factor: 1.25 }, // Changes of storage.local during page load
  { metric: "sw-session-writes", type: "factor", factor: 1.25 }, // Changes of storage.session during page load
  { metric: "sw-messages", type: "factor", factor: 1.25 }, // Messages the service worker receives during page load
  { metric: "sw-calls", type: "factor", factor: 1.01 }, // Function calls in the service worker during page load, counted in another browser
];

// What filter-matches.html requests by itself
const UNMATCHED_PER_SITE = 10;

// filter-matches.html, which requests the URLs that fixture filters match and some
// that no filter matches, for each of `sites` fixture sites, `repeats`
// times. Its own hostname decides whether the matched ones are blocked.
function requestsPage(hostname, { repeats = 1, sites = 1 } = {}) {
  const matched = FIXTURE_HITS_PER_SITE * sites * repeats;
  const unmatched = UNMATCHED_PER_SITE * sites * repeats;
  const allowlisted = hostname === FIXTURE_ALLOWLISTED_HOST;
  return {
    hostname,
    url:
      `http://${hostname}:${TEST_PAGES_PORT}/filter-matches.html` +
      `?hits=${FIXTURE_HITS_PER_SITE}&repeat=${repeats}` +
      (sites > 1 ? `&sites=${sites}` : ""),
    expected: allowlisted
      ? { blocked: 0, reached: matched + unmatched }
      : { blocked: matched, reached: unmatched },
  };
}

const pages = [
  requestsPage("site-1.test"),
  requestsPage("site-2.test", { repeats: 10 }),
  requestsPage("site-3.test", { sites: FIXTURE_SITES }),
  // The browser fails requests when a page has too many of them under way,
  // so the page whose requests reach the server makes fewer of them.
  requestsPage(FIXTURE_ALLOWLISTED_HOST, { sites: 5 }),
];

// Loaded before the pages, so that what the service worker does only once
// is not measured as part of the first of them
const warmUpPage = requestsPage("site-50.test");

export const metricsHostnames = [warmUpPage, ...pages].map(({ hostname }) => hostname);

async function loadPage(page) {
  const driver = getCurrentDriver();
  await driver.get(page.url);
  // Set by filter-matches.html when all its requests are settled
  const result = await driver.wait(
    () => driver.executeScript("return window.filterMatchesResult"),
    PAGE_TIMEOUT_MS,
    `${page.url} was not done after ${PAGE_TIMEOUT_MS} ms`,
  );
  for (const [key, value] of Object.entries(page.expected)) {
    if (result[key] !== value) {
      throw new Error(
        `Unexpected result on ${page.url}: ${JSON.stringify({ result, expected: page.expected })}`,
      );
    }
  }
  await driver.sleep(SETTLE_MS);
}

async function measureWorkerFootprint(worker) {
  await worker.collectGarbage();
  return { heap: await worker.heapUsed(), storage: await worker.storageBytes() };
}

// Loads a page once and returns what the load cost the service worker, and
// what the service worker holds more than before it.
async function measurePage(page, worker) {
  const countsBefore = await worker.eventCounts();
  const footprintBefore = await measureWorkerFootprint(worker);

  await worker.startCpuProfile();
  await loadPage(page);
  const cpu = await worker.stopCpuProfile();

  const footprintAfter = await measureWorkerFootprint(worker);
  const countsAfter = await worker.eventCounts();
  return {
    "sw-cpu": Math.round(cpu),
    "sw-heap-growth": footprintAfter.heap - footprintBefore.heap,
    "sw-storage-growth": footprintAfter.storage - footprintBefore.storage,
    "sw-storage-writes": countsAfter.storageWrites - countsBefore.storageWrites,
    "sw-session-writes": countsAfter.sessionWrites - countsBefore.sessionWrites,
    "sw-messages": countsAfter.messages - countsBefore.messages,
  };
}

// Loads a page once and returns how many times functions of the service
// worker were called.
async function countCalls(page, worker) {
  await worker.startCallCount();
  await loadPage(page);
  return await worker.stopCallCount();
}

// The pages are local, so unlike with Lighthouse a metric that is not a
// valid number is an error
function assertAllMeasured(runResult) {
  for (const { url, pageResult } of runResult) {
    for (const { metric } of metrics) {
      if (!Number.isFinite(pageResult[metric])) {
        throw new Error(`Invalid value for ${metric} on ${url}: ${pageResult[metric]}`);
      }
    }
  }
}

/**
 * Loads the fixture pages without Lighthouse, measures what they cost the
 * extension's service worker, and either saves the metrics as
 * the baseline of the extension or checks them against it.
 * @param {object} options
 * @param {boolean} options.isBaselineRun
 * @param {string} options.extensionName Selects the baseline file.
 * @param {function} options.startSession Starts a browser with the extension
 *   ready. Resolves with the attached service worker.
 */
export async function metricsTests({ isBaselineRun, extensionName, startSession }) {
  const runsPerUrl = isBaselineRun ? baselineRunsPerUrl : 1;
  const title = isBaselineRun ? "Save baseline" : "Tests";
  const baselineFilePath = getBaselineFilePath(extensionName);

  console.log(`\n--Extension metrics on local pages: ${title}--`);

  const runResults = [];
  for (let i = 0; i < runsPerUrl; i++) {
    if (runsPerUrl > 1) {
      console.log(`Run ${i + 1} out of ${runsPerUrl} ...`);
    }

    const worker = await startSession();
    const runResult = [];
    try {
      await worker.startEventCounts();
      // The first CPU profile of a service worker adds to its heap
      await worker.startCpuProfile();
      await loadPage(warmUpPage);
      await worker.stopCpuProfile();
      console.log(
        "Service worker footprint before the pages:",
        await measureWorkerFootprint(worker),
      );
      for (const page of pages) {
        console.log(`Loading ${page.url}`);
        const pageResult = await measurePage(page, worker);
        runResult.push({ url: page.url, pageResult });
      }
    } finally {
      await worker.detach();
    }

    // Counting calls keeps the service worker from running optimized code,
    // and a page costs it less when it is loaded again, so the calls are
    // counted in a browser of their own
    const countingWorker = await startSession();
    try {
      await loadPage(warmUpPage);
      for (const [index, page] of pages.entries()) {
        console.log(`Counting calls on ${page.url}`);
        runResult[index].pageResult["sw-calls"] = await countCalls(page, countingWorker);
      }
    } finally {
      await countingWorker.detach();
    }
    assertAllMeasured(runResult);
    runResults.push(runResult);
  }

  if (isBaselineRun) {
    await saveBaseline(runResults, baselineFilePath, metrics);
  } else {
    const errors = await checkResults(runResults[0], baselineFilePath, metrics);
    if (errors.length > 0) {
      throw new Error(JSON.stringify(errors, null, 2));
    }
    console.log("Metrics tests OK.");
  }
}
