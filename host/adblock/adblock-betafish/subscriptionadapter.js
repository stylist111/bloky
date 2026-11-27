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
import * as ewe from "@eyeo/webext-ad-filtering-solution";
import * as logger from "~/utilities/background";

const EASYLIST_ID = "8C13E995-8F06-4927-BEA7-6C845FB7EEBF";

// AdBlock IDs of the recommended filter lists, other than the language
// filter lists, by filter list ID. The options pages use the AdBlock IDs.
const adblockIds = new Map([
  // EasyList
  [EASYLIST_ID, "easylist"],
  // Acceptable Ads
  [ewe.subscriptions.ACCEPTABLE_ADS_ID, "acceptable_ads"],
  // Acceptable Ads without third-party tracking
  [ewe.subscriptions.ACCEPTABLE_ADS_PRIVACY_ID, "acceptable_ads_privacy"],
  // ABP filters (Anti-Circumvention)
  ["D4028CDD-3D39-4624-ACC7-8140F4EC3238", "anticircumvent"],
  // EasyPrivacy
  ["D72B6F06-52B2-4FED-96A2-1BF59CDD7AEC", "easyprivacy"],
  // Fanboy's Social Blocking List
  ["0A679439-445F-4DE7-84B9-88341F6DA520", "antisocial"],
  // Fanboy's Annoyance List
  ["0B0296EB-1CC5-49CD-AD38-8AF27420B7E4", "annoyances"],
  // Premium - Distraction Control
  ["CDAD4CF5-2706-42CB-B404-F5B9B61B8CAA", "distraction-control"],
  // Free - Distraction Control
  ["294D21F0-B3DC-11EF-9B01-F73C7F3A4DB5", "free_distraction_control"],
  // Fanboy's Notifications Blocking List
  ["5BD2BB73-459D-4A74-AF9D-A10157268350", "fb_notifications"],
  // NoCoin Filter List
  ["9CC3AF4D-EB89-4100-97C6-4EEE4F8A2E82", "bitcoin_mining_protection"],
  // Premium - Block cookie consent pop-ups
  ["588470E8-E163-4CD9-A909-521B2A3BE73F", "cookies-premium"],
  // AI Search Summaries Filter List
  ["19EE0193-A63B-48AF-B216-5671DF4FCD2D", "ai_summaries"],
]);

// Offered in the options page, but not in the filter list index, so the SDK
// doesn't know it. It is downloaded like a custom filter list.
const warningRemovalList = {
  adblockId: "warning_removal",
  url: "https://easylist-downloads.adblockplus.org/antiadblockfilters.txt",
};

// Language filter lists are the recommended "ads" lists with languages,
// except for EasyList. They are identified by their filter list ID.
function isLanguageRecommendation(recommendation) {
  return (
    recommendation.type === "ads" &&
    recommendation.id !== EASYLIST_ID &&
    Array.isArray(recommendation.languages) &&
    recommendation.languages.length > 0
  );
}

function findRecommendation({ id, url }) {
  return ewe.subscriptions
    .getRecommendations()
    .find(
      (recommendation) =>
        (id && recommendation.id === id) ||
        (url && (recommendation.url === url || recommendation.mv2URL === url)),
    );
}

// Returns the AdBlock ID of a recommended filter list
function getAdblockId(recommendation) {
  if (adblockIds.has(recommendation.id)) {
    return adblockIds.get(recommendation.id);
  }
  if (isLanguageRecommendation(recommendation)) {
    return recommendation.id;
  }
  return null;
}

// Returns the recommended filter list with the given AdBlock ID
function findRecommendationByAdblockId(adblockId) {
  return ewe.subscriptions
    .getRecommendations()
    .find((recommendation) => getAdblockId(recommendation) === adblockId);
}

// Adapters & helpers to add the legacy AB 'id' to the ABP subscriptions
// Also adds the 'language' property
const SubscriptionAdapter = (function getSubscriptionAdapter() {
  const addAdBlockProperties = function (sub) {
    const subscription = { ...sub };
    const recommendation = findRecommendation(subscription);
    const adblockId = recommendation && getAdblockId(recommendation);
    if (adblockId) {
      subscription.adblockId = adblockId;
      if (isLanguageRecommendation(recommendation)) {
        subscription.languages = [].concat(recommendation.languages);
        subscription.language = true;
      } else {
        subscription.language =
          Array.isArray(subscription.languages) && subscription.languages.length > 0;
      }
    } else if (subscription.url === warningRemovalList.url) {
      subscription.adblockId = warningRemovalList.adblockId;
      subscription.language = false;
    }
    subscription.correctedURL = subscription.url;
    return subscription;
  };

  // Get the URL for the corresponding ID
  const getUrlFromId = function (searchID) {
    if (searchID === warningRemovalList.adblockId) {
      return warningRemovalList.url;
    }
    const recommendation = findRecommendationByAdblockId(searchID);
    if (recommendation) {
      return recommendation.url;
    }
    return "";
  };

  // Get the ID for the corresponding URL
  const getIdFromURL = function (searchURL) {
    if (searchURL === warningRemovalList.url) {
      return warningRemovalList.adblockId;
    }
    const recommendation = findRecommendation({ url: searchURL });
    return (recommendation && getAdblockId(recommendation)) || null;
  };

  // determine if the specified filter list is language specific
  // returns the boolean language attribue (if found)
  //         false otherwise
  const isLanguageSpecific = function (searchID) {
    // check for EasyList, as it is a language-specific list (en), but
    // shouldn't be treated as such by the AdBlock code
    if (searchID === "easylist") {
      return false;
    }

    for (let subscription of ewe.subscriptions.getRecommendations()) {
      subscription = addAdBlockProperties(subscription);
      const { adblockId } = subscription;
      if (adblockId === searchID) {
        return subscription.language;
      }
    }
    return false;
  };

  // Unsubcribe the user from the subscription specified in the argument
  const unsubscribe = async function (options) {
    const subscriptionUrl = getUrlFromId(options.adblockId);
    if (subscriptionUrl !== "") {
      try {
        await ewe.subscriptions.remove(subscriptionUrl, { reason: options.reason });
      } catch (e) {
        // do nothing
      }
    }
  };

  // Get only the user's subscriptions with in the AB format
  // without the filter contents (text)
  const getSubscriptionsMinusText = async function () {
    const result = {};
    const subscriptions = await ewe.subscriptions.getSubscriptions();
    subscriptions.forEach(async (subscription) => {
      const tempSub = addAdBlockProperties(subscription);
      // if the subscription doesn't have a 'adblockId' property, use the 'URL' as an
      // 'adblockId' property
      if (!tempSub.adblockId || tempSub.adblockId === undefined) {
        tempSub.adblockId = `url:${subscription.url}`;
      }
      // add the 'subscribed' property
      tempSub.subscribed = true;
      result[tempSub.adblockId] = tempSub;
    });
    return result;
  };

  // Get all subscriptions in the AB format
  // without the filter contents (text)
  // The recommended subscriptions come first, in the order of the filter list
  // index, which is the order of the language filter lists in the options page
  const getAllSubscriptionsMinusText = async function () {
    const userSubs = await getSubscriptionsMinusText();
    const allSubs = {};
    for (const subscription of ewe.subscriptions.getRecommendations()) {
      const sub = addAdBlockProperties(subscription);
      const { adblockId } = sub;
      if (adblockId in allSubs) {
        Object.assign(allSubs[adblockId], sub);
      } else if (adblockId in userSubs) {
        allSubs[adblockId] = Object.assign(userSubs[adblockId], sub);
      } else {
        allSubs[adblockId] = sub;
      }
    }
    for (const adblockId in userSubs) {
      if (!(adblockId in allSubs)) {
        allSubs[adblockId] = userSubs[adblockId];
      }
    }
    if (!(warningRemovalList.adblockId in allSubs)) {
      allSubs[warningRemovalList.adblockId] = addAdBlockProperties(warningRemovalList);
    }
    return allSubs;
  };

  // Subcribe the user to the subscription specified in the argument
  const subscribe = function (options) {
    if (options && options.adblockId) {
      const subscriptionUrl = getUrlFromId(options.adblockId);
      if (subscriptionUrl) {
        ewe.subscriptions.add(subscriptionUrl, { reason: options.reason });
      }
    }
  };

  // Adds a filter list that combines a language one with EasyList for the
  // user, and turns on the lists it includes that are off, since
  // `ewe.subscriptions.add()` of it only adds the missing ones. Each one that
  // fails is logged without keeping the others from being turned on. Resolves
  // to false for other URLs, which the caller adds as usual.
  const addCombined = async function (url) {
    const includedUrls = ewe.subscriptions.getIncludedSubscriptionURLs(url);
    if (includedUrls.length === 0) {
      return false;
    }

    const options = { reason: ewe.subscriptions.REASONS.USER_ACTION };
    try {
      await ewe.subscriptions.add(url, options);
    } catch (error) {
      logger.error(`Failed to add the filter lists that ${url} includes\n${error}`);
    }

    const subscriptions = await ewe.subscriptions.getSubscriptions();
    const disabledUrls = new Set(
      subscriptions
        .filter((subscription) => !subscription.enabled)
        .map((subscription) => subscription.url),
    );
    for (const includedUrl of includedUrls.filter((each) => disabledUrls.has(each))) {
      try {
        await ewe.subscriptions.enable(includedUrl, options);
      } catch (error) {
        logger.error(`Failed to turn on ${includedUrl}\n${error}`);
      }
    }
    return true;
  };

  return {
    getUrlFromId,
    unsubscribe,
    subscribe,
    addCombined,
    getSubscriptionsMinusText,
    getAllSubscriptionsMinusText,
    getIdFromURL,
    isLanguageSpecific,
  };
})();

export default SubscriptionAdapter;
