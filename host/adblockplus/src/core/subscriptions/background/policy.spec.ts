/*
 * This file is part of Adblock Plus <https://adblockplus.org/>,
 * Copyright (C) 2006-present eyeo GmbH
 *
 * Adblock Plus is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * Adblock Plus is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Adblock Plus.  If not, see <http://www.gnu.org/licenses/>.
 */

import { Prefs } from "../../../../adblockpluschrome/lib/prefs.js";
import { getPolicySubscriptionUrls } from "./policy";

const easylist = "https://example.com/easylist.txt";
const german = "https://example.com/easylistgermany.txt";
const combined = "https://example.com/easylistgermany+easylist.txt";
const other = "https://example.com/other.txt";

jest.mock("@eyeo/webext-ad-filtering-solution", () => ({
  subscriptions: {
    getIncludedSubscriptionURLs: (url: string) =>
      url === "https://example.com/easylistgermany+easylist.txt"
        ? [
            "https://example.com/easylist.txt",
            "https://example.com/easylistgermany.txt"
          ]
        : []
  }
}));

jest.mock("../../../../adblockpluschrome/lib/prefs.js", () => ({
  Prefs: { get: jest.fn() }
}));

function setPolicy(value: unknown): void {
  (Prefs.get as jest.Mock).mockImplementation((preference: string) =>
    preference === "additional_subscriptions" ? value : undefined
  );
}

describe("core/subscriptions/background/policy", () => {
  describe("getPolicySubscriptionUrls", () => {
    it("replaces a combined filter list with the lists it includes", () => {
      setPolicy([combined, other]);

      expect(getPolicySubscriptionUrls()).toEqual([easylist, german, other]);
    });

    it("leaves out values that aren't strings", () => {
      setPolicy([42, other]);

      expect(getPolicySubscriptionUrls()).toEqual([other]);
    });

    it("returns nothing if the policy's value isn't a list", () => {
      setPolicy("not a list");

      expect(getPolicySubscriptionUrls()).toEqual([]);
    });
  });
});
