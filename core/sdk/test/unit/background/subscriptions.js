/*
 * This file is part of eyeo's Web Extension Ad Blocking Toolkit (EWE),
 * Copyright (C) 2006-present eyeo GmbH
 *
 * EWE is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * EWE is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with EWE.  If not, see <http://www.gnu.org/licenses/>.
 */

// Configure the environment as test environment.
// Warning: must be the first line in the tests!
import env from "./environment.js";
import {mock} from "./mock/mock.js";
import expect from "expect";

import {subAntiCVLocal, subEasylistLocal, subAcceptableAdsLocal,
        subEasylistLive, subEasylistPlusGermanyLive, subEasylistGermanyLive}
  from "../../fixtures/subscriptions.js";

describe("EWE.subscriptions", function() {
  let subscriptions;
  let migrate;
  let updateSubscriptionInformation;
  let getDefaultSubscriptions;

  async function mockAndImport(addAliases = null) {
    let module = await mock("subscriptions.js", null, addAliases);
    subscriptions = module.default;
    ({migrate, updateSubscriptionInformation,
      getDefaultSubscriptions} = module);
  }

  const LEDGER_KEY = "ewe:subscriptionLedger";
  const SUBSCRIPTION_URL = "https://example.com/subscription.txt";
  const RULESET_ID = "ruleset-id";

  async function getLedger() {
    let items = await env.browser.storage.local.get(LEDGER_KEY);
    return items[LEDGER_KEY] || {};
  }

  function entry(state, reason) {
    return {state, reason, ts: expect.any(Number)};
  }

  // Sets up a single bundled subscription whose DNR ruleset can be
  // enabled and disabled in the test environment.
  function setupDnrSubscription(properties = {}) {
    // eslint-disable-next-line no-undef
    let {RegularSubscription} = global.subscriptionClasses;
    let subscription = Object.assign(new RegularSubscription(), {
      url: SUBSCRIPTION_URL,
      id: RULESET_ID,
      disabled: false,
      ...properties
    });
    // eslint-disable-next-line no-undef
    global.fromURL = () => subscription;
    env.setFilterStorageSubscriptions([subscription]);
    env.navigator.userAgent = "Mozilla/5.0 Chrome/130.0";

    env.browser.runtime.manifest.declarative_net_request.rule_resources =
      [{id: subscription.id}];
    Object.assign(env.browser.declarativeNetRequest, {
      getEnabledRulesets: () => Promise.resolve([]),
      updateEnabledRulesets: () => Promise.resolve(),
      getDisabledRuleIds: () => Promise.resolve([]),
      updateStaticRules: () => Promise.resolve()
    });

    return subscription;
  }

  beforeEach(async function() {
    env.configure();
    env.setPrefs({language_only_filter_lists: null});
    await mockAndImport();
    env.setRecommendations([]);
    env.setFilterStorageSubscriptions([]);
  });

  describe("addDefaults()", function() {
    it("throws if no default language subscription is provided", async function() {
      env.setRecommendations([]);
      await expect(subscriptions.addDefaults("en"))
        .rejects.toThrow("No default language subscription");
    });

    it("throws if no anti-circumvention subscription is provided", async function() {
      env.setRecommendations([subEasylistLocal, subAcceptableAdsLocal]);
      await expect(subscriptions.addDefaults("en"))
        .rejects.toThrow("No anti-circumvention subscription");
    });

    it("throws if no allowing subscription is provided", async function() {
      env.setRecommendations([subEasylistLocal, subAntiCVLocal]);
      await expect(subscriptions.addDefaults("en"))
        .rejects.toThrow("No allowing subscription");
    });

    describe("with DNR rulesets", function() {
      const DNR_ERROR = "Internal error";
      const defaults =
        [subEasylistLocal, subAcceptableAdsLocal, subAntiCVLocal];

      let enabledRulesets;
      let failingIds;
      let prefs;
      let markerWhenEnabling;

      after(function() {
        // eslint-disable-next-line no-undef
        delete global.addonBundledSubscriptions;
      });

      beforeEach(async function() {
        // eslint-disable-next-line no-undef
        global.addonBundledSubscriptions =
          defaults.map(({id, url}) => ({id, url}));
        prefs = {language_only_filter_lists: null};
        env.setPrefs(prefs);
        markerWhenEnabling = [];
        await mockAndImport(["./info.js"]);
        env.setRecommendations(defaults);
        env.setFilterStorageSubscriptions([]);
        env.navigator.userAgent = "Mozilla/5.0 Chrome/130.0";

        // eslint-disable-next-line no-undef
        let {RegularSubscription} = global.subscriptionClasses;
        let byURL = new Map(defaults.map(({id, url}) => [
          url,
          Object.assign(new RegularSubscription(), {
            url, id, downloadable: false, disabled: false, lastDownload: 1
          })
        ]));
        // eslint-disable-next-line no-undef
        global.fromURL = url => byURL.get(url);

        enabledRulesets = [];
        failingIds = [subEasylistLocal.id];
        env.browser.runtime.manifest.declarative_net_request.rule_resources =
          defaults.map(({id}) => ({id}));
        Object.assign(env.browser.declarativeNetRequest, {
          getEnabledRulesets: () => Promise.resolve([...enabledRulesets]),
          updateEnabledRulesets({enableRulesetIds}) {
            markerWhenEnabling.push(prefs.language_only_filter_lists);
            let failingId =
              enableRulesetIds.find(id => failingIds.includes(id));
            if (failingId) {
              return Promise.reject(new Error(`${DNR_ERROR} ${failingId}`));
            }
            enabledRulesets.push(...enableRulesetIds);
            return Promise.resolve();
          }
        });
      });

      it("adds the remaining subscriptions if one fails", async function() {
        await expect(subscriptions.addDefaults("en"))
          .rejects.toThrow(DNR_ERROR);

        // eslint-disable-next-line no-undef
        expect(global.filterStorageSubscriptions.map(({url}) => url))
          .toEqual(defaults.map(({url}) => url));
        expect(enabledRulesets).toEqual(
          [subAcceptableAdsLocal.id, subAntiCVLocal.id]
        );
      });

      it("throws all errors together if several fail", async function() {
        failingIds = [subEasylistLocal.id, subAntiCVLocal.id];

        let error = await subscriptions.addDefaults("en").catch(e => e);

        expect(error).toBeInstanceOf(AggregateError);
        expect(error.errors.map(({message}) => message)).toEqual([
          expect.stringContaining(`${DNR_ERROR} ${subEasylistLocal.id}`),
          expect.stringContaining(`${DNR_ERROR} ${subAntiCVLocal.id}`)
        ]);
        expect(error.message).toContain(subEasylistLocal.id);
        expect(error.message).toContain(subAntiCVLocal.id);
        expect(enabledRulesets).toEqual([subAcceptableAdsLocal.id]);
      });

      it("records that the installation uses language-only lists", async function() {
        failingIds = [];

        await subscriptions.addDefaults("en");

        expect(prefs.language_only_filter_lists).toBe("default");
      });

      it("records the reason the defaults were added for", async function() {
        failingIds = [];

        await subscriptions.addDefaults("en", true, {reason: "recovery"});

        expect(prefs.language_only_filter_lists).toBe("recovery");
      });

      it("records it even if adding some of the defaults fails", async function() {
        await expect(subscriptions.addDefaults("en"))
          .rejects.toThrow(DNR_ERROR);

        expect(prefs.language_only_filter_lists).toBe("default");
      });

      it("records it before it adds the defaults", async function() {
        failingIds = [];

        await subscriptions.addDefaults("en");

        expect(markerWhenEnabling[0]).toBe("default");
      });

      it("keeps the first reason when the defaults are added again", async function() {
        await expect(subscriptions.addDefaults("en"))
          .rejects.toThrow(DNR_ERROR);
        await expect(
          subscriptions.addDefaults("en", true, {reason: "recovery"})
        ).rejects.toThrow(DNR_ERROR);

        expect(prefs.language_only_filter_lists).toBe("default");
      });

      it("records an unknown reason as unknown", async function() {
        failingIds = [];

        await subscriptions.addDefaults("en", true, {reason: "not-a-reason"});

        expect(prefs.language_only_filter_lists).toBe("unknown");
      });

      it("doesn't record it when an installation keeps its subscriptions", async function() {
        // eslint-disable-next-line no-undef
        const {CountableSubscription} = global.subscriptionClasses;
        env.setFilterStorageSubscriptions([new CountableSubscription()]);

        await subscriptions.addDefaults("en");

        expect(enabledRulesets).toEqual([]);
        expect(prefs.language_only_filter_lists).toBeNull();
      });

      describe("trace", function() {
        const TRACE_KEY = "ewe:debug_add_defaults";

        async function getTrace() {
          const stored = await env.browser.storage.local.get(TRACE_KEY);
          return stored[TRACE_KEY];
        }

        it("records that the run finished", async function() {
          failingIds = [];

          await subscriptions.addDefaults("en");

          expect(await getTrace()).toMatch(/^completed:\d+(\.\d+)?:0$/);
        });

        it("records how many of the defaults failed to be added", async function() {
          await expect(subscriptions.addDefaults("en"))
            .rejects.toThrow(DNR_ERROR);

          expect(await getTrace()).toMatch(/^completed:\d+(\.\d+)?:1$/);
        });

        it("records a skipped run when an installation keeps its subscriptions", async function() {
          // eslint-disable-next-line no-undef
          const {CountableSubscription} = global.subscriptionClasses;
          env.setFilterStorageSubscriptions([new CountableSubscription()]);

          await subscriptions.addDefaults("en");

          expect(await getTrace()).toEqual("skipped");
        });
      });
    });
  });

  const LIST_URL = "https://easylist-downloads.adblockplus.org/v3/full";
  const listeFR = {
    id: "8D421590-1A68-4B68-BE50-04E17C09460E",
    type: "ads",
    languages: ["fr"],
    title: "Liste FR",
    requires: [subEasylistLive.id],
    url: `${LIST_URL}/liste_fr.txt`
  };
  const listeAR = {
    id: "3D60E303-1141-4775-B800-834177922876",
    type: "ads",
    languages: ["ar"],
    title: "Liste AR",
    requires: [subEasylistLive.id, listeFR.id],
    url: `${LIST_URL}/liste_ar.txt`
  };
  const listeARPlusListeFRPlusEasylist = {
    id: "684A25C6-6B5D-458A-8A2B-BAC0A12B0B15",
    type: "ads",
    languages: ["ar"],
    title: "Liste AR+Liste FR+EasyList",
    includes: [subEasylistLive.id, listeFR.id, listeAR.id],
    url: `${LIST_URL}/liste_ar+liste_fr+easylist.txt`
  };

  function urlsOf(...recommendations) {
    return recommendations.map(({url}) => url);
  }

  describe("getDefaultSubscriptions()", function() {
    const nonAdSubscriptions = [subAcceptableAdsLocal, subAntiCVLocal];

    function getDefaultURLs(uiLanguage) {
      const {chosenSubscriptions} = getDefaultSubscriptions(uiLanguage);
      return chosenSubscriptions.map(({url}) => url);
    }

    it("picks a language list and the lists it requires instead of a combined list", function() {
      env.setRecommendations([
        subEasylistLive, subEasylistPlusGermanyLive, subEasylistGermanyLive,
        ...nonAdSubscriptions
      ]);

      expect(getDefaultURLs("de")).toEqual(urlsOf(
        subEasylistLive, subEasylistGermanyLive, ...nonAdSubscriptions
      ));
      expect(getDefaultSubscriptions("de").hasCurrentLang).toBe(true);
    });

    it("picks EasyList, Liste FR and Liste AR for Arabic", function() {
      env.setRecommendations([
        subEasylistLive, listeARPlusListeFRPlusEasylist, listeFR, listeAR,
        ...nonAdSubscriptions
      ]);

      expect(getDefaultURLs("ar")).toEqual(urlsOf(
        subEasylistLive, listeFR, listeAR, ...nonAdSubscriptions
      ));
    });

    it("follows the lists that required lists require", function() {
      const listeARRequiringListeFR = {...listeAR, requires: [listeFR.id]};
      env.setRecommendations([
        subEasylistLive, listeFR, listeARRequiringListeFR,
        ...nonAdSubscriptions
      ]);

      expect(getDefaultURLs("ar")).toEqual(urlsOf(
        subEasylistLive, listeFR, listeARRequiringListeFR,
        ...nonAdSubscriptions
      ));
    });

    it("falls back to the default language when only a combined list matches", function() {
      env.setRecommendations([
        subEasylistLive, subEasylistPlusGermanyLive, ...nonAdSubscriptions
      ]);

      const defaults = getDefaultSubscriptions("de");
      expect(defaults.hasCurrentLang).toBe(false);
      expect(defaults.hasDefaultLang).toBe(true);
      expect(getDefaultURLs("de")).toEqual(urlsOf(
        subEasylistLive, ...nonAdSubscriptions
      ));
    });

    it("skips required lists that aren't bundled", function() {
      env.setRecommendations([subEasylistGermanyLive, ...nonAdSubscriptions]);

      expect(getDefaultURLs("de")).toEqual(urlsOf(
        subEasylistGermanyLive, ...nonAdSubscriptions
      ));
    });

    it("adds each list once when lists require each other", function() {
      const first = {
        id: "first", type: "ads", languages: ["de"], requires: ["second"],
        url: "https://example.com/first.txt"
      };
      const second = {
        id: "second", type: "ads", languages: ["de"], requires: ["first"],
        url: "https://example.com/second.txt"
      };
      env.setRecommendations([first, second, ...nonAdSubscriptions]);

      expect(getDefaultURLs("de")).toEqual(urlsOf(
        second, first, ...nonAdSubscriptions
      ));
    });

    it("adds a list that requires itself once", function() {
      const selfRequiring = {
        id: "self", type: "ads", languages: ["de"], requires: ["self"],
        url: "https://example.com/self.txt"
      };
      env.setRecommendations([selfRequiring, ...nonAdSubscriptions]);

      expect(getDefaultURLs("de")).toEqual(urlsOf(
        selfRequiring, ...nonAdSubscriptions
      ));
    });

    it("keeps picking EasyList for English", function() {
      env.setRecommendations([
        subEasylistLive, subEasylistPlusGermanyLive, subEasylistGermanyLive,
        ...nonAdSubscriptions
      ]);

      expect(getDefaultURLs("en")).toEqual(urlsOf(
        subEasylistLive, ...nonAdSubscriptions
      ));
    });
  });

  describe("getRecommendations()", function() {
    const easyPrivacy = {
      id: "easyprivacy",
      type: "privacy",
      languages: [],
      title: "EasyPrivacy",
      requires: [subEasylistLive.id],
      url: `${LIST_URL}/easyprivacy.txt`
    };
    const distractionControl = {
      id: "distraction-control",
      type: "annoyances",
      languages: [],
      title: "Premium - Distraction Control",
      includes: ["annoyances-part"],
      url: `${LIST_URL}/adblock_premium.txt`
    };

    let prefs;

    beforeEach(async function() {
      prefs = {language_only_filter_lists: null};
      env.setPrefs(prefs);
      await mockAndImport();
      env.setRecommendations([
        subEasylistLive, subEasylistPlusGermanyLive, subEasylistGermanyLive,
        easyPrivacy, distractionControl, subAcceptableAdsLocal
      ]);
    });

    function getHiddenTitles() {
      return subscriptions.getRecommendations()
        .filter(({hidden}) => hidden)
        .map(({title}) => title);
    }

    it("hides the language-only lists until the installation uses them", function() {
      expect(getHiddenTitles()).toEqual([subEasylistGermanyLive.title]);
    });

    it("hides the language-only lists before the preferences are loaded", function() {
      delete prefs.language_only_filter_lists;

      expect(getHiddenTitles()).toEqual([subEasylistGermanyLive.title]);
    });

    it("hides the combined lists once the installation uses language-only lists", function() {
      prefs.language_only_filter_lists = "default";

      expect(getHiddenTitles()).toEqual([subEasylistPlusGermanyLive.title]);
    });

    it("returns the hidden lists too", function() {
      expect(subscriptions.getRecommendations()).toHaveLength(6);
    });
  });

  describe("add() with the subscriptions it requires", function() {
    const recommended = [
      subEasylistLive, listeFR, listeAR, listeARPlusListeFRPlusEasylist,
      subAcceptableAdsLocal, subAntiCVLocal
    ];

    let prefs;
    let subscriptionsByURL;
    let enabledRulesets;

    after(function() {
      // eslint-disable-next-line no-undef
      delete global.addonBundledSubscriptions;
    });

    function newSubscription(properties) {
      // eslint-disable-next-line no-undef
      const {RegularSubscription} = global.subscriptionClasses;
      return Object.assign(new RegularSubscription(), {
        disabled: false, lastDownload: 1, ...properties
      });
    }

    beforeEach(async function() {
      // eslint-disable-next-line no-undef
      global.addonBundledSubscriptions =
        recommended.map(({id, url}) => ({id, url}));
      prefs = {language_only_filter_lists: "default"};
      env.setPrefs(prefs);
      await mockAndImport(["./info.js"]);
      env.setRecommendations(recommended);
      env.setFilterStorageSubscriptions([]);
      env.navigator.userAgent = "Mozilla/5.0 Chrome/130.0";

      subscriptionsByURL = new Map(recommended.map(({id, url}) => [
        url, newSubscription({url, id, downloadable: false})
      ]));
      // eslint-disable-next-line no-undef
      global.fromURL = url => subscriptionsByURL.get(url);

      enabledRulesets = [];
      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        recommended.map(({id}) => ({id}));
      Object.assign(env.browser.declarativeNetRequest, {
        getEnabledRulesets: () => Promise.resolve([...enabledRulesets]),
        updateEnabledRulesets({enableRulesetIds = []}) {
          enabledRulesets.push(...enableRulesetIds);
          return Promise.resolve();
        }
      });
    });

    function getAddedURLs() {
      // eslint-disable-next-line no-undef
      return global.filterStorageSubscriptions.map(({url}) => url);
    }

    it("adds the lists that a language-only list requires before it", async function() {
      await subscriptions.add(listeFR.url, {reason: "user_action"});

      expect(getAddedURLs()).toEqual(urlsOf(subEasylistLive, listeFR));
      expect(enabledRulesets).toEqual([subEasylistLive.id, listeFR.id]);
      expect(await getLedger()).toEqual({
        [subEasylistLive.url]: entry("enabled", "user_action"),
        [listeFR.url]: entry("enabled", "user_action")
      });
    });

    it("adds the lists that the required lists require", async function() {
      await subscriptions.add(listeAR.url);

      expect(getAddedURLs()).toEqual(
        urlsOf(subEasylistLive, listeFR, listeAR)
      );
    });

    it("enables a required list that was added but disabled", async function() {
      const easylist = subscriptionsByURL.get(subEasylistLive.url);
      easylist.disabled = true;
      env.setFilterStorageSubscriptions([easylist]);

      await subscriptions.add(listeFR.url, {reason: "user_action"});

      expect(easylist.disabled).toBe(false);
      expect(getAddedURLs()).toEqual(urlsOf(subEasylistLive, listeFR));
      expect(enabledRulesets).toEqual([subEasylistLive.id, listeFR.id]);
      expect(await getLedger()).toEqual({
        [subEasylistLive.url]: entry("enabled", "user_action"),
        [listeFR.url]: entry("enabled", "user_action")
      });
    });

    it("leaves a required list alone that was added and enabled", async function() {
      const easylist = subscriptionsByURL.get(subEasylistLive.url);
      env.setFilterStorageSubscriptions([easylist]);
      enabledRulesets = [subEasylistLive.id];

      await subscriptions.add(listeFR.url, {reason: "user_action"});

      expect(getAddedURLs()).toEqual(urlsOf(subEasylistLive, listeFR));
      expect(enabledRulesets).toEqual([subEasylistLive.id, listeFR.id]);
      expect(await getLedger()).toEqual({
        [listeFR.url]: entry("enabled", "user_action")
      });
    });

    it("doesn't add the required lists until the installation uses language-only lists", async function() {
      prefs.language_only_filter_lists = null;

      await subscriptions.add(listeFR.url);

      expect(getAddedURLs()).toEqual(urlsOf(listeFR));
    });

    it("doesn't add the required lists before the preferences are loaded", async function() {
      delete prefs.language_only_filter_lists;

      await subscriptions.add(listeFR.url);

      expect(getAddedURLs()).toEqual(urlsOf(listeFR));
    });

    it("adds the required lists on their MV2 URLs on Manifest V2", async function() {
      delete env.browser.declarativeNetRequest;
      const mv2URLOf = ({url}) => url.replace("/v3/full", "");
      env.setRecommendations(recommended.map(recommendation => ({
        ...recommendation,
        mv2URL: mv2URLOf(recommendation)
      })));
      subscriptionsByURL = new Map(recommended.map(recommendation => [
        mv2URLOf(recommendation),
        newSubscription({url: mv2URLOf(recommendation), downloadable: true})
      ]));

      await subscriptions.add(mv2URLOf(listeFR));

      expect(getAddedURLs()).toEqual(
        [mv2URLOf(subEasylistLive), mv2URLOf(listeFR)]
      );
    });

    it("leaves the required lists alone when the list was already added", async function() {
      const easylist = subscriptionsByURL.get(subEasylistLive.url);
      easylist.disabled = true;
      env.setFilterStorageSubscriptions(
        [easylist, subscriptionsByURL.get(listeFR.url)]
      );

      await subscriptions.add(listeFR.url, {reason: "user_action"});

      expect(easylist.disabled).toBe(true);
      expect(await getLedger()).toEqual({});
    });

    const DNR_ERROR = "Internal error";

    function failEasylistRuleset() {
      env.browser.declarativeNetRequest.updateEnabledRulesets =
        ({enableRulesetIds = []}) => {
          if (enableRulesetIds.includes(subEasylistLive.id)) {
            return Promise.reject(new Error(DNR_ERROR));
          }
          enabledRulesets.push(...enableRulesetIds);
          return Promise.resolve();
        };
    }

    it("still adds the list if a required list fails", async function() {
      failEasylistRuleset();

      await expect(subscriptions.add(listeFR.url)).rejects.toThrow(DNR_ERROR);

      expect(enabledRulesets).toEqual([listeFR.id]);
    });

    it("still adds the other required lists if one fails", async function() {
      failEasylistRuleset();

      const error = await subscriptions.add(listeAR.url).catch(e => e);

      expect(error).not.toBeInstanceOf(AggregateError);
      expect(error.message).toContain(DNR_ERROR);
      expect(enabledRulesets).toEqual([listeFR.id, listeAR.id]);
    });

    describe("with a list that combines others", function() {
      const combined = listeARPlusListeFRPlusEasylist;
      // Not among the recommendations, like after the combined lists are no
      // longer bundled
      const listeFRPlusEasylistURL = `${LIST_URL}/liste_fr+easylist.txt`;

      it("adds the lists it includes instead", async function() {
        await subscriptions.add(combined.url, {reason: "admin_policy"});

        expect(getAddedURLs()).toEqual(
          urlsOf(subEasylistLive, listeFR, listeAR)
        );
        expect(enabledRulesets).toEqual(
          [subEasylistLive.id, listeFR.id, listeAR.id]
        );
        expect(await getLedger()).toEqual({
          [subEasylistLive.url]: entry("enabled", "admin_policy"),
          [listeFR.url]: entry("enabled", "admin_policy"),
          [listeAR.url]: entry("enabled", "admin_policy")
        });
      });

      it("passes only the reason on to the lists it includes", async function() {
        const homepage = "https://example.com/";

        await subscriptions.add(combined.url, {
          title: combined.title, homepage, privileged: true,
          reason: "user_action"
        });

        expect(getAddedURLs()).toEqual(
          urlsOf(subEasylistLive, listeFR, listeAR)
        );
        for (const url of urlsOf(subEasylistLive, listeFR, listeAR)) {
          const {title, homepage: partHomepage, privileged} =
            subscriptionsByURL.get(url);
          expect(title).not.toEqual(combined.title);
          expect(partHomepage).not.toEqual(homepage);
          expect(privileged).not.toBe(true);
        }
      });

      it("adds the lists it includes once it's no longer bundled", async function() {
        await subscriptions.add(listeFRPlusEasylistURL);

        expect(getAddedURLs()).toEqual(urlsOf(subEasylistLive, listeFR));
      });

      it("adds the lists it includes also if it's added itself", async function() {
        env.setFilterStorageSubscriptions(
          [subscriptionsByURL.get(combined.url)]
        );

        await subscriptions.add(combined.url);

        expect(getAddedURLs()).toEqual(
          urlsOf(combined, subEasylistLive, listeFR, listeAR)
        );
      });

      it("leaves the lists it includes alone that are added already", async function() {
        const listeFRSubscription = subscriptionsByURL.get(listeFR.url);
        listeFRSubscription.disabled = true;
        env.setFilterStorageSubscriptions([listeFRSubscription]);

        await subscriptions.add(listeFRPlusEasylistURL, {reason: "user_action"});

        expect(listeFRSubscription.disabled).toBe(true);
        expect(getAddedURLs()).toEqual(urlsOf(listeFR, subEasylistLive));
        expect(enabledRulesets).toEqual([subEasylistLive.id]);
        expect(await getLedger()).toEqual({
          [subEasylistLive.url]: entry("enabled", "user_action")
        });
      });

      it("adds the combined list itself if a list it includes isn't bundled", async function() {
        env.setRecommendations(recommended.filter(each => each !== listeAR));

        await subscriptions.add(combined.url);

        expect(getAddedURLs()).toEqual(urlsOf(combined));
      });

      it("enables a disabled EasyList when it adds the language list", async function() {
        const easylist = subscriptionsByURL.get(subEasylistLive.url);
        easylist.disabled = true;
        env.setFilterStorageSubscriptions([easylist]);

        await subscriptions.add(listeFRPlusEasylistURL, {reason: "user_action"});

        expect(easylist.disabled).toBe(false);
        expect(getAddedURLs()).toEqual(urlsOf(subEasylistLive, listeFR));
        expect(await getLedger()).toEqual({
          [subEasylistLive.url]: entry("enabled", "user_action"),
          [listeFR.url]: entry("enabled", "user_action")
        });
      });

      it("adds the combined list itself until the installation uses language-only lists", async function() {
        prefs.language_only_filter_lists = null;

        await subscriptions.add(combined.url);

        expect(getAddedURLs()).toEqual(urlsOf(combined));
      });

      it("adds the lists it includes on their MV2 URLs on Manifest V2", async function() {
        delete env.browser.declarativeNetRequest;
        const mv2URLOf = ({url}) => url.replace("/v3/full", "");
        env.setRecommendations(recommended.map(recommendation => ({
          ...recommendation,
          mv2URL: mv2URLOf(recommendation)
        })));
        subscriptionsByURL = new Map(recommended.map(recommendation => [
          mv2URLOf(recommendation),
          newSubscription({url: mv2URLOf(recommendation), downloadable: true})
        ]));

        await subscriptions.add(mv2URLOf(combined));

        expect(getAddedURLs()).toEqual(
          [subEasylistLive, listeFR, listeAR].map(mv2URLOf)
        );
      });

      it("still adds the other lists it includes if one fails", async function() {
        failEasylistRuleset();

        await expect(subscriptions.add(combined.url))
          .rejects.toThrow(DNR_ERROR);

        expect(enabledRulesets).toEqual([listeFR.id, listeAR.id]);
      });

      it("throws the errors of several lists it includes together", async function() {
        const easylist = subscriptionsByURL.get(subEasylistLive.url);
        easylist.disabled = true;
        env.setFilterStorageSubscriptions([easylist]);
        env.browser.declarativeNetRequest.updateEnabledRulesets =
          () => Promise.reject(new Error(DNR_ERROR));

        const error = await subscriptions.add(listeFRPlusEasylistURL)
          .catch(e => e);

        expect(error).toBeInstanceOf(AggregateError);
        expect(error.errors.length).toBeGreaterThan(1);
        for (const each of error.errors) {
          expect(each).not.toBeInstanceOf(AggregateError);
        }
      });

      describe("getIncludedSubscriptionURLs()", function() {
        const getURLs = url => subscriptions.getIncludedSubscriptionURLs(url);

        it("returns the URLs of the lists it includes", function() {
          expect(getURLs(combined.url)).toEqual(
            urlsOf(subEasylistLive, listeFR, listeAR)
          );
        });

        it("accepts its MV2 URL", function() {
          expect(getURLs(combined.url.replace("/v3/full", ""))).toEqual(
            urlsOf(subEasylistLive, listeFR, listeAR)
          );
        });

        it("returns nothing for other lists", function() {
          expect(getURLs(listeAR.url)).toEqual([]);
          expect(getURLs(`${LIST_URL}/unknown+easylist.txt`)).toEqual([]);
          expect(getURLs("https://example.com/liste_fr+easylist.txt"))
            .toEqual([]);
        });

        it("returns nothing for a URL that isn't a string", function() {
          expect(getURLs(null)).toEqual([]);
        });

        it("returns nothing until the installation uses language-only lists", function() {
          prefs.language_only_filter_lists = null;

          expect(getURLs(combined.url)).toEqual([]);
        });

        it("returns nothing before the preferences are loaded", function() {
          delete prefs.language_only_filter_lists;

          expect(getURLs(combined.url)).toEqual([]);
        });

        it("returns nothing if one of the lists it includes isn't bundled", function() {
          env.setRecommendations([subEasylistLive, listeFR]);

          expect(getURLs(combined.url)).toEqual([]);
        });
      });
    });

    describe("enable()", function() {
      let easylist;
      let listeFRSubscription;

      beforeEach(function() {
        easylist = subscriptionsByURL.get(subEasylistLive.url);
        listeFRSubscription = subscriptionsByURL.get(listeFR.url);
        listeFRSubscription.disabled = true;
      });

      it("adds the lists that a disabled list requires", async function() {
        env.setFilterStorageSubscriptions([listeFRSubscription]);

        await subscriptions.enable(listeFR.url, {reason: "user_action"});

        expect(getAddedURLs()).toEqual(urlsOf(listeFR, subEasylistLive));
        expect(listeFRSubscription.disabled).toBe(false);
        expect(enabledRulesets).toEqual([subEasylistLive.id, listeFR.id]);
      });

      it("enables the lists that a disabled list requires", async function() {
        easylist.disabled = true;
        env.setFilterStorageSubscriptions([easylist, listeFRSubscription]);

        await subscriptions.enable(listeFR.url, {reason: "user_action"});

        expect(easylist.disabled).toBe(false);
        expect(listeFRSubscription.disabled).toBe(false);
        expect(await getLedger()).toEqual({
          [subEasylistLive.url]: entry("enabled", "user_action"),
          [listeFR.url]: entry("enabled", "user_action")
        });
      });

      it("leaves the required lists alone when the list is enabled already", async function() {
        easylist.disabled = true;
        listeFRSubscription.disabled = false;
        env.setFilterStorageSubscriptions([easylist, listeFRSubscription]);

        await subscriptions.enable(listeFR.url, {reason: "user_action"});

        expect(easylist.disabled).toBe(true);
        expect(await getLedger()).toEqual({});
      });

      it("doesn't touch the required lists until the installation uses language-only lists", async function() {
        prefs.language_only_filter_lists = null;
        easylist.disabled = true;
        env.setFilterStorageSubscriptions([easylist, listeFRSubscription]);

        await subscriptions.enable(listeFR.url);

        expect(easylist.disabled).toBe(true);
        expect(listeFRSubscription.disabled).toBe(false);
      });

      it("still enables the list if a required list fails", async function() {
        failEasylistRuleset();
        env.setFilterStorageSubscriptions([listeFRSubscription]);

        await expect(subscriptions.enable(listeFR.url))
          .rejects.toThrow(DNR_ERROR);

        expect(listeFRSubscription.disabled).toBe(false);
        expect(enabledRulesets).toEqual([listeFR.id]);
      });
    });

    describe("with lists that require each other", function() {
      const first = {
        id: "first", type: "ads", languages: ["de"], requires: ["second"],
        url: "https://example.com/first.txt"
      };
      const second = {
        id: "second", type: "ads", languages: ["de"], requires: ["first"],
        url: "https://example.com/second.txt"
      };

      beforeEach(function() {
        env.setRecommendations([
          subEasylistLive, first, second, subAcceptableAdsLocal, subAntiCVLocal
        ]);
        for (const {url} of [first, second]) {
          subscriptionsByURL.set(
            url, newSubscription({url, downloadable: true}));
        }
      });

      it("adds each list once", async function() {
        await subscriptions.add(first.url);

        expect(getAddedURLs()).toEqual(urlsOf(second, first));
      });

      it("adds each default list once", async function() {
        await subscriptions.addDefaults("de");

        expect(getAddedURLs()).toEqual(urlsOf(
          second, first, subAcceptableAdsLocal, subAntiCVLocal
        ));
      });
    });

    describe("restoreFromLedger()", function() {
      async function setLedger(entries) {
        await env.browser.storage.local.set({[LEDGER_KEY]: entries});
      }

      it("doesn't add back a required list recorded as removed", async function() {
        await setLedger({
          [subEasylistLive.url]: {state: "removed", reason: "user_action", ts: 1},
          [listeFR.url]: {state: "enabled", reason: "user_action", ts: 2}
        });

        const result = await subscriptions.restoreFromLedger();

        expect(result.restored).toEqual([listeFR.url]);
        expect(getAddedURLs()).toEqual(urlsOf(listeFR));
      });

      it("doesn't enable a required list recorded as disabled", async function() {
        const easylist = subscriptionsByURL.get(subEasylistLive.url);
        easylist.disabled = true;
        env.setFilterStorageSubscriptions([easylist]);
        await setLedger({
          [subEasylistLive.url]: {state: "disabled", reason: "user_action", ts: 1},
          [listeFR.url]: {state: "enabled", reason: "user_action", ts: 2}
        });

        const result = await subscriptions.restoreFromLedger();

        expect(result.restored).toEqual([listeFR.url]);
        expect(easylist.disabled).toBe(true);
      });

      it("doesn't enable a required list when it enables a list", async function() {
        const easylist = subscriptionsByURL.get(subEasylistLive.url);
        const listeFRSubscription = subscriptionsByURL.get(listeFR.url);
        easylist.disabled = true;
        listeFRSubscription.disabled = true;
        env.setFilterStorageSubscriptions([easylist, listeFRSubscription]);
        await setLedger({
          [subEasylistLive.url]: {state: "disabled", reason: "user_action", ts: 1},
          [listeFR.url]: {state: "enabled", reason: "user_action", ts: 2}
        });

        const result = await subscriptions.restoreFromLedger();

        expect(result.restored).toEqual([listeFR.url]);
        expect(listeFRSubscription.disabled).toBe(false);
        expect(easylist.disabled).toBe(true);
      });
    });

    describe("moving a list from its MV2 URL to its bundled one", function() {
      const LISTE_FR_MV2_URL =
        "https://easylist-downloads.adblockplus.org/liste_fr.txt";

      beforeEach(async function() {
        // eslint-disable-next-line no-undef
        global.addonBundledSubscriptions = recommended.map(({id, url}) => (
          url == listeFR.url ? {id, url, mv2_url: LISTE_FR_MV2_URL} : {id, url}
        ));
        // The bundled subscriptions are read when the module under test is
        // imported, so import it again, with Liste FR's MV2 URL.
        await mockAndImport(["./info.js"]);

        subscriptionsByURL.get(listeFR.url).hasBundledFilters = true;
        const mv2Subscription = newSubscription({
          url: LISTE_FR_MV2_URL, downloadable: true
        });
        subscriptionsByURL.set(LISTE_FR_MV2_URL, mv2Subscription);
        env.setFilterStorageSubscriptions([mv2Subscription]);
      });

      it("doesn't add the required lists when migrating to MV3", async function() {
        await migrate();

        expect(getAddedURLs()).toEqual(urlsOf(listeFR));
      });

      it("doesn't add the required lists when updating the subscriptions", async function() {
        await updateSubscriptionInformation();

        expect(getAddedURLs()).toEqual(urlsOf(listeFR));
      });
    });
  });

  describe("ensureDNRRulesetsEnabled()", function() {
    const DNR_ERROR = "Internal error";
    const FAILING_ID = "failing-ruleset";
    const OTHER_ID = "other-ruleset";
    const STALE_ID = "stale-ruleset";

    let ensureDNRRulesetsEnabled;
    let enabledRulesets;
    let calls;
    let failingIds;

    beforeEach(async function() {
      ({ensureDNRRulesetsEnabled} = await mock("subscriptions.js"));
      env.navigator.userAgent = "Mozilla/5.0 Chrome/130.0";

      // eslint-disable-next-line no-undef
      let {RegularSubscription} = global.subscriptionClasses;
      env.setFilterStorageSubscriptions([FAILING_ID, OTHER_ID].map(id =>
        Object.assign(new RegularSubscription(), {
          url: `https://example.com/${id}.txt`, id, disabled: false
        })
      ));

      enabledRulesets = [STALE_ID];
      calls = [];
      failingIds = [FAILING_ID];
      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        [FAILING_ID, OTHER_ID, STALE_ID].map(id => ({id}));
      Object.assign(env.browser.declarativeNetRequest, {
        getEnabledRulesets: () => Promise.resolve([...enabledRulesets]),
        updateEnabledRulesets({enableRulesetIds, disableRulesetIds}) {
          calls.push({enableRulesetIds, disableRulesetIds});
          if (enableRulesetIds.some(id => failingIds.includes(id))) {
            return Promise.reject(new Error(DNR_ERROR));
          }
          enabledRulesets = enabledRulesets
            .filter(id => !disableRulesetIds.includes(id))
            .concat(enableRulesetIds);
          return Promise.resolve();
        }
      });
    });

    it("changes the other rulesets if one of them fails", async function() {
      await expect(ensureDNRRulesetsEnabled()).rejects.toThrow(DNR_ERROR);

      expect(enabledRulesets).toEqual([OTHER_ID]);
      expect(calls).toEqual([
        {enableRulesetIds: [FAILING_ID, OTHER_ID],
         disableRulesetIds: [STALE_ID]},
        {enableRulesetIds: [], disableRulesetIds: [STALE_ID]},
        {enableRulesetIds: [FAILING_ID], disableRulesetIds: []},
        {enableRulesetIds: [OTHER_ID], disableRulesetIds: []}
      ]);
    });

    it("throws all errors together if several rulesets fail", async function() {
      failingIds = [FAILING_ID, OTHER_ID];

      let error = await ensureDNRRulesetsEnabled().catch(e => e);

      expect(error).toBeInstanceOf(AggregateError);
      expect(error.errors).toHaveLength(2);
      expect(enabledRulesets).toEqual([]);
    });

    it("doesn't throw if the rulesets can be changed one at a time", async function() {
      // A combined change can exceed the limit while each one fits.
      let updateEnabledRulesets =
        env.browser.declarativeNetRequest.updateEnabledRulesets;
      env.browser.declarativeNetRequest.updateEnabledRulesets = options => {
        if (calls.length == 0) {
          calls.push(options);
          return Promise.reject(new Error(DNR_ERROR));
        }
        return updateEnabledRulesets(options);
      };
      failingIds = [];

      await ensureDNRRulesetsEnabled();

      expect(enabledRulesets).toEqual([FAILING_ID, OTHER_ID]);
      expect(calls).toHaveLength(4);
    });

    it("doesn't retry if a single ruleset fails", async function() {
      enabledRulesets = [];
      env.setFilterStorageSubscriptions(
        // eslint-disable-next-line no-undef
        global.filterStorageSubscriptions.filter(({id}) => id == FAILING_ID)
      );

      await expect(ensureDNRRulesetsEnabled()).rejects.toThrow(DNR_ERROR);

      expect(calls).toEqual([
        {enableRulesetIds: [FAILING_ID], disableRulesetIds: []}
      ]);
    });

    it("changes all rulesets in a single call if it succeeds", async function() {
      enabledRulesets = [];
      env.setFilterStorageSubscriptions(
        // eslint-disable-next-line no-undef
        global.filterStorageSubscriptions.filter(({id}) => id == OTHER_ID)
      );

      await ensureDNRRulesetsEnabled();

      expect(enabledRulesets).toEqual([OTHER_ID]);
      expect(calls).toEqual([
        {enableRulesetIds: [OTHER_ID], disableRulesetIds: []}
      ]);
    });
  });

  describe("ledger when enabling or disabling DNR rulesets", function() {
    const DNR_ERROR = "Internal error";

    let subscription;

    beforeEach(function() {
      subscription = setupDnrSubscription();
    });

    it("records enabling a subscription once its ruleset is enabled", async function() {
      subscription.disabled = true;

      await subscriptions.enable(SUBSCRIPTION_URL, {reason: "user_action"});

      expect(subscription.disabled).toBe(false);
      expect(await getLedger()).toEqual({
        [SUBSCRIPTION_URL]: entry("enabled", "user_action")
      });
    });

    it("doesn't record enabling a subscription if enabling its ruleset fails", async function() {
      subscription.disabled = true;
      env.browser.declarativeNetRequest.updateEnabledRulesets =
        () => Promise.reject(new Error(DNR_ERROR));

      await expect(subscriptions.enable(SUBSCRIPTION_URL,
                                        {reason: "user_action"}))
        .rejects.toThrow(DNR_ERROR);

      expect(subscription.disabled).toBe(true);
      expect(await getLedger()).toEqual({});
    });

    it("records removing a subscription once its ruleset is disabled", async function() {
      env.browser.declarativeNetRequest.getEnabledRulesets =
        () => Promise.resolve([RULESET_ID]);

      await subscriptions.remove(SUBSCRIPTION_URL);

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([]);
      expect(await getLedger()).toEqual({
        [SUBSCRIPTION_URL]: entry("removed", "unknown")
      });
    });

    it("changes the subscription before writing the ledger", async function() {
      // Anything observing the subscriptions, e.g. the UI asking for them
      // right after adding one, must see the change without waiting for
      // the ledger to be written to storage.
      const NEW_URL = "https://example.com/new-subscription.txt";
      // eslint-disable-next-line no-undef
      let {RegularSubscription} = global.subscriptionClasses;
      let newSubscription = Object.assign(new RegularSubscription(), {
        url: NEW_URL,
        downloadable: true,
        lastDownload: 1,
        disabled: false
      });
      // eslint-disable-next-line no-undef
      global.fromURL = url => (url == NEW_URL ? newSubscription : subscription);

      let adding = subscriptions.add(NEW_URL, {reason: "user_action"});
      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toContain(newSubscription);
      await adding;

      let disabling = subscriptions.disable(NEW_URL, {reason: "user_action"});
      expect(newSubscription.disabled).toBe(true);
      await disabling;

      expect(await getLedger()).toEqual({
        [NEW_URL]: entry("disabled", "user_action")
      });
    });

    it("doesn't record removing a subscription if disabling its ruleset fails", async function() {
      env.browser.declarativeNetRequest.getEnabledRulesets =
        () => Promise.resolve([RULESET_ID]);
      env.browser.declarativeNetRequest.updateEnabledRulesets =
        () => Promise.reject(new Error(DNR_ERROR));

      await expect(subscriptions.remove(SUBSCRIPTION_URL,
                                        {reason: "user_action"}))
        .rejects.toThrow(DNR_ERROR);

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([subscription]);
      expect(await getLedger()).toEqual({});
    });
  });

  describe("migrate()", function() {
    const MV2_URL = "https://example.com/mv2/subscription.txt";
    const MV3_URL = "https://example.com/mv3/subscription.txt";
    const DNR_ERROR = "Internal error";

    let prefs;
    let mv2Subscription;
    let mv3Subscription;

    after(function() {
      // eslint-disable-next-line no-undef
      delete global.addonBundledSubscriptions;
    });

    beforeEach(async function() {
      prefs = {migration_subscription_errors: []};
      env.setPrefs(prefs);
      // eslint-disable-next-line no-undef
      global.addonBundledSubscriptions = [
        {id: RULESET_ID, url: MV3_URL, mv2_url: MV2_URL}
      ];
      // Both are read when the module under test is imported, so import it
      // again, with the bundled subscriptions coming from the mock.
      await mockAndImport(["./info.js"]);

      // eslint-disable-next-line no-undef
      let {RegularSubscription} = global.subscriptionClasses;
      mv2Subscription = Object.assign(new RegularSubscription(), {
        url: MV2_URL,
        downloadable: true,
        disabled: false,
        downloadCount: 3,
        version: 42
      });
      mv3Subscription = Object.assign(new RegularSubscription(), {
        url: MV3_URL,
        id: RULESET_ID,
        downloadable: false,
        disabled: false,
        lastDownload: 1
      });
      // eslint-disable-next-line no-undef
      global.fromURL =
        url => (url == MV3_URL ? mv3Subscription : mv2Subscription);
      env.setFilterStorageSubscriptions([mv2Subscription]);

      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        [{id: RULESET_ID}];
      Object.assign(env.browser.declarativeNetRequest, {
        getEnabledRulesets: () => Promise.resolve([]),
        updateEnabledRulesets: () => Promise.resolve()
      });
    });

    it("replaces a downloadable subscription with its bundled one", async function() {
      await migrate();

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([mv3Subscription]);
      expect(mv3Subscription.downloadCount).toBe(3);
      expect(mv3Subscription.version).toBe(42);
      expect(prefs.migration_subscription_errors).toEqual([]);
      expect(await getLedger()).toEqual({
        [MV2_URL]: entry("removed", "migration"),
        [MV3_URL]: entry("enabled", "migration")
      });
    });

    it("records a migration error if adding the bundled one fails", async function() {
      env.browser.declarativeNetRequest.updateEnabledRulesets =
        () => Promise.reject(new Error(DNR_ERROR));

      await migrate();

      expect(prefs.migration_subscription_errors).toEqual([{
        subscription: expect.objectContaining({url: MV2_URL}),
        error: expect.stringContaining(DNR_ERROR)
      }]);
    });
  });

  describe("updateSubscriptionInformation()", function() {
    const MV2_URL = "https://example.com/mv2/subscription.txt";
    const MV3_URL = "https://example.com/mv3/subscription.txt";
    const DNR_ERROR = "Internal error";

    let mv2Subscription;
    let mv3Subscription;

    after(function() {
      // eslint-disable-next-line no-undef
      delete global.addonBundledSubscriptions;
    });

    beforeEach(async function() {
      // eslint-disable-next-line no-undef
      global.addonBundledSubscriptions = [
        {id: RULESET_ID, url: MV3_URL, mv2_url: MV2_URL}
      ];
      // The bundled subscriptions are read when the module under test is
      // imported, so import it again, with them coming from the mock.
      await mockAndImport(["./info.js"]);

      // eslint-disable-next-line no-undef
      let {RegularSubscription} = global.subscriptionClasses;
      mv2Subscription = Object.assign(new RegularSubscription(), {
        url: MV2_URL,
        downloadable: true,
        disabled: false,
        downloadCount: 3,
        version: 42
      });
      mv3Subscription = Object.assign(new RegularSubscription(), {
        url: MV3_URL,
        id: RULESET_ID,
        downloadable: false,
        hasBundledFilters: true,
        disabled: false,
        lastDownload: 1
      });
      // eslint-disable-next-line no-undef
      global.fromURL =
        url => (url == MV3_URL ? mv3Subscription : mv2Subscription);
      env.setFilterStorageSubscriptions([mv2Subscription]);
      env.navigator.userAgent = "Mozilla/5.0 Chrome/130.0";

      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        [{id: RULESET_ID}];
      Object.assign(env.browser.declarativeNetRequest, {
        getEnabledRulesets: () => Promise.resolve([]),
        updateEnabledRulesets: () => Promise.resolve(),
        getDisabledRuleIds: () => Promise.resolve([]),
        updateStaticRules: () => Promise.resolve()
      });
    });

    it("moves a subscription on a bundled one's MV2 URL to the bundled one", async function() {
      await updateSubscriptionInformation();

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([mv3Subscription]);
      expect(mv3Subscription.downloadCount).toBe(3);
      expect(mv3Subscription.version).toBe(42);
      expect(mv3Subscription.disabled).toBe(false);
      expect(await getLedger()).toEqual({
        [MV2_URL]: entry("removed", "migration"),
        [MV3_URL]: entry("enabled", "migration")
      });
    });

    it("keeps the bundled one disabled if the MV2 one was disabled", async function() {
      mv2Subscription.disabled = true;

      await updateSubscriptionInformation();

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([mv3Subscription]);
      expect(mv3Subscription.disabled).toBe(true);
      expect(await getLedger()).toEqual({
        [MV2_URL]: entry("removed", "migration"),
        [MV3_URL]: entry("disabled", "migration")
      });
    });

    it("adds the bundled one before removing the MV2 one", async function() {
      let storedWhenEnabling;
      env.browser.declarativeNetRequest.updateEnabledRulesets = () => {
        // eslint-disable-next-line no-undef
        storedWhenEnabling = [...global.filterStorageSubscriptions];
        return Promise.resolve();
      };

      await updateSubscriptionInformation();

      expect(storedWhenEnabling).toEqual([mv2Subscription, mv3Subscription]);
      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([mv3Subscription]);
    });

    it("keeps the MV2 one if enabling the bundled one fails", async function() {
      env.browser.declarativeNetRequest.updateEnabledRulesets =
        () => Promise.reject(new Error(DNR_ERROR));

      await expect(updateSubscriptionInformation()).rejects.toThrow(DNR_ERROR);

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([
        mv2Subscription, mv3Subscription
      ]);
      expect(await getLedger()).toEqual({
        [MV3_URL]: entry("enabled", "migration")
      });
    });

    it("only removes the MV2 one if the bundled one is already there", async function() {
      mv3Subscription.downloadCount = 7;
      env.setFilterStorageSubscriptions([mv2Subscription, mv3Subscription]);

      await updateSubscriptionInformation();

      // eslint-disable-next-line no-undef
      expect(global.filterStorageSubscriptions).toEqual([mv3Subscription]);
      expect(mv3Subscription.downloadCount).toBe(7);
      expect(mv3Subscription.disabled).toBe(false);
      expect(await getLedger()).toEqual({
        [MV2_URL]: entry("removed", "migration")
      });
    });
  });

  describe("restoreFromLedger()", function() {
    const PREMIUM_ID = "CDAD4CF5-2706-42CB-B404-F5B9B61B8CAA";

    let subscription;

    async function setLedger(entries) {
      await env.browser.storage.local.set({[LEDGER_KEY]: entries});
    }

    beforeEach(async function() {
      // eslint-disable-next-line no-undef
      global.__hasPremium = false;
      subscription = setupDnrSubscription({disabled: true});
      await setLedger({
        [SUBSCRIPTION_URL]: {state: "enabled", reason: "user_action", ts: 1}
      });
    });

    afterEach(function() {
      // eslint-disable-next-line no-undef
      delete global.__hasPremium;
    });

    it("restores a subscription recorded as enabled", async function() {
      let result = await subscriptions.restoreFromLedger();

      expect(result).toEqual({
        restored: [SUBSCRIPTION_URL], skipped: [], errors: []
      });
      expect(subscription.disabled).toBe(false);
      expect(await getLedger()).toEqual({
        [SUBSCRIPTION_URL]: entry("enabled", "recovery")
      });
    });

    it("skips a premium subscription without a premium plan", async function() {
      subscription = setupDnrSubscription({disabled: true, id: PREMIUM_ID});

      let result = await subscriptions.restoreFromLedger();

      expect(result).toEqual({
        restored: [],
        skipped: [{url: SUBSCRIPTION_URL, reason: "no_premium"}],
        errors: []
      });
      expect(subscription.disabled).toBe(true);
      expect(await getLedger()).toEqual({
        [SUBSCRIPTION_URL]: {state: "enabled", reason: "user_action", ts: 1}
      });
    });

    it("restores a premium subscription with a premium plan", async function() {
      // eslint-disable-next-line no-undef
      global.__hasPremium = true;
      subscription = setupDnrSubscription({disabled: true, id: PREMIUM_ID});

      let result = await subscriptions.restoreFromLedger();

      expect(result).toEqual({
        restored: [SUBSCRIPTION_URL], skipped: [], errors: []
      });
      expect(subscription.disabled).toBe(false);
      expect(await getLedger()).toEqual({
        [SUBSCRIPTION_URL]: entry("enabled", "recovery")
      });
    });

    it("doesn't report a premium subscription that needs no change", async function() {
      subscription = setupDnrSubscription({disabled: false, id: PREMIUM_ID});

      let result = await subscriptions.restoreFromLedger();

      expect(result).toEqual({restored: [], skipped: [], errors: []});
    });

    it("reports a failure to restore a subscription", async function() {
      env.browser.declarativeNetRequest.updateEnabledRulesets =
        () => Promise.reject(new Error("Internal error"));

      let result = await subscriptions.restoreFromLedger();

      expect(result).toEqual({
        restored: [],
        skipped: [],
        errors: [{
          url: SUBSCRIPTION_URL,
          error: expect.stringContaining("Internal error")
        }]
      });
      expect(subscription.disabled).toBe(true);
    });
  });

  describe("rulesetEnabled", function() {
    const OTHER_URL = "https://example.com/other.txt";

    beforeEach(function() {
      setupDnrSubscription();
      env.setRecommendations([{id: RULESET_ID, url: SUBSCRIPTION_URL}]);
    });

    describe("getSubscriptions()", function() {
      it("reports a ruleset the browser has enabled", async function() {
        env.browser.declarativeNetRequest.getEnabledRulesets =
          () => Promise.resolve([RULESET_ID]);

        expect(await subscriptions.getSubscriptions()).toEqual([
          expect.objectContaining({
            url: SUBSCRIPTION_URL,
            enabled: true,
            rulesetEnabled: true
          })
        ]);
      });

      it("reports a ruleset the browser hasn't enabled", async function() {
        expect(await subscriptions.getSubscriptions()).toEqual([
          expect.objectContaining({
            url: SUBSCRIPTION_URL,
            enabled: true,
            rulesetEnabled: false
          })
        ]);
      });

      it("leaves it out for a subscription without a bundled ruleset", async function() {
        env.browser.runtime.manifest.declarative_net_request.rule_resources =
          [];

        let [subscription] = await subscriptions.getSubscriptions();
        expect(subscription).not.toHaveProperty("rulesetEnabled");
      });

      it("leaves it out on Manifest V2", async function() {
        delete env.browser.declarativeNetRequest;

        let [subscription] = await subscriptions.getSubscriptions();
        expect(subscription).not.toHaveProperty("rulesetEnabled");
      });

      it("leaves it out if the enabled rulesets can't be read", async function() {
        env.browser.declarativeNetRequest.getEnabledRulesets =
          () => Promise.reject(new Error("DNR error"));

        let [subscription] = await subscriptions.getSubscriptions();
        expect(subscription).toEqual(
          expect.objectContaining({url: SUBSCRIPTION_URL, enabled: true})
        );
        expect(subscription).not.toHaveProperty("rulesetEnabled");
      });
    });

    describe("getLedger()", function() {
      const BUNDLED_ENTRY = {state: "enabled", reason: "default", ts: 1};
      const OTHER_ENTRY = {state: "removed", reason: "user_action", ts: 2};

      beforeEach(async function() {
        await env.browser.storage.local.set({
          [LEDGER_KEY]: {
            [SUBSCRIPTION_URL]: BUNDLED_ENTRY,
            [OTHER_URL]: OTHER_ENTRY
          }
        });
      });

      it("reports a ruleset the browser has enabled", async function() {
        env.browser.declarativeNetRequest.getEnabledRulesets =
          () => Promise.resolve([RULESET_ID]);

        expect(await subscriptions.getLedger()).toEqual(
          expect.arrayContaining([
            {url: SUBSCRIPTION_URL, ...BUNDLED_ENTRY, rulesetEnabled: true},
            {url: OTHER_URL, ...OTHER_ENTRY}
          ])
        );
      });

      it("reports a ruleset the browser hasn't enabled", async function() {
        expect(await subscriptions.getLedger()).toEqual(
          expect.arrayContaining([
            {url: SUBSCRIPTION_URL, ...BUNDLED_ENTRY, rulesetEnabled: false},
            {url: OTHER_URL, ...OTHER_ENTRY}
          ])
        );
      });

      it("leaves it out on Manifest V2", async function() {
        delete env.browser.declarativeNetRequest;

        expect(await subscriptions.getLedger()).toEqual(
          expect.arrayContaining([
            {url: SUBSCRIPTION_URL, ...BUNDLED_ENTRY},
            {url: OTHER_URL, ...OTHER_ENTRY}
          ])
        );
      });
    });
  });
});
