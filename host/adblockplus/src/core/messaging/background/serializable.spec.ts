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

import { toSerializableRecommendation } from "./serializable";

jest.mock("@eyeo/webext-ad-filtering-solution", () => ({}));

describe("core/messaging/background/serializable", () => {
  describe("toSerializableRecommendation", () => {
    it("keeps what's needed to find a combined filter list by either URL", () => {
      const recommendation = {
        id: "combined",
        languages: ["de"],
        title: "EasyList Germany+EasyList",
        type: "ads",
        url: "https://example.com/v3/german+easylist",
        mv2URL: "https://example.com/german+easylist",
        hidden: true,
        requires: [],
        includes: ["easylist", "german"]
      };

      expect(toSerializableRecommendation(recommendation)).toEqual(
        recommendation
      );
    });
  });
});
