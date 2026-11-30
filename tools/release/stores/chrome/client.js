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

// Wrapper for the Chrome Web Store API V2.
//
// See https://developer.chrome.com/docs/webstore/api/reference/rest

import { setTimeout as delay } from "timers/promises";

import { HttpError, StoreOperationError } from "../lib/errors.js";
import { pickHttpOptions, readJson, request } from "../lib/http.js";
import { requireOptions } from "../lib/options.js";
import { pollUntil } from "../lib/poll.js";

const API_ROOT = "https://chromewebstore.googleapis.com";

// Largest page the store returns
const METRICS_PAGE_SIZE = 1000;

// The store limits how many metrics pages a Google Cloud project reads, per
// minute and per day. On 2026-11-30 the limits were 100 and 200. The limit
// per minute is over after a minute at most, so waiting helps. The limit per
// day only resets at midnight Pacific Time.
const METRICS_QUOTA_WAIT_MS = 60_000;
const METRICS_QUOTA_WAITS = 5;

/**
 * States of a package upload.
 *
 * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/UploadState
 * @readonly
 * @enum {string}
 */
export const UploadState = Object.freeze({
  SUCCEEDED: "SUCCEEDED",
  IN_PROGRESS: "IN_PROGRESS",
  FAILED: "FAILED",
  NOT_FOUND: "NOT_FOUND",
});

/**
 * @typedef {object} UploadResponse
 * @property {string} name Resource name, `publishers/{id}/items/{id}`.
 * @property {string} itemId Extension ID.
 * @property {string} [crxVersion] Version from the uploaded manifest. Unset
 *   while the upload is still being processed.
 * @property {UploadState} uploadState State of the upload.
 */

/**
 * @typedef {object} PublishResponse
 * @property {string} name Resource name.
 * @property {string} itemId Extension ID.
 * @property {string} state State of the new submission, usually
 *   `PENDING_REVIEW`.
 * @property {{warnings: {reason: string, description: string}[]}}
 *   [warningInfo] Non-blocking validation warnings.
 */

/**
 * @typedef {object} ChromeWebStoreClient
 * @property {(pkg: Blob) => Promise<UploadResponse>} upload
 * @property {(pkg: Blob, pollOptions?: import("../lib/poll.js").PollOptions) => Promise<UploadResponse>} uploadAndWait
 * @property {() => Promise<PublishResponse>} publish
 * @property {(query: MetricsQuery) => Promise<MetricRow[]>} queryMetrics
 * @property {() => Promise<RatingSummary>} getRatingSummary
 */

/**
 * @typedef {object} MetricsQuery
 * @property {string[]} metrics Metrics to return, e.g. `["installs"]`.
 * @property {string} [dimension] Dimension to split by, e.g. `country`. The
 *   store accepts one per query. Leave out for totals.
 * @property {string} firstDate First day, inclusive, as `YYYY-MM-DD`.
 * @property {string} lastDate Last day, inclusive, as `YYYY-MM-DD`.
 */

/**
 * @typedef {object} MetricRow
 * @property {{year: number, month: number, day: number}} date Day of the
 *   record.
 * @property {string[]} [dimensionValues] Value of the dimension, if any.
 * @property {{metric: string, value?: string, uniqueUserCount?: string}[]}
 *   metricValues One entry per requested metric. Counts are int64 strings.
 */

/**
 * @typedef {object} RatingSummary
 * @property {string} name Resource name.
 * @property {number} rating Rating shown on the store page, from 1 to 5.
 * @property {string} ratingCount Number of ratings.
 * @property {string} nonEmptyReviewCount Number of ratings with a review
 *   text.
 * @property {string} oneStarRatingCount Number of one-star ratings.
 * @property {string} twoStarRatingCount Number of two-star ratings.
 * @property {string} threeStarRatingCount Number of three-star ratings.
 * @property {string} fourStarRatingCount Number of four-star ratings.
 * @property {string} fiveStarRatingCount Number of five-star ratings.
 */

/**
 * Creates a client for one Chrome Web Store item.
 *
 * Release flow: `uploadAndWait()` replaces the item's draft package, then
 * `publish()` submits the draft for review.
 *
 * @param {object & import("../lib/http.js").HttpOptions} options
 * @param {string} options.accessToken Access token from
 *   `generateServiceAccountToken()`, with the `chromewebstore` scope, or
 *   the read-only scope if only metrics and ratings are read.
 * @param {string} options.publisherId Publisher ID from the developer
 *   dashboard.
 * @param {string} options.itemId Extension ID, e.g.
 *   `cfhdojbkjhnklbpkdaibdccddilifddb`.
 * @param {(message: string) => void} [options.log] Reports waits for the
 *   metrics quota. Defaults to printing to stdout.
 * @returns {ChromeWebStoreClient} Client bound to that item.
 * @throws {TypeError} If an option is missing.
 */
export function createChromeWebStoreClient(options) {
  requireOptions(
    options,
    ["accessToken", "publisherId", "itemId"],
    "createChromeWebStoreClient",
  );
  const {
    accessToken,
    publisherId,
    itemId,
    log = console.log, // allow-console
  } = options;
  const httpOptions = pickHttpOptions(options);
  const sleep = httpOptions.sleep ?? delay;
  const name =
    `publishers/${encodeURIComponent(publisherId)}` +
    `/items/${encodeURIComponent(itemId)}`;
  const authorization = { Authorization: `Bearer ${accessToken}` };

  /**
   * Uploads a new package to the item's draft. Large packages may still be
   * processing when this returns, see `uploadAndWait()`.
   *
   * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/media/upload
   *
   * @param {Blob} pkg The mv3 zip, e.g. from `fs.openAsBlob(path)`.
   * @returns {Promise<UploadResponse>} The upload result.
   * @throws {import("../lib/errors.js").HttpError} If the store rejects the
   *   upload.
   */
  async function upload(pkg) {
    const response = await request(`${API_ROOT}/upload/v2/${name}:upload`, {
      ...httpOptions,
      method: "POST",
      // Uploading the same package again only replaces the draft
      idempotent: true,
      headers: { ...authorization, "Content-Type": "application/zip" },
      body: pkg,
    });
    return readJson(response);
  }

  /**
   * Uploads a package and waits until the store has processed it.
   *
   * If processing happens in the background, this polls the item status
   * until the upload is done. The returned `crxVersion` is only set when
   * the store processed the upload right away.
   *
   * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/fetchStatus
   *
   * @param {Blob} pkg The mv3 zip, e.g. from `fs.openAsBlob(path)`.
   * @param {import("../lib/poll.js").PollOptions} [pollOptions] Timing for
   *   the wait.
   * @returns {Promise<UploadResponse>} The upload result, with
   *   `uploadState: "SUCCEEDED"`.
   * @throws {StoreOperationError} If the upload failed. `code` is the
   *   upload state, e.g. `FAILED`.
   * @throws {import("../lib/errors.js").HttpError} If the store rejects the
   *   upload.
   * @throws {import("../lib/errors.js").PollTimeoutError} If processing takes
   *   longer than the timeout.
   */
  async function uploadAndWait(pkg, pollOptions = {}) {
    const result = await upload(pkg);

    if (result?.uploadState === UploadState.SUCCEEDED) {
      return result;
    }
    if (result?.uploadState !== UploadState.IN_PROGRESS) {
      throw uploadFailed(itemId, result?.uploadState, result);
    }

    await pollUntil(
      async () => {
        const response = await request(`${API_ROOT}/v2/${name}:fetchStatus`, {
          ...httpOptions,
          headers: authorization,
        });
        const status = await readJson(response);
        const state = status?.lastAsyncUploadState;

        if (state === UploadState.IN_PROGRESS) {
          return { done: false, value: state };
        }
        if (state === UploadState.SUCCEEDED) {
          return { done: true, value: state };
        }

        throw uploadFailed(itemId, state, status);
      },
      {
        description: `Chrome Web Store upload for ${itemId}`,
        sleep: httpOptions.sleep,
        ...pollOptions,
      },
    );

    return { ...result, uploadState: UploadState.SUCCEEDED };
  }

  /**
   * Submits the current draft for review. It goes live as soon as the
   * review passes.
   *
   * This is never retried after a server error, because the submission may
   * already exist. Check the Developer Dashboard before trying again.
   *
   * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/publish
   *
   * @returns {Promise<PublishResponse>} The new submission's state.
   * @throws {import("../lib/errors.js").HttpError} If the store rejects the
   *   submission.
   * @throws {StoreOperationError} With code `UNKNOWN` if the store answers
   *   without the submission's state, so it's unclear whether the draft was
   *   submitted.
   */
  async function publish() {
    const response = await request(`${API_ROOT}/v2/${name}:publish`, {
      ...httpOptions,
      method: "POST",
      idempotent: false,
      headers: { ...authorization, "Content-Type": "application/json" },
      body: JSON.stringify({ publishType: "DEFAULT_PUBLISH" }),
    });
    const result = await readJson(response);

    if (!result?.state) {
      throw new StoreOperationError({
        store: "chrome-web-store",
        code: "UNKNOWN",
        message:
          `Submitting item ${itemId} returned no state. ` +
          "Check in the Developer Dashboard whether it was submitted.",
        details: result,
      });
    }

    return result;
  }

  // Reads one page of metrics. When the quota per minute is used up, this
  // waits a minute and asks again. When the quota per day is used up, asking
  // again can't help, so it fails at once.
  async function requestMetricsPage(url) {
    for (let waits = 0; ; waits++) {
      try {
        return await request(url, {
          ...httpOptions,
          headers: authorization,
          // The usual retries come within seconds, too soon for either quota
          shouldRetry: (error) => error.status !== 429,
        });
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 429) {
          throw error;
        }
        if (/per day/i.test(error.body)) {
          throw new StoreOperationError({
            store: "chrome-web-store",
            code: "QUOTA_EXCEEDED",
            message:
              "The daily quota for reading metrics is used up. It resets " +
              "at midnight Pacific Time. Run the job again after that.",
            details: error.body,
          });
        }
        if (waits >= METRICS_QUOTA_WAITS) {
          throw error;
        }
        log(
          "The quota for reading metrics is used up for this minute. " +
            `Trying again in ${METRICS_QUOTA_WAIT_MS / 1000} s.`,
        );
        await sleep(METRICS_QUOTA_WAIT_MS);
      }
    }
  }

  /**
   * Reads the item's daily metrics, following every page of the result.
   *
   * The store limits how many pages can be read per minute and per day. If
   * the limit per minute is reached, this waits a minute and tries the page
   * again, up to 5 times.
   *
   * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/queryMetrics
   *
   * @param {MetricsQuery} query What to read.
   * @returns {Promise<MetricRow[]>} One row per day and dimension value.
   * @throws {TypeError} If a query option is missing or a date isn't
   *   `YYYY-MM-DD`.
   * @throws {import("../lib/errors.js").HttpError} If the store rejects the
   *   query.
   * @throws {StoreOperationError} With code `UNKNOWN` if the store returns
   *   the same page token twice, which would never end. With code
   *   `QUOTA_EXCEEDED` if the quota per day is used up.
   */
  async function queryMetrics(query) {
    requireOptions(query, ["metrics", "firstDate", "lastDate"], "queryMetrics");
    const { metrics, dimension, firstDate, lastDate } = query;

    const params = new URLSearchParams();
    for (const metric of metrics) {
      params.append("metrics", metric);
    }
    if (dimension) {
      params.append("dimensions", dimension);
    }
    appendDate(params, "timeSpec.firstDate", firstDate);
    appendDate(params, "timeSpec.lastDate", lastDate);
    params.set("pageSize", String(METRICS_PAGE_SIZE));

    const rows = [];
    const seenTokens = new Set();
    for (;;) {
      const response = await requestMetricsPage(
        `${API_ROOT}/v2/${name}:queryMetrics?${params}`,
      );
      const page = await readJson(response);
      rows.push(...(page?.metricRows ?? []));

      const token = page?.nextPageToken;
      if (!token) {
        return rows;
      }
      if (seenTokens.has(token)) {
        throw new StoreOperationError({
          store: "chrome-web-store",
          code: "UNKNOWN",
          message: `Metrics for item ${itemId} returned the same page twice`,
          details: { token },
        });
      }
      seenTokens.add(token);
      params.set("pageToken", token);
    }
  }

  /**
   * Reads the item's current rating and how many ratings it has per star.
   *
   * @see https://developer.chrome.com/docs/webstore/api/reference/rest/v2/publishers.items/getRatingSummary
   *
   * @returns {Promise<RatingSummary>} The rating summary.
   * @throws {import("../lib/errors.js").HttpError} If the store rejects the
   *   request.
   */
  async function getRatingSummary() {
    const response = await request(`${API_ROOT}/v2/${name}/ratingSummary`, {
      ...httpOptions,
      headers: authorization,
    });
    return readJson(response);
  }

  return Object.freeze({
    upload,
    uploadAndWait,
    publish,
    queryMetrics,
    getRatingSummary,
  });
}

function appendDate(params, field, date) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) {
    throw new TypeError(`queryMetrics: ${date} is not a YYYY-MM-DD date`);
  }
  const [, year, month, day] = match;
  params.set(`${field}.year`, String(Number(year)));
  params.set(`${field}.month`, String(Number(month)));
  params.set(`${field}.day`, String(Number(day)));
}

function uploadFailed(itemId, state, details) {
  return new StoreOperationError({
    store: "chrome-web-store",
    code: state ?? "UNKNOWN",
    message: `Upload for item ${itemId} ended in state ${state}`,
    details,
  });
}
