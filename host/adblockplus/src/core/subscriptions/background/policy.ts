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
import { Prefs } from "../../../../adblockpluschrome/lib/prefs.js";

/**
 * Returns the URLs of the filter lists that an admin policy adds. On
 * installations that use language-only filter lists,
 * `ewe.subscriptions.add()` adds the lists that a filter list combining a
 * language one with EasyList includes instead of it, so those stand in for
 * it.
 *
 * Kept after the combined filter lists are removed
 * (https://eyeo.atlassian.net/browse/LOVEAB-78), since admin policies naming
 * them stay supported.
 *
 * @returns the URLs, leaving out values that aren't strings, or none if the
 *   policy's value isn't a list
 */
export function getPolicySubscriptionUrls(): string[] {
  const urls: unknown = Prefs.get("additional_subscriptions");
  if (!Array.isArray(urls)) {
    return [];
  }

  return urls
    .filter((url: unknown): url is string => typeof url === "string")
    .flatMap((url) => {
      const includedUrls = ewe.subscriptions.getIncludedSubscriptionURLs(url);
      return includedUrls.length > 0 ? includedUrls : [url];
    });
}
