/*
 * This file is part of Web Extensions Core Utilities (Web Extensions CU),
 * Copyright (C) 2026-present eyeo GmbH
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

// Reads a host's daily Chrome Web Store metrics and its rating summary, and
// writes them as newline-delimited JSON, one row per number and one file per
// day, to a Cloud Storage bucket or to a local directory:
//
//   metrics/<host>/<YYYY-MM-DD>.ndjson
//   rating-summary/<host>/<YYYY-MM-DD>.ndjson
//
// Reading a day again replaces its file, so the files never hold a day twice.
//
// Usage: node tools/release/stores/chrome/metrics.js <host> --days <number> --bucket <name>
//        node tools/release/stores/chrome/metrics.js <host> --first-date <YYYY-MM-DD> --last-date <YYYY-MM-DD> --bucket <name>
//
// `--days 7` reads the 7 days up to yesterday (UTC). `--output-dir <directory>`
// instead of `--bucket` writes the files to a local directory.
//
// Environment:
// - GCP_ID_TOKEN: GitLab ID token, from `id_tokens:` in .gitlab-ci.yml
// - GCP_PROJECT_NUMBER: Google Cloud project with the identity pool and the
//   configuration secrets
// - GCP_WORKLOAD_IDENTITY_POOL_ID, GCP_WORKLOAD_IDENTITY_PROVIDER_ID: the
//   Workload Identity Federation provider that trusts this repository
// - CHROME_WEB_STORE_METRICS_WRITER: email of the service account that may
//   write to the bucket. Only needed with `--bucket`.

import fs from "fs/promises";
import path from "path";
import url from "url";
import { parseArgs } from "util";

import { createChromeWebStoreClient } from "./client.js";
import {
  getChromeWebStoreSecret,
  loadChromeWebStoreProduct,
} from "./config.js";
import {
  CHROME_WEB_STORE_READONLY_SCOPE,
  exchangeIdToken,
  generateServiceAccountToken,
  workloadIdentityAudience,
} from "../lib/google-auth.js";
import {
  STORAGE_READ_WRITE_SCOPE,
  uploadObject,
} from "../lib/google-storage.js";
import { pickHttpOptions } from "../lib/http.js";
import { requireOptions } from "../lib/options.js";

// The store only accepts some metrics with some dimensions, and rejects the
// whole query otherwise. Checked against the API on 2026-11-25: the metrics
// about installed extensions go with the dimensions about the installation,
// and the metrics about the store listing go with the UTM dimensions.

const INSTALLATION_METRICS = Object.freeze([
  "installs",
  "uninstalls",
  "users",
  "users-7d",
]);

const LISTING_METRICS = Object.freeze(["impressions", "page-views"]);

const INSTALLATION_DIMENSIONS = Object.freeze([
  "country",
  "os",
  "app-version",
  "install-source",
  "install-type",
  "enabled",
]);

const LISTING_DIMENSIONS = Object.freeze([
  "utm-source",
  "utm-medium",
  "utm-campaign",
]);

/**
 * Metrics read for every day.
 *
 * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/queryMetrics
 */
export const METRICS = Object.freeze([
  ...INSTALLATION_METRICS,
  ...LISTING_METRICS,
]);

/**
 * Dimensions the metrics are split by, one query each. `null` reads the
 * totals.
 */
export const DIMENSIONS = Object.freeze([
  null,
  ...INSTALLATION_DIMENSIONS,
  ...LISTING_DIMENSIONS,
]);

/**
 * Returns the metrics the store accepts together with a dimension.
 *
 * @param {string|null} dimension One of `DIMENSIONS`. `null` for the totals.
 * @returns {readonly string[]} The metrics to query with that dimension.
 * @throws {TypeError} If the dimension isn't one of `DIMENSIONS`.
 */
export function metricsForDimension(dimension) {
  if (dimension === null) {
    return METRICS;
  }
  if (INSTALLATION_DIMENSIONS.includes(dimension)) {
    return INSTALLATION_METRICS;
  }
  if (LISTING_DIMENSIONS.includes(dimension)) {
    return LISTING_METRICS;
  }
  throw new TypeError(`metricsForDimension: unknown dimension ${dimension}`);
}

/**
 * @typedef {object} MetricsRow
 * @property {string} date Day of the record, as `YYYY-MM-DD`.
 * @property {string} item_id Extension ID.
 * @property {string} extension Host ID, e.g. `adblockplus`.
 * @property {string|null} dimension Dimension of the split, `null` for
 *   totals.
 * @property {string|null} dimension_value Value of the dimension, `null` for
 *   totals.
 * @property {string} metric Metric name, e.g. `installs`.
 * @property {number|null} value The count.
 * @property {number|null} unique_user_count Unique users behind the count,
 *   if the store reports them for this metric.
 */

/**
 * @typedef {object} RatingSummaryRow
 * @property {string} date Day the summary was read, as `YYYY-MM-DD` in UTC.
 * @property {string} item_id Extension ID.
 * @property {string} extension Host ID, e.g. `adblockplus`.
 * @property {number|null} rating Rating shown on the store page.
 * @property {number|null} rating_count Number of ratings.
 * @property {number|null} non_empty_review_count Number of ratings with a
 *   review text.
 * @property {number|null} one_star_rating_count
 * @property {number|null} two_star_rating_count
 * @property {number|null} three_star_rating_count
 * @property {number|null} four_star_rating_count
 * @property {number|null} five_star_rating_count
 */

/**
 * @typedef {object} MetricsResult
 * @property {MetricsRow[]} metricsRows One row per day, dimension value and
 *   metric.
 * @property {RatingSummaryRow} ratingSummaryRow The rating summary.
 * @property {string[]} metricsPaths Files the metrics rows were written to,
 *   one per day the store returned rows for. `gs://` URLs when they went to
 *   a bucket.
 * @property {string} ratingSummaryPath File the rating summary was written
 *   to.
 */

/**
 * Reads a host's Chrome Web Store metrics for a range of days, and its
 * current rating summary, and writes both as newline-delimited JSON, one
 * file per day. A day the store returns no rows for gets no file, so an
 * earlier file for that day stays as it is.
 *
 * The files go to `bucket` if it is set, otherwise to `outputDir`.
 *
 * The store is read with a token of the host's release service account that
 * only has the read-only scope, so it can't upload or publish. The bucket is
 * written with a token of a separate service account, so the release account
 * needs no access to the bucket.
 *
 * @param {object & import("../lib/http.js").HttpOptions} options
 * @param {string} options.host Host ID, e.g. `adblockplus`.
 * @param {string} options.firstDate First day, inclusive, as `YYYY-MM-DD`.
 * @param {string} options.lastDate Last day, inclusive, as `YYYY-MM-DD`.
 * @param {string} [options.bucket] Cloud Storage bucket the output files
 *   go to.
 * @param {string} [options.writerServiceAccountEmail] Service account that
 *   may write to the bucket. Required with `bucket`.
 * @param {string} [options.outputDir] Directory the output files go under.
 *   Required without `bucket`.
 * @param {string} options.idToken GitLab ID token, e.g. `$GCP_ID_TOKEN`.
 * @param {string} options.audience Workload Identity Federation provider
 *   audience, see `workloadIdentityAudience()`.
 * @param {string|number} options.project Google Cloud project ID or number
 *   that holds the configuration secrets.
 * @param {Record<string, string>} [options.secrets] Host to secret mapping.
 *   Defaults to `CHROME_WEB_STORE_SECRETS`.
 * @param {(path: string, content: string) => Promise<void>} [options.writeFile]
 *   Writes an output file to `outputDir`. Defaults to creating its
 *   directory and writing it with `fs.writeFile`.
 * @param {() => Date} [options.now] Current time, for the rating summary's
 *   date.
 * @param {(message: string) => void} [options.log] Progress output.
 *   Defaults to printing to stdout.
 * @returns {Promise<MetricsResult>} The rows and where they were written.
 * @throws {Error} If the host isn't configured or the configuration secret
 *   is invalid.
 * @throws {TypeError} If an option or a configuration value is missing.
 * @throws {import("../lib/errors.js").HttpError} If Google or the store
 *   rejects a request.
 */
export async function fetchChromeWebStoreMetrics(options) {
  requireOptions(
    options,
    ["host", "firstDate", "lastDate", "idToken", "audience", "project"],
    "fetchChromeWebStoreMetrics",
  );
  requireOptions(
    options,
    options.bucket ? ["writerServiceAccountEmail"] : ["outputDir"],
    "fetchChromeWebStoreMetrics",
  );
  const {
    host,
    firstDate,
    lastDate,
    bucket,
    writerServiceAccountEmail,
    outputDir,
    idToken,
    audience,
    project,
    secrets,
    writeFile = writeOutputFile,
    now = () => new Date(),
    log = console.log, // allow-console
  } = options;
  const httpOptions = pickHttpOptions(options);

  const secret = getChromeWebStoreSecret(host, secrets);
  const federatedToken = await exchangeIdToken({
    ...httpOptions,
    idToken,
    audience,
  });
  const product = await loadChromeWebStoreProduct({
    ...httpOptions,
    secret,
    accessToken: federatedToken,
    project,
  });
  const accessToken = await generateServiceAccountToken({
    ...httpOptions,
    federatedToken,
    serviceAccountEmail: product.serviceAccountEmail,
    scopes: [CHROME_WEB_STORE_READONLY_SCOPE],
  });
  // Before reading the store, so a job that can't write fails early
  const writerToken = bucket
    ? await generateServiceAccountToken({
        ...httpOptions,
        federatedToken,
        serviceAccountEmail: writerServiceAccountEmail,
        scopes: [STORAGE_READ_WRITE_SCOPE],
      })
    : null;
  const save = async (name, content) => {
    if (bucket) {
      return uploadObject({
        ...httpOptions,
        accessToken: writerToken,
        bucket,
        name,
        content,
        contentType: "application/x-ndjson",
      });
    }
    const file = path.join(outputDir, ...name.split("/"));
    await writeFile(file, content);
    return file;
  };
  const client = createChromeWebStoreClient({
    ...httpOptions,
    accessToken,
    publisherId: product.publisherId,
    itemId: product.itemId,
    log,
  });

  const metricsRows = [];
  for (const dimension of DIMENSIONS) {
    const storeRows = await client.queryMetrics({
      metrics: metricsForDimension(dimension),
      dimension: dimension ?? undefined,
      firstDate,
      lastDate,
    });
    for (const storeRow of storeRows) {
      metricsRows.push(
        ...toMetricsRows(storeRow, { host, itemId: product.itemId, dimension }),
      );
    }
    log(
      `Read ${storeRows.length} rows for ${product.name}, ` +
        `${dimension ?? "totals"}, ${firstDate} to ${lastDate}`,
    );
  }

  const ratingSummaryRow = toRatingSummaryRow(await client.getRatingSummary(), {
    host,
    itemId: product.itemId,
    date: now().toISOString().slice(0, 10),
  });

  const rowsByDate = Map.groupBy(metricsRows, (row) => row.date);
  const metricsPaths = [];
  for (const date of [...rowsByDate.keys()].sort()) {
    const metricsPath = await save(
      `metrics/${host}/${date}.ndjson`,
      toNdjson(rowsByDate.get(date)),
    );
    metricsPaths.push(metricsPath);
    log(`Wrote ${rowsByDate.get(date).length} rows to ${metricsPath}`);
  }

  const ratingSummaryPath = await save(
    `rating-summary/${host}/${ratingSummaryRow.date}.ndjson`,
    toNdjson([ratingSummaryRow]),
  );
  log(`Wrote the rating summary to ${ratingSummaryPath}`);

  return { metricsRows, ratingSummaryRow, metricsPaths, ratingSummaryPath };
}

/**
 * Returns the range of the given number of days that ends yesterday, in UTC.
 * Today is left out because the store's numbers for it aren't complete yet.
 *
 * @param {number} days Number of days, at least 1.
 * @param {Date} [now] Current time.
 * @returns {{firstDate: string, lastDate: string}} Both days as `YYYY-MM-DD`.
 * @throws {TypeError} If `days` isn't a whole number of at least 1.
 */
export function lastDays(days, now = new Date()) {
  if (!Number.isInteger(days) || days < 1) {
    throw new TypeError(`lastDays: ${days} is not a number of days`);
  }

  const dayMs = 24 * 60 * 60 * 1000;
  const toDate = (time) => new Date(time).toISOString().slice(0, 10);
  return {
    firstDate: toDate(now.getTime() - days * dayMs),
    lastDate: toDate(now.getTime() - dayMs),
  };
}

async function writeOutputFile(file, content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

function toMetricsRows(storeRow, { host, itemId, dimension }) {
  const { year, month, day } = storeRow.date;
  const date = [
    String(year).padStart(4, "0"),
    String(month).padStart(2, "0"),
    String(day).padStart(2, "0"),
  ].join("-");

  return (storeRow.metricValues ?? []).map((metricValue) => ({
    date,
    item_id: itemId,
    extension: host,
    dimension,
    dimension_value: dimension ? (storeRow.dimensionValues?.[0] ?? null) : null,
    metric: metricValue.metric,
    value: toCount(metricValue.value),
    unique_user_count: toCount(metricValue.uniqueUserCount),
  }));
}

function toRatingSummaryRow(summary, { host, itemId, date }) {
  return {
    date,
    item_id: itemId,
    extension: host,
    rating: summary?.rating ?? null,
    rating_count: toCount(summary?.ratingCount),
    non_empty_review_count: toCount(summary?.nonEmptyReviewCount),
    one_star_rating_count: toCount(summary?.oneStarRatingCount),
    two_star_rating_count: toCount(summary?.twoStarRatingCount),
    three_star_rating_count: toCount(summary?.threeStarRatingCount),
    four_star_rating_count: toCount(summary?.fourStarRatingCount),
    five_star_rating_count: toCount(summary?.fiveStarRatingCount),
  };
}

// The store sends counts as int64 strings. A count it leaves out stays null.
function toCount(value) {
  return value === undefined || value === null ? null : Number(value);
}

function toNdjson(rows) {
  return rows.map((row) => `${JSON.stringify(row)}\n`).join("");
}

async function run() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      days: { type: "string" },
      "first-date": { type: "string" },
      "last-date": { type: "string" },
      bucket: { type: "string" },
      "output-dir": { type: "string" },
    },
  });
  const [host] = positionals;
  const hasDates = values["first-date"] && values["last-date"];
  const hasTarget = values.bucket || values["output-dir"];

  if (!host || !(values.days || hasDates) || !hasTarget) {
    console.error(
      "Please provide a host, a number of days or a date range, and a bucket or an output directory",
    );
    console.error(
      "Usage: node tools/release/stores/chrome/metrics.js <host> --days <number> --bucket <name>",
    );
    process.exit(1);
  }

  requireOptions(
    process.env,
    [
      "GCP_ID_TOKEN",
      "GCP_PROJECT_NUMBER",
      "GCP_WORKLOAD_IDENTITY_POOL_ID",
      "GCP_WORKLOAD_IDENTITY_PROVIDER_ID",
      ...(values.bucket ? ["CHROME_WEB_STORE_METRICS_WRITER"] : []),
    ],
    "chrome/metrics.js environment",
  );

  const { firstDate, lastDate } = values.days
    ? lastDays(Number(values.days))
    : { firstDate: values["first-date"], lastDate: values["last-date"] };

  await fetchChromeWebStoreMetrics({
    host,
    firstDate,
    lastDate,
    bucket: values.bucket,
    writerServiceAccountEmail: process.env.CHROME_WEB_STORE_METRICS_WRITER,
    outputDir: values["output-dir"],
    idToken: process.env.GCP_ID_TOKEN,
    audience: workloadIdentityAudience({
      projectNumber: process.env.GCP_PROJECT_NUMBER,
      poolId: process.env.GCP_WORKLOAD_IDENTITY_POOL_ID,
      providerId: process.env.GCP_WORKLOAD_IDENTITY_PROVIDER_ID,
    }),
    project: process.env.GCP_PROJECT_NUMBER,
  });
}

if (process.argv[1] === url.fileURLToPath(import.meta.url)) {
  run().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
