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
/* For ESLint: List any global identifiers used in this file below */
/* global browser */

import * as ewe from "@eyeo/webext-ad-filtering-solution";
import abRecommendationData from "./data/betafish-subscriptions.json";

const v3URLCheck =
  browser.runtime.getManifest().manifest_version === 2
    ? (url) => !url.includes("/v3/")
    : (url) => url.includes("/v3/");

const EASYLIST_ID = "8C13E995-8F06-4927-BEA7-6C845FB7EEBF";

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

// The Acceptable Ads filter lists keep their AdBlock IDs, which the options
// pages use. They are identified by their filter list ID.
const acceptableAdsIds = new Map([
  [ewe.subscriptions.ACCEPTABLE_ADS_ID, "acceptable_ads"],
  [ewe.subscriptions.ACCEPTABLE_ADS_PRIVACY_ID, "acceptable_ads_privacy"],
]);

function isAcceptableAdsRecommendation(recommendation) {
  return acceptableAdsIds.has(recommendation.id);
}

function findRecommendation(isMatch, { id, url }) {
  return ewe.subscriptions
    .getRecommendations()
    .find(
      (recommendation) =>
        isMatch(recommendation) &&
        ((id && recommendation.id === id) ||
          (url && (recommendation.url === url || recommendation.mv2URL === url))),
    );
}

function findLanguageRecommendation(subscription) {
  return findRecommendation(isLanguageRecommendation, subscription);
}

function findAcceptableAdsRecommendation(subscription) {
  return findRecommendation(isAcceptableAdsRecommendation, subscription);
}

function getAcceptableAdsUrl(adblockId) {
  if (adblockId === "acceptable_ads") {
    return ewe.subscriptions.ACCEPTABLE_ADS_URL;
  }
  if (adblockId === "acceptable_ads_privacy") {
    return ewe.subscriptions.ACCEPTABLE_ADS_PRIVACY_URL;
  }
  return "";
}

// Adapters & helpers to add the legacy AB 'id' to the ABP subscriptions
// Also adds the 'language' and 'hidden' properties
const SubscriptionAdapter = (function getSubscriptionAdapter() {
  const addAdBlockProperties = function (sub) {
    let subscription = { ...sub };
    const { url } = subscription;
    if (abRecommendationData[url]) {
      subscription = Object.assign(subscription, abRecommendationData[url]);
      if (Object.prototype.hasOwnProperty.call(sub, "languages")) {
        subscription.languages = [].concat(sub.languages);
      }
      if (!Object.prototype.hasOwnProperty.call(subscription, "language")) {
        subscription.language = subscription.languages && subscription.languages.length > 0;
      }
    } else {
      const languageRecommendation = findLanguageRecommendation(subscription);
      if (languageRecommendation) {
        subscription.adblockId = languageRecommendation.id;
        subscription.languages = [].concat(languageRecommendation.languages);
        subscription.language = true;
      } else {
        const acceptableAdsRecommendation = findAcceptableAdsRecommendation(subscription);
        if (acceptableAdsRecommendation) {
          subscription.adblockId = acceptableAdsIds.get(acceptableAdsRecommendation.id);
          subscription.language = false;
        }
      }
    }
    subscription.correctedURL = subscription.url;
    return subscription;
  };

  // Get the URL for the corresponding ID
  const getUrlFromId = function (searchID) {
    for (const url in abRecommendationData) {
      const subscription = abRecommendationData[url];
      const { adblockId } = subscription;
      if (searchID === adblockId && v3URLCheck(url)) {
        return url;
      }
    }
    const languageRecommendation = findLanguageRecommendation({ id: searchID });
    if (languageRecommendation) {
      return languageRecommendation.url;
    }
    return getAcceptableAdsUrl(searchID);
  };

  // Get the ID for the corresponding URL
  const getIdFromURL = function (searchURL) {
    for (const url in abRecommendationData) {
      const subscription = abRecommendationData[url];
      const { adblockId } = subscription;
      if (searchURL === url) {
        return adblockId;
      }
    }
    const languageRecommendation = findLanguageRecommendation({ url: searchURL });
    if (languageRecommendation) {
      return languageRecommendation.id;
    }
    const acceptableAdsRecommendation = findAcceptableAdsRecommendation({ url: searchURL });
    if (acceptableAdsRecommendation) {
      return acceptableAdsIds.get(acceptableAdsRecommendation.id);
    }
    return null;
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
    for (const url in abRecommendationData) {
      let sub = { ...abRecommendationData[url] };
      sub.url = url;
      sub = addAdBlockProperties(sub);
      const { adblockId } = sub;
      if (!(adblockId in allSubs)) {
        allSubs[adblockId] = sub;
      }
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

  return {
    getUrlFromId,
    unsubscribe,
    subscribe,
    getSubscriptionsMinusText,
    getAllSubscriptionsMinusText,
    getIdFromURL,
    isLanguageSpecific,
  };
})();

export default SubscriptionAdapter;
