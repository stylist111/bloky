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

/* global global */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as ewe from "@eyeo/webext-ad-filtering-solution";

vi.mock("@eyeo/webext-ad-filtering-solution", () => ({
  subscriptions: {
    ACCEPTABLE_ADS_ID: "0798B6A2-94A4-4ADF-89ED-BEC112FC4C7F",
    ACCEPTABLE_ADS_URL: "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt",
    ACCEPTABLE_ADS_PRIVACY_ID: "F12E0801-A00B-49DE-B1E3-52C9C4F90C8C",
    ACCEPTABLE_ADS_PRIVACY_URL:
      "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules-privacy-friendly.txt",
    REASONS: { USER_ACTION: "user_action" },
    add: vi.fn(),
    enable: vi.fn().mockResolvedValue(undefined),
    getIncludedSubscriptionURLs: vi.fn().mockReturnValue([]),
    remove: vi.fn().mockResolvedValue(undefined),
    getRecommendations: vi.fn().mockReturnValue([]),
    getSubscriptions: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("~/utilities/background", () => ({
  error: vi.fn(),
}));

const aiSummariesId = "19EE0193-A63B-48AF-B216-5671DF4FCD2D";
const aiSummariesMV2Url = "https://easylist-downloads.adblockplus.org/ai-search-summaries.txt";
const aiSummariesMV3Url =
  "https://easylist-downloads.adblockplus.org/v3/full/ai-search-summaries.txt";
const aiSummariesRecommendation = {
  id: aiSummariesId,
  url: aiSummariesMV3Url,
  mv2URL: aiSummariesMV2Url,
  type: "ai-summaries",
  title: "AI Search Summaries Filter List",
};

// The SDK returns the MV2 URL as "url" in Manifest V2
function toManifestVersion(recommendations, manifestVersion) {
  if (manifestVersion === 2) {
    return recommendations.map(({ mv2URL, ...recommendation }) => ({
      ...recommendation,
      url: mv2URL,
    }));
  }
  return recommendations;
}

// The adapter decides between MV2 and MV3 URLs when it is imported,
// so it has to be re-imported for each manifest version
async function importAdapter(manifestVersion) {
  global.browser.runtime = {
    getManifest: vi.fn().mockReturnValue({ manifest_version: manifestVersion }),
  };
  vi.resetModules();
  const { default: SubscriptionAdapter } = await import(
    "../../adblock-betafish/subscriptionadapter"
  );
  return SubscriptionAdapter;
}

describe("SubscriptionAdapter", () => {
  let originalRuntime;

  beforeEach(() => {
    originalRuntime = global.browser.runtime;
  });

  afterEach(() => {
    global.browser.runtime = originalRuntime;
    vi.clearAllMocks();
  });

  describe("AI search summaries filter list", () => {
    async function importAdapterWithRecommendations(manifestVersion) {
      ewe.subscriptions.getRecommendations.mockReturnValue(
        toManifestVersion([aiSummariesRecommendation], manifestVersion),
      );
      return importAdapter(manifestVersion);
    }

    it("maps both download URLs to the ai_summaries id", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      expect(SubscriptionAdapter.getIdFromURL(aiSummariesMV3Url)).toBe("ai_summaries");
      expect(SubscriptionAdapter.getIdFromURL(aiSummariesMV2Url)).toBe("ai_summaries");
    });

    it("resolves the ai_summaries id to the MV3 URL in Manifest V3", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      expect(SubscriptionAdapter.getUrlFromId("ai_summaries")).toBe(aiSummariesMV3Url);
    });

    it("resolves the ai_summaries id to the MV2 URL in Manifest V2", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(2);

      expect(SubscriptionAdapter.getIdFromURL(aiSummariesMV2Url)).toBe("ai_summaries");
      expect(SubscriptionAdapter.getUrlFromId("ai_summaries")).toBe(aiSummariesMV2Url);
    });

    it("is not treated as a language-specific filter list", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      expect(SubscriptionAdapter.isLanguageSpecific("ai_summaries")).toBeFalsy();
    });

    it("subscribes to the filter list by its id", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      SubscriptionAdapter.subscribe({ adblockId: "ai_summaries", reason: "user_action" });

      expect(ewe.subscriptions.add).toHaveBeenCalledTimes(1);
      expect(ewe.subscriptions.add).toHaveBeenCalledWith(aiSummariesMV3Url, {
        reason: "user_action",
      });
    });

    it("unsubscribes from the filter list by its id", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      await SubscriptionAdapter.unsubscribe({ adblockId: "ai_summaries", reason: "user_action" });

      expect(ewe.subscriptions.remove).toHaveBeenCalledTimes(1);
      expect(ewe.subscriptions.remove).toHaveBeenCalledWith(aiSummariesMV3Url, {
        reason: "user_action",
      });
    });
  });

  describe("Named filter lists", () => {
    const fanboyAnnoyancesMV2Url = "https://secure.fanboy.co.nz/fanboy-annoyance.txt";
    const fanboyAnnoyancesMV3Url =
      "https://easylist-downloads.adblockplus.org/v3/full/fanboy-annoyance.txt";
    const distractionControlMV3Url =
      "https://easylist-downloads.adblockplus.org/v3/full/adblock_premium.txt";
    const warningRemovalUrl = "https://easylist-downloads.adblockplus.org/antiadblockfilters.txt";
    const recommendations = [
      {
        id: "CDAD4CF5-2706-42CB-B404-F5B9B61B8CAA",
        type: "annoyances",
        title: "Premium - Distraction Control",
        url: distractionControlMV3Url,
        mv2URL: "https://easylist-downloads.adblockplus.org/adblock_premium.txt",
      },
      {
        id: "0B0296EB-1CC5-49CD-AD38-8AF27420B7E4",
        type: "annoyances",
        title: "Fanboy's Annoyance List",
        url: fanboyAnnoyancesMV3Url,
        mv2URL: fanboyAnnoyancesMV2Url,
      },
    ];

    async function importAdapterWithRecommendations(manifestVersion) {
      ewe.subscriptions.getRecommendations.mockReturnValue(
        toManifestVersion(recommendations, manifestVersion),
      );
      return importAdapter(manifestVersion);
    }

    it("tells apart filter lists of the same type by their filter list ID", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions.annoyances).toMatchObject({ url: fanboyAnnoyancesMV3Url });
      expect(subscriptions["distraction-control"]).toMatchObject({
        url: distractionControlMV3Url,
      });
      expect(subscriptions).not.toHaveProperty("undefined");
    });

    it("maps both download URLs to the AdBlock ID", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      expect(SubscriptionAdapter.getIdFromURL(fanboyAnnoyancesMV3Url)).toBe("annoyances");
      expect(SubscriptionAdapter.getIdFromURL(fanboyAnnoyancesMV2Url)).toBe("annoyances");
    });

    it("resolves the AdBlock ID to the URL of the manifest version", async () => {
      let SubscriptionAdapter = await importAdapterWithRecommendations(3);
      expect(SubscriptionAdapter.getUrlFromId("annoyances")).toBe(fanboyAnnoyancesMV3Url);

      SubscriptionAdapter = await importAdapterWithRecommendations(2);
      expect(SubscriptionAdapter.getUrlFromId("annoyances")).toBe(fanboyAnnoyancesMV2Url);
    });

    it("identifies a filter list subscribed by its MV2 URL", async () => {
      ewe.subscriptions.getSubscriptions.mockResolvedValueOnce([{ url: fanboyAnnoyancesMV2Url }]);
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getSubscriptionsMinusText();

      expect(Object.keys(subscriptions)).toEqual(["annoyances"]);
    });

    it("offers the warning removal filter list, which is not recommended", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions.warning_removal).toMatchObject({
        adblockId: "warning_removal",
        url: warningRemovalUrl,
        correctedURL: warningRemovalUrl,
      });
      expect(subscriptions.warning_removal).not.toHaveProperty("subscribed");
      expect(SubscriptionAdapter.getUrlFromId("warning_removal")).toBe(warningRemovalUrl);
      expect(SubscriptionAdapter.getIdFromURL(warningRemovalUrl)).toBe("warning_removal");
    });

    it("identifies the subscribed warning removal filter list", async () => {
      ewe.subscriptions.getSubscriptions.mockResolvedValueOnce([{ url: warningRemovalUrl }]);
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions.warning_removal).toMatchObject({ subscribed: true });
      expect(subscriptions).not.toHaveProperty(`url:${warningRemovalUrl}`);
    });
  });

  describe("Language filter lists", () => {
    const germanPlusEasyListId = "0CD3D105-D3B3-4652-8489-94163DE9A08F";
    const germanPlusEasyListMV2Url =
      "https://easylist-downloads.adblockplus.org/easylistgermany+easylist.txt";
    const germanPlusEasyListMV3Url =
      "https://easylist-downloads.adblockplus.org/v3/full/easylistgermany+easylist.txt";
    const germanId = "4337FB2B-A95C-44D5-B78D-11AD40F7711B";
    const germanMV2Url = "https://easylist-downloads.adblockplus.org/easylistgermany.txt";
    const germanMV3Url = "https://easylist-downloads.adblockplus.org/v3/full/easylistgermany.txt";
    const easyListMV3Url = "https://easylist-downloads.adblockplus.org/v3/full/easylist.txt";

    // The SDK returns the MV2 URL as "url" in Manifest V2
    function getRecommendations(manifestVersion) {
      const recommendations = [
        {
          id: germanPlusEasyListId,
          type: "ads",
          languages: ["de"],
          title: "EasyList Germany+EasyList",
          url: germanPlusEasyListMV3Url,
          mv2URL: germanPlusEasyListMV2Url,
        },
        {
          id: germanId,
          type: "ads",
          languages: ["de"],
          title: "EasyList Germany",
          url: germanMV3Url,
          mv2URL: germanMV2Url,
        },
        {
          id: "8C13E995-8F06-4927-BEA7-6C845FB7EEBF",
          type: "ads",
          languages: ["en"],
          title: "EasyList",
          url: easyListMV3Url,
          mv2URL: "https://easylist-downloads.adblockplus.org/easylist.txt",
        },
      ];
      if (manifestVersion === 2) {
        return recommendations.map(({ mv2URL, ...recommendation }) => ({
          ...recommendation,
          url: mv2URL,
        }));
      }
      return recommendations;
    }

    async function importAdapterWithRecommendations(manifestVersion) {
      ewe.subscriptions.getRecommendations.mockReturnValue(getRecommendations(manifestVersion));
      return importAdapter(manifestVersion);
    }

    it("uses the filter list ID of each language filter list", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions[germanPlusEasyListId]).toMatchObject({
        adblockId: germanPlusEasyListId,
        language: true,
        languages: ["de"],
        url: germanPlusEasyListMV3Url,
      });
      expect(subscriptions[germanId]).toMatchObject({
        adblockId: germanId,
        language: true,
        languages: ["de"],
        url: germanMV3Url,
      });
      expect(subscriptions).not.toHaveProperty("undefined");
    });

    it("passes on which language filter lists the SDK hides", async () => {
      ewe.subscriptions.getRecommendations.mockReturnValue(
        getRecommendations(3).map((recommendation) => ({
          ...recommendation,
          hidden: recommendation.id === germanPlusEasyListId,
        })),
      );
      const SubscriptionAdapter = await importAdapter(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions[germanPlusEasyListId]).toMatchObject({ hidden: true });
      expect(subscriptions[germanId]).toMatchObject({ hidden: false });
    });

    it("does not treat EasyList as a language filter list", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions.easylist).toMatchObject({ adblockId: "easylist", url: easyListMV3Url });
      expect(SubscriptionAdapter.isLanguageSpecific("easylist")).toBe(false);
    });

    it("identifies a subscribed language filter list by its filter list ID", async () => {
      ewe.subscriptions.getSubscriptions.mockResolvedValueOnce([
        { id: germanId, url: germanMV3Url },
      ]);
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getSubscriptionsMinusText();

      expect(Object.keys(subscriptions)).toEqual([germanId]);
      expect(subscriptions[germanId]).toMatchObject({ language: true, subscribed: true });
    });

    it("keeps the order of the recommendations, also for subscribed filter lists", async () => {
      ewe.subscriptions.getSubscriptions.mockResolvedValueOnce([
        { id: germanId, url: germanMV3Url },
        { url: "https://example.com/list.txt" },
      ]);
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();
      const adblockIds = Object.keys(subscriptions);

      expect(adblockIds.slice(0, 3)).toEqual([germanPlusEasyListId, germanId, "easylist"]);
      expect(subscriptions[germanId]).toMatchObject({
        subscribed: true,
        title: "EasyList Germany",
      });
      expect(adblockIds).toContain("url:https://example.com/list.txt");
    });

    it("is treated as a language-specific filter list", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      expect(SubscriptionAdapter.isLanguageSpecific(germanId)).toBe(true);
      expect(SubscriptionAdapter.isLanguageSpecific(germanPlusEasyListId)).toBe(true);
    });

    it("maps the download URLs to the filter list ID in Manifest V3", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      expect(SubscriptionAdapter.getIdFromURL(germanMV3Url)).toBe(germanId);
      expect(SubscriptionAdapter.getIdFromURL(germanMV2Url)).toBe(germanId);
      expect(SubscriptionAdapter.getUrlFromId(germanId)).toBe(germanMV3Url);
    });

    it("maps the download URL to the filter list ID in Manifest V2", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(2);

      expect(SubscriptionAdapter.getIdFromURL(germanMV2Url)).toBe(germanId);
      expect(SubscriptionAdapter.getUrlFromId(germanId)).toBe(germanMV2Url);
    });

    it("subscribes to a language filter list by its filter list ID", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(3);

      SubscriptionAdapter.subscribe({ adblockId: germanId, reason: "user_action" });

      expect(ewe.subscriptions.add).toHaveBeenCalledWith(germanMV3Url, { reason: "user_action" });
    });

    it("does not match a filter list ID that is not a language filter list", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations(2);

      expect(SubscriptionAdapter.getUrlFromId("unknown")).toBe("");
      expect(SubscriptionAdapter.getIdFromURL("https://example.com/list.txt")).toBeNull();
    });
  });

  describe("Acceptable Ads filter lists", () => {
    const aaMV2Url = "https://easylist-downloads.adblockplus.org/exceptionrules.txt";
    const aaMV3Url = "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt";
    const aaPrivacyMV2Url =
      "https://easylist-downloads.adblockplus.org/exceptionrules-privacy-friendly.txt";
    const aaPrivacyMV3Url =
      "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules-privacy-friendly.txt";
    const recommendations = [
      {
        id: "0798B6A2-94A4-4ADF-89ED-BEC112FC4C7F",
        type: "allowing",
        title: "Allow nonintrusive advertising",
        url: aaMV3Url,
        mv2URL: aaMV2Url,
      },
      {
        id: "F12E0801-A00B-49DE-B1E3-52C9C4F90C8C",
        type: "allowing",
        title: "Allow nonintrusive advertising without third-party tracking",
        url: aaPrivacyMV3Url,
        mv2URL: aaPrivacyMV2Url,
      },
    ];

    async function importAdapterWithRecommendations() {
      ewe.subscriptions.getRecommendations.mockReturnValue(recommendations);
      return importAdapter(3);
    }

    it("lists both filter lists by their AdBlock IDs", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations();

      const subscriptions = await SubscriptionAdapter.getAllSubscriptionsMinusText();

      expect(subscriptions.acceptable_ads).toMatchObject({
        adblockId: "acceptable_ads",
        language: false,
        url: aaMV3Url,
      });
      expect(subscriptions.acceptable_ads).not.toHaveProperty("subscribed");
      expect(subscriptions.acceptable_ads_privacy).toMatchObject({
        adblockId: "acceptable_ads_privacy",
        language: false,
        url: aaPrivacyMV3Url,
      });
    });

    it("identifies a subscribed filter list by its AdBlock ID", async () => {
      ewe.subscriptions.getSubscriptions.mockResolvedValueOnce([
        { id: "F12E0801-A00B-49DE-B1E3-52C9C4F90C8C", url: aaPrivacyMV3Url },
      ]);
      const SubscriptionAdapter = await importAdapterWithRecommendations();

      const subscriptions = await SubscriptionAdapter.getSubscriptionsMinusText();

      expect(Object.keys(subscriptions)).toEqual(["acceptable_ads_privacy"]);
      expect(subscriptions.acceptable_ads_privacy).toMatchObject({ subscribed: true });
    });

    it("maps the download URLs to the AdBlock IDs", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations();

      expect(SubscriptionAdapter.getIdFromURL(aaMV3Url)).toBe("acceptable_ads");
      expect(SubscriptionAdapter.getIdFromURL(aaMV2Url)).toBe("acceptable_ads");
      expect(SubscriptionAdapter.getIdFromURL(aaPrivacyMV3Url)).toBe("acceptable_ads_privacy");
      expect(SubscriptionAdapter.getIdFromURL(aaPrivacyMV2Url)).toBe("acceptable_ads_privacy");
    });

    it("maps the AdBlock IDs to the URLs from the SDK", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations();

      expect(SubscriptionAdapter.getUrlFromId("acceptable_ads")).toBe(
        ewe.subscriptions.ACCEPTABLE_ADS_URL,
      );
      expect(SubscriptionAdapter.getUrlFromId("acceptable_ads_privacy")).toBe(
        ewe.subscriptions.ACCEPTABLE_ADS_PRIVACY_URL,
      );
    });

    it("is not treated as a language-specific filter list", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations();

      expect(SubscriptionAdapter.isLanguageSpecific("acceptable_ads")).toBe(false);
      expect(SubscriptionAdapter.isLanguageSpecific("acceptable_ads_privacy")).toBe(false);
    });

    it("subscribes and unsubscribes by the AdBlock ID", async () => {
      const SubscriptionAdapter = await importAdapterWithRecommendations();

      SubscriptionAdapter.subscribe({ adblockId: "acceptable_ads", reason: "user_action" });
      await SubscriptionAdapter.unsubscribe({
        adblockId: "acceptable_ads_privacy",
        reason: "user_action",
      });

      expect(ewe.subscriptions.add).toHaveBeenCalledWith(aaMV3Url, { reason: "user_action" });
      expect(ewe.subscriptions.remove).toHaveBeenCalledWith(aaPrivacyMV3Url, {
        reason: "user_action",
      });
    });
  });

  describe("addCombined()", () => {
    const combinedUrl = "https://example.com/easylistgermany+easylist.txt";
    const includedUrls = [
      "https://example.com/easylist.txt",
      "https://example.com/easylistgermany.txt",
    ];

    const [easylistUrl, germanUrl] = includedUrls;

    function setEnabled(states) {
      ewe.subscriptions.getSubscriptions.mockResolvedValue(
        Object.entries(states).map(([url, enabled]) => ({ url, enabled })),
      );
    }

    beforeEach(() => {
      ewe.subscriptions.getIncludedSubscriptionURLs.mockReturnValue(includedUrls);
    });

    it("adds a combined filter list and turns on the lists it includes that are off", async () => {
      setEnabled({ [easylistUrl]: true, [germanUrl]: false });
      const SubscriptionAdapter = await importAdapter(3);

      expect(await SubscriptionAdapter.addCombined(combinedUrl)).toBe(true);

      expect(ewe.subscriptions.add).toHaveBeenCalledWith(combinedUrl, {
        reason: "user_action",
      });
      expect(ewe.subscriptions.enable).toHaveBeenCalledTimes(1);
      expect(ewe.subscriptions.enable).toHaveBeenCalledWith(germanUrl, {
        reason: "user_action",
      });
    });

    it("turns on the lists it includes also if adding it fails", async () => {
      setEnabled({ [easylistUrl]: true, [germanUrl]: false });
      ewe.subscriptions.add.mockRejectedValueOnce(new Error("Internal error"));
      const SubscriptionAdapter = await importAdapter(3);

      expect(await SubscriptionAdapter.addCombined(combinedUrl)).toBe(true);

      expect(ewe.subscriptions.enable).toHaveBeenCalledWith(germanUrl, {
        reason: "user_action",
      });
    });

    it("turns on the other lists it includes if one fails", async () => {
      setEnabled({ [easylistUrl]: false, [germanUrl]: false });
      ewe.subscriptions.enable.mockRejectedValueOnce(new Error("Internal error"));
      const SubscriptionAdapter = await importAdapter(3);

      expect(await SubscriptionAdapter.addCombined(combinedUrl)).toBe(true);

      expect(ewe.subscriptions.enable).toHaveBeenCalledWith(germanUrl, {
        reason: "user_action",
      });
    });

    it("leaves other filter lists to the caller", async () => {
      ewe.subscriptions.getIncludedSubscriptionURLs.mockReturnValue([]);
      const SubscriptionAdapter = await importAdapter(3);

      expect(await SubscriptionAdapter.addCombined("https://example.com/other.txt")).toBe(false);

      expect(ewe.subscriptions.add).not.toHaveBeenCalled();
      expect(ewe.subscriptions.enable).not.toHaveBeenCalled();
    });
  });
});
