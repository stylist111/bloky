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

import path from "path";

import { mockHtml, mockJson } from "../test-server/mock-http-server/index.js";
import { TEST_PAGES_PORT } from "../test-server/sdk-server/test-server-urls.js";

export const FIXTURE_SITES = 50;
export const FIXTURE_HITS_PER_SITE = 100;
// Hostname on which the fixture filters allow what filter-matches.html
// requests
export const FIXTURE_ALLOWLISTED_HOST = "allowlisted.test";

// The filters the mock server adds to EasyList: one for each URL that
// filter-matches.html requests on a matched path, and one that allows them
// all on the allowlisted hostname
const FIXTURE_FILTERS = [];
for (let site = 1; site <= FIXTURE_SITES; site++) {
  for (let hit = 1; hit <= FIXTURE_HITS_PER_SITE; hit++) {
    FIXTURE_FILTERS.push(`/matched/site-${site}/${hit}.`);
  }
}
FIXTURE_FILTERS.push(`@@||${FIXTURE_ALLOWLISTED_HOST}^$document`);

const FIXTURE_PAGE_PATH = path.join(import.meta.dirname, "filter-matches.html");

// Sends the requests for filter lists to the mock server. No other requests
// it gets are for diffs, so the rules below match the path alone.
export const fixtureHostRule = `MAP easylist-downloads.adblockplus.org 127.0.0.1:${TEST_PAGES_PORT}`;

/**
 * Lets the mock server serve filter-matches.html and answer the diff updates
 * of the filter lists: EasyList gets the fixture filters, the other filter
 * lists get no filters.
 */
export async function mockFixture() {
  await mockHtml("/filter-matches.html", FIXTURE_PAGE_PATH);
  // filter-matches.html counts any response as one that reached the server
  await mockJson(/^\/(un)?matched\//, {});
  // Added before the rule for all diffs, which also matches it
  await mockJson(/^\/v3\/diff\/easylist\//, { filters: { add: FIXTURE_FILTERS, remove: [] } });
  await mockJson(/^\/v3\/diff\//, { filters: { add: [], remove: [] } });
}
