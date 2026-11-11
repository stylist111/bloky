/*
 * This file is part of AdBlock  <https://getadblock.com/>,
 * Copyright (C) 2013-present  Adblock, Inc.
 *
 * AdBlock is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * AdBlock is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with AdBlock.  If not, see <http://www.gnu.org/licenses/>.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import * as ewe from "@eyeo/webext-ad-filtering-solution";

import { getAAStatus } from "../../adblock-betafish/telemetry/background/telemetry-base";

const aaUrl = "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt";
const easyListUrl = "https://easylist-downloads.adblockplus.org/v3/full/easylist.txt";
const aaPrivacyUrl =
  "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules-privacy-friendly.txt";

vi.mock("@eyeo/webext-ad-filtering-solution", () => ({
  subscriptions: {
    ACCEPTABLE_ADS_URL: "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt",
    ACCEPTABLE_ADS_PRIVACY_URL:
      "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules-privacy-friendly.txt",
    has: vi.fn(),
  },
  telemetry: {
    ServerLogger: vi.fn(),
  },
}));

vi.mock("~/utilities/background/bg-functions", () => ({}));
vi.mock("~/alias/prefs", () => ({ Prefs: {} }));
vi.mock("~/id/background/index", () => ({}));
vi.mock("~/utilities/background/index", () => ({}));

describe("getAAStatus", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  function mockSubscriptions(urls) {
    ewe.subscriptions.has.mockImplementation(async (url) => urls.includes(url));
  }

  it("returns 1 when subscribed to Acceptable Ads", async () => {
    mockSubscriptions([easyListUrl, aaUrl]);

    expect(await getAAStatus()).toBe("1");
  });

  it("returns 2 when subscribed to Acceptable Ads without third-party tracking", async () => {
    mockSubscriptions([aaPrivacyUrl]);

    expect(await getAAStatus()).toBe("2");
  });

  it("returns 0 when subscribed to neither Acceptable Ads filter list", async () => {
    mockSubscriptions([easyListUrl]);

    expect(await getAAStatus()).toBe("0");
  });
});
