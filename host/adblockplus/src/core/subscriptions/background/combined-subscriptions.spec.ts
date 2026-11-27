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

import * as ewe from "@eyeo/webext-ad-filtering-solution";
import { enableIncludedSubscriptions } from "./combined-subscriptions";

const combined = "https://example.com/easylistgermany+easylist.txt";
const easylist = "https://example.com/easylist.txt";
const german = "https://example.com/easylistgermany.txt";

jest.mock("@eyeo/webext-ad-filtering-solution", () => ({
  subscriptions: {
    getIncludedSubscriptionURLs: (url: string) =>
      url === "https://example.com/easylistgermany+easylist.txt"
        ? [
            "https://example.com/easylist.txt",
            "https://example.com/easylistgermany.txt"
          ]
        : [],
    getSubscriptions: jest.fn(),
    enable: jest.fn()
  }
}));

function setEnabled(states: Record<string, boolean>): void {
  (ewe.subscriptions.getSubscriptions as jest.Mock).mockResolvedValue(
    Object.entries(states).map(([url, enabled]) => ({ url, enabled }))
  );
}

describe("core/subscriptions/background/combined-subscriptions", () => {
  describe("enableIncludedSubscriptions", () => {
    beforeEach(() => {
      (ewe.subscriptions.enable as jest.Mock)
        .mockReset()
        .mockResolvedValue(undefined);
    });

    it("turns on the lists a combined filter list includes that are off", async () => {
      setEnabled({ [easylist]: true, [german]: false });

      await enableIncludedSubscriptions(combined, "user_action");

      expect(ewe.subscriptions.enable).toHaveBeenCalledTimes(1);
      expect(ewe.subscriptions.enable).toHaveBeenCalledWith(german, {
        reason: "user_action"
      });
    });

    it("turns on the others if one fails, and throws afterwards", async () => {
      setEnabled({ [easylist]: false, [german]: false });
      (ewe.subscriptions.enable as jest.Mock).mockImplementation(
        async (url: string) => {
          if (url === easylist) {
            throw new Error("Internal error");
          }
        }
      );

      await expect(
        enableIncludedSubscriptions(combined, "user_action")
      ).rejects.toThrow("Internal error");

      expect(ewe.subscriptions.enable).toHaveBeenCalledWith(german, {
        reason: "user_action"
      });
    });

    it("leaves other filter lists alone", async () => {
      setEnabled({ "https://example.com/other.txt": false });

      await enableIncludedSubscriptions(
        "https://example.com/other.txt",
        "user_action"
      );

      expect(ewe.subscriptions.enable).not.toHaveBeenCalled();
    });
  });
});
