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

import { describe, expect, it } from "vitest";

import {
  createFakeFetch,
  jsonResponse,
  textResponse,
} from "../test/fake-fetch.js";
import { uploadObject } from "./google-storage.js";

const OPTIONS = {
  accessToken: "writer-token",
  bucket: "eyeo-data-chromewebstore",
  name: "metrics/adblock/2026-11-23.ndjson",
  content: '{"metric":"installs"}\n',
};

describe("uploadObject", () => {
  it("uploads the content under the given name", async () => {
    const fetchImpl = createFakeFetch([jsonResponse({ name: OPTIONS.name })]);

    const url = await uploadObject({
      ...OPTIONS,
      contentType: "application/x-ndjson",
      fetchImpl,
    });

    expect(url).toBe(
      "gs://eyeo-data-chromewebstore/metrics/adblock/2026-11-23.ndjson",
    );
    const [call] = fetchImpl.calls;
    expect(call.url).toBe(
      "https://storage.googleapis.com/upload/storage/v1/b/eyeo-data-chromewebstore/o" +
        "?uploadType=media&name=metrics%2Fadblock%2F2026-11-23.ndjson",
    );
    expect(call.method).toBe("POST");
    expect(call.headers).toEqual({
      Authorization: "Bearer writer-token",
      "Content-Type": "application/x-ndjson",
    });
    expect(call.body).toBe(OPTIONS.content);
  });

  it("uploads an empty object", async () => {
    const fetchImpl = createFakeFetch([jsonResponse({})]);

    await uploadObject({ ...OPTIONS, content: "", fetchImpl });

    expect(fetchImpl.calls[0].body).toBe("");
  });

  it("fails when the account can't write to the bucket", async () => {
    const fetchImpl = createFakeFetch([
      textResponse("forbidden", { status: 403 }),
    ]);

    await expect(uploadObject({ ...OPTIONS, fetchImpl })).rejects.toMatchObject(
      { name: "HttpError", status: 403 },
    );
  });

  it("requires a bucket, a name and content", async () => {
    await expect(
      uploadObject({ ...OPTIONS, bucket: undefined }),
    ).rejects.toThrow("missing required option(s): bucket");
    await expect(
      uploadObject({ ...OPTIONS, content: undefined }),
    ).rejects.toThrow("missing required option(s): content");
  });
});
