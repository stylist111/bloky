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
import type { SubscriptionChangeReason } from "@eyeo/webext-ad-filtering-solution";

/**
 * Turns on the lists that a filter list combining a language one with
 * EasyList includes, once the user added it. `ewe.subscriptions.add()` of it
 * only adds the missing ones, and leaves the others as they are. Only the
 * disabled ones are enabled, each on its own, so that one failing doesn't
 * keep the others off.
 *
 * @param url - The URL the user added
 * @param reason - Why it was added
 * @throws if some of them couldn't be turned on
 */
export async function enableIncludedSubscriptions(
  url: string,
  reason: SubscriptionChangeReason
): Promise<void> {
  const includedUrls = ewe.subscriptions.getIncludedSubscriptionURLs(url);
  if (includedUrls.length === 0) {
    return;
  }

  const subscriptions = await ewe.subscriptions.getSubscriptions();
  const disabledUrls = new Set(
    subscriptions
      .filter((subscription) => !subscription.enabled)
      .map((subscription) => subscription.url)
  );
  const errors: unknown[] = [];
  for (const includedUrl of includedUrls) {
    if (!disabledUrls.has(includedUrl)) {
      continue;
    }

    try {
      await ewe.subscriptions.enable(includedUrl, { reason });
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Couldn't turn on all filter lists that ${url} includes: ${errors.join("; ")}`
    );
  }
}
