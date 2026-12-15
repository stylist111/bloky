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
import fs from "fs";

import { calculateMetricBaseline } from "../extension-benchmark/lighthouse.js";
import { extensions } from "./extensions.js";

const isDockerRun = process.env.IS_DOCKER_RUN === "true";

export function getBaselineFilePath(extensionName) {
  const environment = isDockerRun ? "docker" : "local";
  return path.join(extensions[extensionName].baselinePath, `baseline_${environment}.json`);
}

function getScalingValue(baselineValue) {
  const factor = 1.8;
  const scaling = 4000;
  const transition = 50;
  const dynFactor = factor + scaling / (baselineValue + transition);
  const normalizedBaseline = baselineValue === 0 ? 1 : baselineValue;

  return Math.round(normalizedBaseline * dynFactor);
}

function getFactorValue(baselineMetric, type, factor, url) {
  const { metric, median, max } = baselineMetric;

  let maxExpectedValue;
  if (type === "factor") {
    // The room is taken from the size of the median, which can be negative
    maxExpectedValue = median + Math.abs(median) * (factor - 1);
  } else if (type === "scaling") {
    maxExpectedValue = getScalingValue(median);
  } else {
    throw new Error(`Unexpected metric type: ${JSON.stringify({ metric, type })}`);
  }

  if (maxExpectedValue < max) {
    maxExpectedValue = max;
    console.warn(`Using max on ${metric} ${url}`);
  }

  return maxExpectedValue;
}

// Compares by code unit, so the order does not depend on the locale
function compareBy(key) {
  return (a, b) => {
    if (a[key] < b[key]) {
      return -1;
    }
    return a[key] > b[key] ? 1 : 0;
  };
}

async function readBaseline(baselineFilePath) {
  try {
    return JSON.parse(await fs.promises.readFile(baselineFilePath));
  } catch (err) {
    if (err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

/**
 * Saves the median and the range of each metric of each URL as the baseline.
 * @param {Array<Array<object>>} runResults For each run, the `pageResult` of
 *   each `url`.
 * @param {string} baselineFilePath
 * @param {Array<object>} metricTypes The metrics to save.
 */
export async function saveBaseline(runResults, baselineFilePath, metricTypes) {
  const baseline = [];

  for (const { url } of runResults[0]) {
    // The results are gathered per run, so they are grouped by URL here. This
    // assumes that every run has the URLs of the first one.
    const pageResults = runResults.map((runResult) => {
      const { pageResult } = runResult.find((urlResult) => urlResult.url === url);
      return pageResult;
    });
    const baselineMetrics = metricTypes.map(({ metric }) =>
      calculateMetricBaseline(metric, pageResults),
    );
    baseline.push({ url, baselineMetrics });
  }

  // Pages which were not part of this run keep their baseline
  for (const urlBaseline of (await readBaseline(baselineFilePath)) || []) {
    if (!baseline.some(({ url }) => url === urlBaseline.url)) {
      baseline.push(urlBaseline);
    }
  }

  // A fixed order keeps the diff of a new baseline to the changes in it
  baseline.sort(compareBy("url"));
  for (const { baselineMetrics } of baseline) {
    baselineMetrics.sort(compareBy("metric"));
  }

  await fs.promises.writeFile(baselineFilePath, JSON.stringify(baseline, null, 2) + "\n");
  console.log(`Results have been written to ${baselineFilePath}`);
}

/**
 * Checks the results of a run against the baseline and prints every value
 * next to its baseline.
 * @param {Array<object>} runResult The `pageResult` and the `factor` of each
 *   `url`.
 * @param {string} baselineFilePath
 * @param {Array<object>} metricTypes The metrics to check, each with its
 *   `type`. A factor metric can have its own `factor`, used instead of the
 *   one of the URL.
 * @returns {Promise<Array<object>>} Each `url` with a metric that has no value
 *   or is higher than its type allows, and those metrics as `errorsPerUrl`.
 */
export async function checkResults(runResult, baselineFilePath, metricTypes) {
  const baselines = await readBaseline(baselineFilePath);
  if (!baselines) {
    throw new Error(
      `${baselineFilePath} does not exist. Use the saveBaseline option to create it.`,
    );
  }
  const errors = [];

  for (const { url, factor, pageResult } of runResult) {
    const urlBaseline = baselines.find((baseline) => baseline.url === url);
    if (!urlBaseline) {
      throw new Error(`Baseline for url ${url} does not exist`);
    }

    const errorsPerUrl = [];
    const table = {};
    for (const metricType of metricTypes) {
      const { metric } = metricType;
      const baselineMetric = urlBaseline.baselineMetrics.find((result) => result.metric === metric);
      const actualValue = pageResult[metric];
      if (!baselineMetric) {
        throw new Error(`Baseline for ${metric} on ${url} does not exist`);
      }

      const maxExpectedValue = getFactorValue(
        baselineMetric,
        metricType.type,
        metricType.factor || factor,
        url,
      );
      const { median } = baselineMetric;
      // Lighthouse has no values for a page that failed to load
      const hasValue = Number.isFinite(actualValue);
      let result = "ok";
      if (!hasValue) {
        result = "no value";
      } else if (actualValue > maxExpectedValue) {
        result = "FAILED";
      }
      table[metric] = {
        value: actualValue,
        baseline: median,
        change: hasValue && median > 0 ? `${Math.round((actualValue / median - 1) * 100)}%` : "",
        limit: Math.round(maxExpectedValue),
        result,
      };

      if (result !== "ok") {
        errorsPerUrl.push({ metric, actualValue, maxExpectedValue });
      }
    }

    console.log(`\n${url}`);
    console.table(table);

    if (errorsPerUrl.length > 0) {
      errors.push({ url, errorsPerUrl });
    }
  }

  return errors;
}
