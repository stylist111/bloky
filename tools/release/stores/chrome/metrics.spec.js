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

import { describe, expect, it, vi } from "vitest";

import {
  createFakeFetch,
  jsonResponse,
  textResponse,
} from "../test/fake-fetch.js";
import {
  DIMENSIONS,
  METRICS,
  fetchChromeWebStoreMetrics,
  lastDays,
  metricsForDimension,
} from "./metrics.js";

const ITEM_ID = "cfhdojbkjhnklbpkdaibdccddilifddb";
const ITEM_URL = `https://chromewebstore.googleapis.com/v2/publishers/pub-eyeo/items/${ITEM_ID}`;
const PRODUCT = {
  name: "Adblock Plus",
  publisherId: "pub-eyeo",
  itemId: ITEM_ID,
  serviceAccountEmail: "cws-abp@eyeo-extensions.iam.gserviceaccount.com",
};
const RATING_SUMMARY = {
  name: `publishers/pub-eyeo/items/${ITEM_ID}/ratingSummary`,
  rating: 4.4,
  ratingCount: "180000",
  nonEmptyReviewCount: "42000",
  oneStarRatingCount: "9000",
  twoStarRatingCount: "3000",
  threeStarRatingCount: "8000",
  fourStarRatingCount: "30000",
  fiveStarRatingCount: "130000",
};

function secretResponse(product) {
  return jsonResponse({
    payload: {
      data: Buffer.from(JSON.stringify(product)).toString("base64"),
    },
  });
}

// STS exchange, configuration secret, service account token
const AUTH_RESPONSES = () => [
  jsonResponse({ access_token: "federated-token" }),
  secretResponse(PRODUCT),
  jsonResponse({ accessToken: "cws-token" }),
];

function metricRow(day, dimensionValues, metricValues) {
  return {
    date: { year: 2026, month: 11, day },
    dimensionValues,
    metricValues,
  };
}

// One answer per dimension: rows for the totals and for countries, nothing
// for the rest.
function metricsResponses() {
  return DIMENSIONS.map((dimension) => {
    if (dimension === null) {
      return jsonResponse({
        metricRows: [
          metricRow(1, undefined, [
            { metric: "installs", value: "50000" },
            { metric: "users", value: "30000000", uniqueUserCount: "29000000" },
          ]),
        ],
      });
    }
    if (dimension === "country") {
      return jsonResponse({
        metricRows: [
          metricRow(1, ["DE"], [{ metric: "installs", value: "4000" }]),
          metricRow(2, ["FR"], [{ metric: "installs" }]),
        ],
      });
    }
    return jsonResponse({});
  });
}

function run(responses, overrides = {}) {
  const fetchImpl = createFakeFetch(responses);
  const files = new Map();
  const promise = fetchChromeWebStoreMetrics({
    host: "adblockplus",
    firstDate: "2026-11-01",
    lastDate: "2026-11-02",
    outputDir: "/out",
    idToken: "gitlab-id-token",
    audience: "//iam.googleapis.com/projects/15970330933/pool",
    project: "15970330933",
    fetchImpl,
    sleep: vi.fn(async () => {}),
    writeFile: async (path, content) => {
      files.set(path, content);
    },
    now: () => new Date("2026-11-03T05:00:00Z"),
    log: () => {},
    ...overrides,
  });
  return { promise, fetchImpl, files };
}

function parseNdjson(content) {
  return content
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line));
}

describe("fetchChromeWebStoreMetrics", () => {
  it("asks for a read-only token of the host's service account", async () => {
    const { promise, fetchImpl } = run([
      ...AUTH_RESPONSES(),
      ...metricsResponses(),
      jsonResponse(RATING_SUMMARY),
    ]);

    await promise;

    const tokenCall = fetchImpl.calls[2];
    expect(tokenCall.url).toContain(
      encodeURIComponent(PRODUCT.serviceAccountEmail),
    );
    expect(JSON.parse(tokenCall.body).scope).toEqual([
      "https://www.googleapis.com/auth/chromewebstore.readonly",
    ]);
  });

  it("queries each dimension once with the metrics it supports, then the rating", async () => {
    const { promise, fetchImpl } = run([
      ...AUTH_RESPONSES(),
      ...metricsResponses(),
      jsonResponse(RATING_SUMMARY),
    ]);

    await promise;

    const storeCalls = fetchImpl.calls.slice(3);
    const metricsCalls = storeCalls.slice(0, DIMENSIONS.length);
    expect(
      metricsCalls.map((call) =>
        new URL(call.url).searchParams.get("dimensions"),
      ),
    ).toEqual(DIMENSIONS);
    for (const call of metricsCalls) {
      const requested = new URL(call.url);
      expect(requested.origin + requested.pathname).toBe(
        `${ITEM_URL}:queryMetrics`,
      );
      expect(requested.searchParams.getAll("metrics")).toEqual(
        metricsForDimension(requested.searchParams.get("dimensions")),
      );
      expect(call.headers.Authorization).toBe("Bearer cws-token");
    }
    expect(storeCalls.at(-1).url).toBe(`${ITEM_URL}/ratingSummary`);
    expect(storeCalls).toHaveLength(DIMENSIONS.length + 1);
  });

  it("writes one row per day, dimension value and metric", async () => {
    const { promise, files } = run([
      ...AUTH_RESPONSES(),
      ...metricsResponses(),
      jsonResponse(RATING_SUMMARY),
    ]);

    const result = await promise;

    const base = { item_id: ITEM_ID, extension: "adblockplus" };
    const expected = [
      {
        ...base,
        date: "2026-11-01",
        dimension: null,
        dimension_value: null,
        metric: "installs",
        value: 50000,
        unique_user_count: null,
      },
      {
        ...base,
        date: "2026-11-01",
        dimension: null,
        dimension_value: null,
        metric: "users",
        value: 30000000,
        unique_user_count: 29000000,
      },
      {
        ...base,
        date: "2026-11-01",
        dimension: "country",
        dimension_value: "DE",
        metric: "installs",
        value: 4000,
        unique_user_count: null,
      },
      {
        ...base,
        date: "2026-11-02",
        dimension: "country",
        dimension_value: "FR",
        metric: "installs",
        value: null,
        unique_user_count: null,
      },
    ];
    expect(result.metricsRows).toEqual(expected);
    expect(result.metricsPaths).toEqual([
      "/out/metrics/adblockplus/2026-11-01.ndjson",
      "/out/metrics/adblockplus/2026-11-02.ndjson",
    ]);
    expect(parseNdjson(files.get(result.metricsPaths[0]))).toEqual(
      expected.slice(0, 3),
    );
    expect(parseNdjson(files.get(result.metricsPaths[1]))).toEqual(
      expected.slice(3),
    );
  });

  it("writes no metrics file for a day without rows", async () => {
    const { promise, files } = run([
      ...AUTH_RESPONSES(),
      ...DIMENSIONS.map(() => jsonResponse({})),
      jsonResponse(RATING_SUMMARY),
    ]);

    const result = await promise;

    expect(result.metricsPaths).toEqual([]);
    expect([...files.keys()]).toEqual([result.ratingSummaryPath]);
  });

  it("writes the rating summary with the day it was read", async () => {
    const { promise, files } = run([
      ...AUTH_RESPONSES(),
      ...metricsResponses(),
      jsonResponse(RATING_SUMMARY),
    ]);

    const result = await promise;

    expect(result.ratingSummaryPath).toBe(
      "/out/rating-summary/adblockplus/2026-11-03.ndjson",
    );
    expect(parseNdjson(files.get(result.ratingSummaryPath))).toEqual([
      {
        date: "2026-11-03",
        item_id: ITEM_ID,
        extension: "adblockplus",
        rating: 4.4,
        rating_count: 180000,
        non_empty_review_count: 42000,
        one_star_rating_count: 9000,
        two_star_rating_count: 3000,
        three_star_rating_count: 8000,
        four_star_rating_count: 30000,
        five_star_rating_count: 130000,
      },
    ]);
  });

  it("writes nothing when the store rejects a query", async () => {
    const { promise, files } = run([
      ...AUTH_RESPONSES(),
      textResponse("forbidden", { status: 403 }),
    ]);

    await expect(promise).rejects.toMatchObject({
      name: "HttpError",
      status: 403,
    });
    expect(files.size).toBe(0);
  });

  it("fails before any request for a host without configuration", async () => {
    const { promise, fetchImpl } = run([], { host: "unknown" });

    await expect(promise).rejects.toThrow("unknown");
    expect(fetchImpl.calls).toHaveLength(0);
  });

  it("requires a date range", async () => {
    const { promise } = run([], { firstDate: undefined });

    await expect(promise).rejects.toThrow(
      "missing required option(s): firstDate",
    );
  });

  it("requires a bucket or an output directory", async () => {
    const { promise } = run([], { outputDir: undefined });

    await expect(promise).rejects.toThrow(
      "missing required option(s): outputDir",
    );
  });

  describe("with a bucket", () => {
    const BUCKET_OPTIONS = {
      outputDir: undefined,
      bucket: "eyeo-data-chromewebstore",
      writerServiceAccountEmail:
        "cws-metrics-writer@eyeo-extensions.iam.gserviceaccount.com",
    };
    const UPLOAD_URL =
      "https://storage.googleapis.com/upload/storage/v1/b/eyeo-data-chromewebstore/o";

    it("uploads the files with the writer's token, not the store's", async () => {
      const { promise, fetchImpl, files } = run(
        [
          ...AUTH_RESPONSES(),
          jsonResponse({ accessToken: "writer-token" }),
          ...metricsResponses(),
          jsonResponse(RATING_SUMMARY),
          jsonResponse({}),
          jsonResponse({}),
          jsonResponse({}),
        ],
        BUCKET_OPTIONS,
      );

      const result = await promise;

      expect(result.metricsPaths).toEqual([
        "gs://eyeo-data-chromewebstore/metrics/adblockplus/2026-11-01.ndjson",
        "gs://eyeo-data-chromewebstore/metrics/adblockplus/2026-11-02.ndjson",
      ]);
      expect(result.ratingSummaryPath).toBe(
        "gs://eyeo-data-chromewebstore/rating-summary/adblockplus/2026-11-03.ndjson",
      );
      expect(files.size).toBe(0);

      const writerTokenCall = fetchImpl.calls[3];
      expect(writerTokenCall.url).toBe(
        "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/" +
          "cws-metrics-writer%40eyeo-extensions.iam.gserviceaccount.com:generateAccessToken",
      );
      expect(JSON.parse(writerTokenCall.body).scope).toEqual([
        "https://www.googleapis.com/auth/devstorage.read_write",
      ]);

      const uploads = fetchImpl.calls.slice(-3);
      expect(uploads.map((call) => call.url)).toEqual([
        `${UPLOAD_URL}?uploadType=media&name=metrics%2Fadblockplus%2F2026-11-01.ndjson`,
        `${UPLOAD_URL}?uploadType=media&name=metrics%2Fadblockplus%2F2026-11-02.ndjson`,
        `${UPLOAD_URL}?uploadType=media&name=rating-summary%2Fadblockplus%2F2026-11-03.ndjson`,
      ]);
      for (const upload of uploads) {
        expect(upload.headers.Authorization).toBe("Bearer writer-token");
      }
      expect(parseNdjson(uploads[1].body)).toEqual([
        {
          date: "2026-11-02",
          item_id: ITEM_ID,
          extension: "adblockplus",
          dimension: "country",
          dimension_value: "FR",
          metric: "installs",
          value: null,
          unique_user_count: null,
        },
      ]);
    });

    it("reads nothing from the store when it can't get the writer's token", async () => {
      const { promise, fetchImpl } = run(
        [...AUTH_RESPONSES(), textResponse("denied", { status: 403 })],
        BUCKET_OPTIONS,
      );

      await expect(promise).rejects.toMatchObject({
        name: "HttpError",
        status: 403,
      });
      expect(fetchImpl.calls).toHaveLength(4);
    });

    it("requires the writer's service account", async () => {
      const { promise } = run([], {
        ...BUCKET_OPTIONS,
        writerServiceAccountEmail: undefined,
      });

      await expect(promise).rejects.toThrow(
        "missing required option(s): writerServiceAccountEmail",
      );
    });
  });
});

describe("metricsForDimension", () => {
  it("asks for every metric in the totals", () => {
    expect(metricsForDimension(null)).toEqual(METRICS);
  });

  // The store rejects a query that mixes these. See the comment in metrics.js.
  it("keeps the listing metrics out of the installation dimensions", () => {
    for (const dimension of [
      "country",
      "os",
      "app-version",
      "install-source",
      "install-type",
      "enabled",
    ]) {
      expect(metricsForDimension(dimension)).toEqual([
        "installs",
        "uninstalls",
        "users",
        "users-7d",
      ]);
    }
  });

  it("only asks for the listing metrics by UTM dimension", () => {
    for (const dimension of ["utm-source", "utm-medium", "utm-campaign"]) {
      expect(metricsForDimension(dimension)).toEqual([
        "impressions",
        "page-views",
      ]);
    }
  });

  it("covers every dimension and every metric", () => {
    const covered = new Set(DIMENSIONS.flatMap(metricsForDimension));
    expect([...covered].sort()).toEqual([...METRICS].sort());
  });

  it("rejects a dimension it doesn't know", () => {
    expect(() => metricsForDimension("language")).toThrow("unknown dimension");
  });
});

describe("lastDays", () => {
  it("ends yesterday in UTC", () => {
    expect(lastDays(7, new Date("2026-11-24T05:00:00Z"))).toEqual({
      firstDate: "2026-11-17",
      lastDate: "2026-11-23",
    });
    expect(lastDays(1, new Date("2026-03-01T00:30:00Z"))).toEqual({
      firstDate: "2026-02-28",
      lastDate: "2026-02-28",
    });
  });

  it("rejects anything but a whole number of days", () => {
    for (const days of [0, 1.5, NaN]) {
      expect(() => lastDays(days)).toThrow("is not a number of days");
    }
  });
});
