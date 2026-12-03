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

import * as logger from "~/logger/background";

import { Prefs } from "../../../adblockpluschrome/lib/prefs";

/**
 * Experiment flag that turns off Acceptable Ads for the user
 */
export const noAcceptableAdsFlag = "bt-atf-exp-no-aa";

/**
 * Pref holding the URL of the Acceptable Ads subscription that was removed
 * because of the experiment, or an empty string
 */
export const removedUrlPref = "aa_experiment_removed_url";

/**
 * Pref that is set when the user turned Acceptable Ads back on themselves
 * while being in the experiment
 */
export const userRestoredPref = "aa_experiment_user_restored";

let queue: Promise<void> = Promise.resolve();

/**
 * Returns the URLs of both Acceptable Ads subscription variants
 *
 * @returns Acceptable Ads subscription URLs
 */
function getAcceptableAdsUrls(): string[] {
  return [
    ewe.subscriptions.ACCEPTABLE_ADS_URL,
    ewe.subscriptions.ACCEPTABLE_ADS_PRIVACY_URL
  ];
}

/**
 * Returns the URLs of the enabled Acceptable Ads subscriptions
 *
 * @returns Acceptable Ads subscription URLs
 */
async function getEnabledAcceptableAdsUrls(): Promise<string[]> {
  const urls = getAcceptableAdsUrls();
  const subscriptions = await ewe.subscriptions.getSubscriptions();
  return subscriptions
    .filter(({ url, enabled }) => enabled && urls.includes(url))
    .map(({ url }) => url);
}

/**
 * Checks whether an administrator added Acceptable Ads through a policy
 *
 * @returns whether Acceptable Ads is required by an administrator
 */
function isAcceptableAdsRequiredByAdmin(): boolean {
  const adminUrls: unknown = Prefs.get("additional_subscriptions");
  const urls = getAcceptableAdsUrls();
  return (
    Array.isArray(adminUrls) &&
    adminUrls.some((url) => urls.includes(url as string))
  );
}

/**
 * Turns Acceptable Ads off or back on, depending on whether the user is in
 * the no Acceptable Ads experiment arm
 */
async function sync(): Promise<void> {
  const inArm = (await ewe.experiments.getFlag(noAcceptableAdsFlag)) === true;
  const removedUrl: string = Prefs.get(removedUrlPref);
  const enabledUrls = await getEnabledAcceptableAdsUrls();

  if (!inArm) {
    if (removedUrl) {
      if (enabledUrls.length === 0) {
        await ewe.subscriptions.add(removedUrl);
      }
      await Prefs.set(removedUrlPref, "");
    }
    return;
  }

  if (
    removedUrl ||
    Prefs.get(userRestoredPref) ||
    enabledUrls.length === 0 ||
    isAcceptableAdsRequiredByAdmin()
  ) {
    return;
  }

  await Prefs.set(removedUrlPref, enabledUrls[0]);
  for (const url of enabledUrls) {
    await ewe.subscriptions.remove(url);
  }
}

/**
 * Remembers that the user turned Acceptable Ads back on, so that it doesn't
 * get turned off again for the rest of the experiment
 *
 * @param subscription - Added subscription
 */
async function onSubscriptionAdded(
  subscription: ewe.Subscription
): Promise<void> {
  if (!getAcceptableAdsUrls().includes(subscription.url)) {
    return;
  }

  if (!Prefs.get(removedUrlPref)) {
    return;
  }

  // The add event may arrive after Acceptable Ads was turned off again
  if ((await getEnabledAcceptableAdsUrls()).length === 0) {
    return;
  }

  await Prefs.set(removedUrlPref, "");
  await Prefs.set(userRestoredPref, true);
}

/**
 * Runs the given task after all previously scheduled ones
 *
 * @param task - Task to run
 * @returns Promise that resolves once the task is done
 */
async function enqueue(task: () => Promise<void>): Promise<void> {
  queue = queue.then(task).catch((error) => {
    logger.reportAndLogError(error);
  });
  await queue;
}

/**
 * Initializes the Acceptable Ads experiment
 */
export async function start(): Promise<void> {
  await Prefs.untilLoaded;

  ewe.experiments.onChanged.addListener(() => {
    void enqueue(sync);
  });
  ewe.subscriptions.onAdded.addListener((subscription) => {
    void enqueue(async () => {
      await onSubscriptionAdded(subscription);
    });
  });

  await enqueue(sync);
}
