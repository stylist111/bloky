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

// Writes objects to Google Cloud Storage buckets.

import { pickHttpOptions, request } from "./http.js";
import { requireOptions } from "./options.js";

/**
 * Scope for reading and writing Cloud Storage objects. It can't change who
 * has access to a bucket.
 */
export const STORAGE_READ_WRITE_SCOPE =
  "https://www.googleapis.com/auth/devstorage.read_write";

const UPLOAD_URL = "https://storage.googleapis.com/upload/storage/v1";

/**
 * Uploads an object to a bucket. An object with the same name is replaced.
 *
 * @see https://cloud.google.com/storage/docs/json_api/v1/objects/insert
 *
 * @param {object & import("./http.js").HttpOptions} options
 * @param {string} options.accessToken Access token that may write to the
 *   bucket.
 * @param {string} options.bucket Bucket name, without `gs://`.
 * @param {string} options.name Object name, e.g. `metrics/adblock/2026-11-23.ndjson`.
 * @param {string} options.content Content of the object. May be empty.
 * @param {string} [options.contentType="application/octet-stream"] Content
 *   type of the object.
 * @returns {Promise<string>} The object's `gs://` URL.
 * @throws {TypeError} If an option is missing.
 * @throws {import("./errors.js").HttpError} If the upload is rejected, e.g.
 *   because the token's account can't write to the bucket.
 */
export async function uploadObject(options) {
  requireOptions(options, ["accessToken", "bucket", "name"], "uploadObject");
  if (typeof options.content !== "string") {
    throw new TypeError("uploadObject: missing required option(s): content");
  }
  const {
    accessToken,
    bucket,
    name,
    content,
    contentType = "application/octet-stream",
  } = options;

  const query = new URLSearchParams({ uploadType: "media", name });
  await request(
    `${UPLOAD_URL}/b/${encodeURIComponent(bucket)}/o?${query.toString()}`,
    {
      ...pickHttpOptions(options),
      method: "POST",
      // Sending the same object twice leaves the same object
      idempotent: true,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": contentType,
      },
      body: content,
    },
  );

  return `gs://${bucket}/${name}`;
}
