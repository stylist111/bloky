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

/* eslint-disable no-console */

import { runLighthouse } from "../extension-benchmark/lighthouse.js";
import { checkResults, getBaselineFilePath, saveBaseline } from "./baseline.js";

export const baselineRunsPerUrl = 20;

const metrics = [
  { metric: "interactive", type: "factor" }, // Time it takes for the page to become fully interactive
  { metric: "speed-index", type: "factor" }, // Measures how quickly content is visually displayed during page load
  { metric: "bootup-time", type: "factor" }, // Time to load and execute the minimal JavaScript necessary to start the web app
  { metric: "total-blocking-time", type: "scaling" }, // Total time a page is blocked from responding to user input
  { metric: "max-potential-fid", type: "scaling" }, // Measures how quickly the browser can respond to the first user interaction
  { metric: "mainthread-work-breakdown", type: "scaling" }, // Time the main thread spends executing JavaScript, rendering, and painting tasks during page load
];
const websiteUrls = [
  { url: "https://www.example.com", factor: 2 },
  {
    url: "https://www.bing.com/search?q=hotels&rdr=1&rdrig=9CD9B92BAD5040239D3AE448A7A9AABD",
    factor: 3.5,
  },
  { url: "https://en.m.wikipedia.org/wiki/Cat", factor: 3 },
  { url: "https://harrypotter.fandom.com/wiki/Main_Page", factor: 2.5 },
  { url: "https://m.youtube.com/watch?v=dQw4w9WgXcQ", factor: 2 },
  { url: "https://www.microsoft.com/de-de/", factor: 3 },
];

function parseLighthouseMetrics(audits) {
  const lighthouseResult = {};
  for (const { metric } of metrics) {
    const value = audits[metric].numericValue;
    lighthouseResult[metric] = Number.isFinite(value) ? Math.trunc(value) : null;
  }

  return lighthouseResult;
}

/**
 * Loads the websites with Lighthouse and either saves their metrics as the
 * baseline or checks them against it.
 * @param {object} options
 * @param {boolean} options.isBaselineRun
 * @param {string} options.extensionName Selects the baseline file.
 * @param {function} options.startSession Starts a browser with the extension
 *   ready.
 */
export async function lighthouseTests({ isBaselineRun, extensionName, startSession }) {
  const runsPerUrl = isBaselineRun ? baselineRunsPerUrl : 1;
  const title = isBaselineRun ? "Save baseline" : "Tests";
  const baselineFilePath = getBaselineFilePath(extensionName);

  console.log(`\n--Lighthouse performance: ${title}--`);

  const runResults = [];
  for (let i = 0; i < runsPerUrl; i++) {
    if (runsPerUrl > 1) {
      console.log(`Run ${i + 1} out of ${runsPerUrl} ...`);
    }

    await startSession();
    const runResult = [];
    for (const { url, factor } of websiteUrls) {
      const pageResult = parseLighthouseMetrics(await runLighthouse(url));
      runResult.push({ url, factor, pageResult });
    }
    runResults.push(runResult);
  }

  if (isBaselineRun) {
    await saveBaseline(runResults, baselineFilePath, metrics);
    return;
  }

  const errors = await checkResults(runResults[0], baselineFilePath, metrics);
  if (errors.length > 0) {
    throw new Error(JSON.stringify(errors, null, 2));
  }
  console.log("Lighthouse tests OK.");
}
