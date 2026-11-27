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

import {subAcceptableAdsLocal, subEasylistLive, subEasylistPlusGermanyLive,
        subEasylistGermanyLive}
  from "../../fixtures/subscriptions.js";

const LEDGER_KEY = "ewe:subscriptionLedger";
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

async function getLedger() {
  const items = await env.browser.storage.local.get(LEDGER_KEY);
  return items[LEDGER_KEY] || {};
}

function entry(state, reason) {
  return {state, reason, ts: expect.any(Number)};
}

describe("migrateToLanguageOnlyFilterLists()", function() {
  const DNR_ERROR = "Internal error";
  const germany = subEasylistGermanyLive;
  const germanyPlusEasylist = subEasylistPlusGermanyLive;
  const arabicPlus = listeARPlusListeFRPlusEasylist;
  const mv2URLOf = ({url}) => url.replace("/v3/full", "");
  const distractionControlPush = {
    id: "distraction-control-push",
    type: "notifications",
    url: `${LIST_URL}/distraction-control-push.txt`
  };
  const distractionControl = {
    id: "distraction-control",
    type: "annoyances",
    includes: [distractionControlPush.id],
    url: `${LIST_URL}/distraction-control.txt`
  };
  const recommended = [
    subEasylistLive, germany, germanyPlusEasylist, listeFR, listeAR,
    arabicPlus, subAcceptableAdsLocal, distractionControlPush,
    distractionControl
  ].map(recommendation => ({
    ...recommendation,
    mv2URL: mv2URLOf(recommendation)
  }));

  let migrateToLanguageOnlyFilterLists;
  let prefs;
  let subscriptionsByURL;
  let enabledRulesets;
  let rulesetCalls;
  let staticRuleCalls;
  let dynamicRuleCalls;
  let failingRulesetIds;

  after(function() {
    // eslint-disable-next-line no-undef
    delete global.addonBundledSubscriptions;
  });

  afterEach(function() {
    // eslint-disable-next-line no-undef
    delete global.dynamicRulesDisabledFor;
    // eslint-disable-next-line no-undef
    delete global.reportedErrors;
  });

  function useSubscriptions(toURL, properties) {
    // eslint-disable-next-line no-undef
    const {RegularSubscription} = global.subscriptionClasses;
    subscriptionsByURL = new Map(recommended.map(recommendation => [
      toURL(recommendation),
      Object.assign(new RegularSubscription(), {
        url: toURL(recommendation),
        id: recommendation.id,
        disabled: false,
        lastDownload: 1,
        ...properties
      })
    ]));
    // eslint-disable-next-line no-undef
    global.fromURL = url => subscriptionsByURL.get(url);
  }

  beforeEach(async function() {
    env.configure();
    // eslint-disable-next-line no-undef
    global.addonBundledSubscriptions =
      recommended.map(({id, url}) => ({id, url}));
    // Installations only get their combined lists replaced once they have
    // been switched over
    prefs = {language_only_filter_lists: "migration"};
    env.setPrefs(prefs);
    ({migrateToLanguageOnlyFilterLists} =
      await mock("combined-subscriptions-migration.js", null,
                 ["./info.js"]));
    env.setRecommendations(recommended);
    env.setFilterStorageSubscriptions([]);
    env.navigator.userAgent = "Mozilla/5.0 Chrome/130.0";
    useSubscriptions(({url}) => url, {downloadable: false});

    enabledRulesets = [];
    rulesetCalls = [];
    staticRuleCalls = [];
    dynamicRuleCalls = [];
    // eslint-disable-next-line no-undef
    global.dynamicRulesDisabledFor = dynamicRuleCalls;
    failingRulesetIds = [];
    env.browser.runtime.manifest.declarative_net_request.rule_resources =
      recommended.map(({id}) => ({id}));
    Object.assign(env.browser.declarativeNetRequest, {
      getEnabledRulesets: () => Promise.resolve([...enabledRulesets]),
      getDisabledRuleIds: () => Promise.resolve([]),
      updateStaticRules({rulesetId}) {
        staticRuleCalls.push(rulesetId);
        return Promise.resolve();
      },
      updateEnabledRulesets({enableRulesetIds, disableRulesetIds}) {
        rulesetCalls.push({enableRulesetIds, disableRulesetIds});
        if (enableRulesetIds.some(id => failingRulesetIds.includes(id))) {
          return Promise.reject(new Error(DNR_ERROR));
        }
        enabledRulesets = enabledRulesets
          .filter(id => !disableRulesetIds.includes(id))
          .concat(enableRulesetIds);
        return Promise.resolve();
      }
    });
  });

  function subscribe({url, id}, {disabled = false} = {}) {
    const subscription = subscriptionsByURL.get(url);
    subscription.disabled = disabled;
    // eslint-disable-next-line no-undef
    global.filterStorageSubscriptions.push(subscription);
    if (!disabled && id) {
      enabledRulesets.push(id);
    }
  }

  function getSubscriptionStates() {
    // eslint-disable-next-line no-undef
    return global.filterStorageSubscriptions.map(
      ({url, disabled}) => [url, disabled ? "disabled" : "enabled"]
    );
  }

  it("replaces an enabled combined list with EasyList and the language list", async function() {
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "enabled"]
    ]);
    expect(enabledRulesets).toEqual([subEasylistLive.id, germany.id]);
    expect(await getLedger()).toEqual({
      [germanyPlusEasylist.url]: entry("removed", "migration"),
      [subEasylistLive.url]: entry("enabled", "migration"),
      [germany.url]: entry("enabled", "migration")
    });
  });

  it("turns the ruleset of the combined list off before the others on", async function() {
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(rulesetCalls).toEqual([
      {enableRulesetIds: [], disableRulesetIds: [germanyPlusEasylist.id]},
      {enableRulesetIds: [subEasylistLive.id], disableRulesetIds: []},
      {enableRulesetIds: [germany.id], disableRulesetIds: []}
    ]);
  });

  it("resets what diff updates changed in the combined list once it's replaced", async function() {
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(staticRuleCalls).toContain(germanyPlusEasylist.id);
    expect(dynamicRuleCalls).toContain(germanyPlusEasylist.id);
  });

  it("keeps the lists of a disabled combined list disabled", async function() {
    subscribe(germanyPlusEasylist, {disabled: true});

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "disabled"],
      [germany.url, "disabled"]
    ]);
    expect(enabledRulesets).toEqual([]);
    expect(await getLedger()).toEqual({
      [germanyPlusEasylist.url]: entry("removed", "migration"),
      [subEasylistLive.url]: entry("disabled", "migration"),
      [germany.url]: entry("disabled", "migration")
    });
  });

  it("only turns on the lists of the enabled combined list", async function() {
    subscribe(germanyPlusEasylist, {disabled: true});
    subscribe(arabicPlus);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "disabled"],
      [listeFR.url, "enabled"],
      [listeAR.url, "enabled"]
    ]);
    expect([...enabledRulesets].sort())
      .toEqual([subEasylistLive.id, listeFR.id, listeAR.id].sort());
  });

  it("replaces the Arabic combined list with all three lists", async function() {
    subscribe(arabicPlus);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [listeFR.url, "enabled"],
      [listeAR.url, "enabled"]
    ]);
  });

  it("leaves an EasyList alone that was already enabled", async function() {
    subscribe(subEasylistLive);
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "enabled"]
    ]);
    expect(await getLedger()).toEqual({
      [germanyPlusEasylist.url]: entry("removed", "migration"),
      [germany.url]: entry("enabled", "migration")
    });
  });

  it("enables a disabled EasyList that an enabled combined list had on", async function() {
    subscribe(subEasylistLive, {disabled: true});
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "enabled"]
    ]);
    expect(enabledRulesets).toEqual([subEasylistLive.id, germany.id]);
    expect(await getLedger()).toEqual({
      [germanyPlusEasylist.url]: entry("removed", "migration"),
      [subEasylistLive.url]: entry("enabled", "migration"),
      [germany.url]: entry("enabled", "migration")
    });
  });

  it("enables a disabled language list that an enabled combined list had on", async function() {
    subscribe(germany, {disabled: true});
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [germany.url, "enabled"],
      [subEasylistLive.url, "enabled"]
    ]);
    expect(await getLedger()).toEqual({
      [germanyPlusEasylist.url]: entry("removed", "migration"),
      [subEasylistLive.url]: entry("enabled", "migration"),
      [germany.url]: entry("enabled", "migration")
    });
  });

  it("keeps the bundled filters of a disabled EasyList that it enables", async function() {
    const easylist = subscriptionsByURL.get(subEasylistLive.url);
    easylist.filterCount = 1;
    subscribe(subEasylistLive, {disabled: true});
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "enabled"]
    ]);
    expect(easylist.filterCount).toBe(1);
  });

  it("leaves a disabled EasyList disabled for a disabled combined list", async function() {
    subscribe(subEasylistLive, {disabled: true});
    subscribe(germanyPlusEasylist, {disabled: true});

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "disabled"],
      [germany.url, "disabled"]
    ]);
    expect(await getLedger()).toEqual({
      [germanyPlusEasylist.url]: entry("removed", "migration"),
      [germany.url]: entry("disabled", "migration")
    });
  });

  it("keeps a combined list whose lists aren't all bundled", async function() {
    env.setRecommendations(recommended.filter(({id}) => id != germany.id));
    subscribe(germanyPlusEasylist);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual(
      [[germanyPlusEasylist.url, "enabled"]]
    );
    expect(await getLedger()).toEqual({});
  });

  it("leaves a list alone that includes others but isn't a combined language list", async function() {
    subscribe(distractionControl);

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates())
      .toEqual([[distractionControl.url, "enabled"]]);
  });

  it("skips a combined list that was removed in the meantime", async function() {
    subscribe(germanyPlusEasylist);
    subscribe(arabicPlus);
    const {declarativeNetRequest} = env.browser;
    const {updateEnabledRulesets} = declarativeNetRequest;
    declarativeNetRequest.updateEnabledRulesets = options => {
      // eslint-disable-next-line no-undef
      global.filterStorageSubscriptions = global.filterStorageSubscriptions
        .filter(({url}) => url != arabicPlus.url);
      return updateEnabledRulesets(options);
    };

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "enabled"]
    ]);
  });

  it("doesn't fail if the combined list goes away while it's replaced", async function() {
    subscribe(germanyPlusEasylist);
    const {declarativeNetRequest} = env.browser;
    const {updateEnabledRulesets} = declarativeNetRequest;
    declarativeNetRequest.updateEnabledRulesets = options => {
      if (options.enableRulesetIds.includes(germany.id)) {
        // eslint-disable-next-line no-undef
        global.filterStorageSubscriptions = global.filterStorageSubscriptions
          .filter(({url}) => url != germanyPlusEasylist.url);
      }
      return updateEnabledRulesets(options);
    };

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [germany.url, "enabled"]
    ]);
  });

  it("leaves the lists that an enabled combined list turned on alone for a disabled one", async function() {
    subscribe(arabicPlus);
    subscribe(germanyPlusEasylist, {disabled: true});

    await migrateToLanguageOnlyFilterLists(true);

    expect(getSubscriptionStates()).toEqual([
      [subEasylistLive.url, "enabled"],
      [listeFR.url, "enabled"],
      [listeAR.url, "enabled"],
      [germany.url, "disabled"]
    ]);
  });


  describe("when the ruleset of a list can't be enabled", function() {
    it("keeps the combined list and its ruleset, and replaces the others", async function() {
      subscribe(germanyPlusEasylist);
      subscribe(arabicPlus);
      failingRulesetIds = [listeAR.id];

      await expect(migrateToLanguageOnlyFilterLists(true))
        .rejects.toThrow(DNR_ERROR);

      expect(getSubscriptionStates()).toEqual(expect.arrayContaining([
        [arabicPlus.url, "enabled"],
        [subEasylistLive.url, "enabled"],
        [germany.url, "enabled"]
      ]));
      expect(getSubscriptionStates()).not.toContainEqual(
        [germanyPlusEasylist.url, "enabled"]
      );
      expect(enabledRulesets).toEqual(expect.arrayContaining(
        [arabicPlus.id, subEasylistLive.id, germany.id]
      ));
      expect(await getLedger()).not.toHaveProperty([arabicPlus.url]);
    });

    it("keeps the combined list on later runs while it still can't", async function() {
      subscribe(germanyPlusEasylist);
      failingRulesetIds = [germany.id];
      await expect(migrateToLanguageOnlyFilterLists(true)).rejects.toThrow();

      await expect(migrateToLanguageOnlyFilterLists(true))
        .rejects.toThrow(DNR_ERROR);

      expect(getSubscriptionStates())
        .toContainEqual([germanyPlusEasylist.url, "enabled"]);
      expect(enabledRulesets).toContain(germanyPlusEasylist.id);
    });

    it("keeps what diff updates changed in the combined list", async function() {
      subscribe(germanyPlusEasylist);
      failingRulesetIds = [germany.id];

      await expect(migrateToLanguageOnlyFilterLists(true)).rejects.toThrow();

      expect(staticRuleCalls).not.toContain(germanyPlusEasylist.id);
      expect(dynamicRuleCalls).not.toContain(germanyPlusEasylist.id);
    });

    it("rejects with the list's error also if turning the rulesets back on fails", async function() {
      subscribe(germanyPlusEasylist);
      failingRulesetIds = [germany.id];
      const {declarativeNetRequest} = env.browser;
      const {updateEnabledRulesets} = declarativeNetRequest;
      declarativeNetRequest.updateEnabledRulesets = async options => {
        try {
          return await updateEnabledRulesets(options);
        }
        catch (e) {
          declarativeNetRequest.getEnabledRulesets =
            () => Promise.reject(new Error("Unavailable"));
          throw e;
        }
      };

      await expect(migrateToLanguageOnlyFilterLists(true))
        .rejects.toThrow(DNR_ERROR);
    });

    it("replaces the combined list on a later run once it can", async function() {
      subscribe(germanyPlusEasylist);
      failingRulesetIds = [germany.id];
      await expect(migrateToLanguageOnlyFilterLists(true)).rejects.toThrow();
      failingRulesetIds = [];

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [subEasylistLive.url, "enabled"],
        [germany.url, "enabled"]
      ]);
      expect([...enabledRulesets].sort())
        .toEqual([subEasylistLive.id, germany.id].sort());
    });

    it("keeps the lists of a disabled combined list disabled", async function() {
      subscribe(germanyPlusEasylist, {disabled: true});
      failingRulesetIds = [subEasylistLive.id];

      await expect(migrateToLanguageOnlyFilterLists(true))
        .rejects.toThrow(DNR_ERROR);

      expect(getSubscriptionStates()).toContainEqual(
        [subEasylistLive.url, "disabled"]
      );
    });

    it("saves the lists of a disabled combined list disabled before turning on their rulesets", async function() {
      subscribe(germanyPlusEasylist, {disabled: true});
      const {declarativeNetRequest} = env.browser;
      const {updateEnabledRulesets} = declarativeNetRequest;
      let stop;
      const stopped = new Promise(resolve => {
        stop = resolve;
      });
      // Like a service worker that is stopped while add() turns a ruleset on
      declarativeNetRequest.updateEnabledRulesets = options => {
        if (options.enableRulesetIds.includes(subEasylistLive.id)) {
          stop();
          return new Promise(() => {});
        }
        return updateEnabledRulesets(options);
      };

      migrateToLanguageOnlyFilterLists(true);
      await stopped;

      expect(getSubscriptionStates())
        .toContainEqual([subEasylistLive.url, "disabled"]);
      expect(await getLedger()).toEqual(expect.objectContaining({
        [subEasylistLive.url]: entry("disabled", "migration")
      }));
    });

    it("keeps a combined list that can't be removed, and removes it on a later run", async function() {
      subscribe(germanyPlusEasylist);
      const {declarativeNetRequest} = env.browser;
      const {updateStaticRules} = declarativeNetRequest;
      // Removing a list resets the changes diff updates made to its ruleset
      declarativeNetRequest.updateStaticRules = options => (
        options.rulesetId == germanyPlusEasylist.id ?
          Promise.reject(new Error("Unavailable")) :
          updateStaticRules(options)
      );

      await expect(migrateToLanguageOnlyFilterLists(true))
        .rejects.toThrow("Unavailable");
      expect(getSubscriptionStates())
        .toContainEqual([germanyPlusEasylist.url, "enabled"]);
      expect(enabledRulesets).toContain(germanyPlusEasylist.id);

      declarativeNetRequest.updateStaticRules = updateStaticRules;
      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [subEasylistLive.url, "enabled"],
        [germany.url, "enabled"]
      ]);
    });

    it("rejects with the list's error also if disabling it fails", async function() {
      subscribe(germanyPlusEasylist, {disabled: true});
      failingRulesetIds = [subEasylistLive.id];
      const {declarativeNetRequest} = env.browser;
      const {updateEnabledRulesets} = declarativeNetRequest;
      declarativeNetRequest.updateEnabledRulesets = async options => {
        try {
          return await updateEnabledRulesets(options);
        }
        finally {
          // Only adding the list fails, turning the rulesets back on works
          failingRulesetIds = [];
        }
      };
      declarativeNetRequest.updateStaticRules =
        () => Promise.reject(new Error("Unavailable"));

      await expect(migrateToLanguageOnlyFilterLists(true))
        .rejects.toThrow(DNR_ERROR);
    });
  });

  describe("on Manifest V2", function() {
    const germanyPlusURL = mv2URLOf(germanyPlusEasylist);
    const easylistURL = mv2URLOf(subEasylistLive);
    const germanyURL = mv2URLOf(germany);

    beforeEach(function() {
      delete env.browser.declarativeNetRequest;
      useSubscriptions(mv2URLOf, {downloadable: true, filterCount: 0});
    });

    function subscribeMv2(recommendation, options) {
      subscribe({url: mv2URLOf(recommendation)}, options);
    }

    function finishDownload(url) {
      subscriptionsByURL.get(url).filterCount = 1;
    }

    it("adds the lists and keeps the combined list until they are downloaded", async function() {
      subscribeMv2(germanyPlusEasylist);

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [germanyPlusURL, "enabled"],
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
      expect(await getLedger()).toEqual({
        [easylistURL]: entry("enabled", "migration"),
        [germanyURL]: entry("enabled", "migration")
      });
    });

    it("keeps the combined list while one of the lists isn't downloaded", async function() {
      // Like on the next start after a run that added them
      subscribeMv2(germanyPlusEasylist);
      subscribeMv2(subEasylistLive);
      subscribeMv2(germany);
      finishDownload(easylistURL);

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toContainEqual(
        [germanyPlusURL, "enabled"]
      );
    });

    it("removes the combined list right away once the lists are downloaded", async function() {
      // Like on the next start after a run that added them
      subscribeMv2(germanyPlusEasylist);
      subscribeMv2(subEasylistLive);
      subscribeMv2(germany);
      finishDownload(easylistURL);
      finishDownload(germanyURL);

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
      expect(await getLedger()).toEqual({
        [germanyPlusURL]: entry("removed", "migration")
      });
    });

    it("removes the combined list when the last list finishes downloading", async function() {
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;

      finishDownload(easylistURL);
      filterNotifier.emit("subscription.updated");
      expect(getSubscriptionStates())
        .toContainEqual([germanyPlusURL, "enabled"]);

      finishDownload(germanyURL);
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
      expect(await getLedger()).toEqual(expect.objectContaining({
        [germanyPlusURL]: entry("removed", "migration")
      }));
    });

    it("doesn't wait for a list that was removed while it was downloaded", async function() {
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;

      finishDownload(easylistURL);
      // eslint-disable-next-line no-undef
      global.filterStorageSubscriptions = global.filterStorageSubscriptions
        .filter(({url}) => url != germanyURL);
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(getSubscriptionStates()).toEqual([[easylistURL, "enabled"]]);
    });

    it("doesn't wait for a list that was disabled while it was downloaded", async function() {
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;

      finishDownload(easylistURL);
      subscriptionsByURL.get(germanyURL).disabled = true;
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "disabled"]
      ]);
    });

    it("doesn't fail if the user removes the combined list while it waits", async function() {
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;
      // eslint-disable-next-line no-undef
      global.reportedErrors = [];

      // eslint-disable-next-line no-undef
      global.filterStorageSubscriptions = global.filterStorageSubscriptions
        .filter(({url}) => url != germanyPlusURL);
      finishDownload(easylistURL);
      finishDownload(germanyURL);
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));

      // eslint-disable-next-line no-undef
      expect(global.reportedErrors).toEqual([]);
      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
    });

    it("leaves a combined list that waits for downloads to that wait", async function() {
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);
      subscriptionsByURL.get(germanyURL).disabled = true;

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [germanyPlusURL, "enabled"],
        [easylistURL, "enabled"],
        [germanyURL, "disabled"]
      ]);
    });

    it("waits for the downloads once, however often it's retried", async function() {
      subscribeMv2(germanyPlusEasylist);
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;
      const {on} = filterNotifier;
      const listenedTo = [];
      filterNotifier.on = (name, listener) => {
        listenedTo.push(name);
        on(name, listener);
      };

      await migrateToLanguageOnlyFilterLists(true);
      await migrateToLanguageOnlyFilterLists(true);

      expect(listenedTo).toEqual(["subscription.updated"]);
    });

    it("waits again for a combined list that was added back", async function() {
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);
      finishDownload(easylistURL);
      finishDownload(germanyURL);
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));
      subscriptionsByURL.get(germanyURL).filterCount = 0;
      subscribeMv2(germanyPlusEasylist);
      await migrateToLanguageOnlyFilterLists(true);

      finishDownload(germanyURL);
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
    });

    it("enables a disabled EasyList and waits for it to be downloaded again", async function() {
      // eslint-disable-next-line no-undef
      const {filterNotifier} = global;
      subscribeMv2(subEasylistLive, {disabled: true});
      subscribeMv2(germanyPlusEasylist);
      // It kept the filters it had when it was disabled
      finishDownload(easylistURL);
      finishDownload(germanyURL);

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyPlusURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
      expect(subscriptionsByURL.get(easylistURL).filterCount).toBe(0);

      finishDownload(easylistURL);
      filterNotifier.emit("subscription.updated");
      await new Promise(resolve => setTimeout(resolve, 0));

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
    });

    it("keeps the filters of an EasyList that was already enabled", async function() {
      subscribeMv2(subEasylistLive);
      subscribeMv2(germanyPlusEasylist);
      finishDownload(easylistURL);
      finishDownload(germanyURL);

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "enabled"],
        [germanyURL, "enabled"]
      ]);
      expect(subscriptionsByURL.get(easylistURL).filterCount).toBe(1);
    });

    it("replaces a disabled combined list without waiting for downloads", async function() {
      subscribeMv2(germanyPlusEasylist, {disabled: true});

      await migrateToLanguageOnlyFilterLists(true);

      expect(getSubscriptionStates()).toEqual([
        [easylistURL, "disabled"],
        [germanyURL, "disabled"]
      ]);
      expect(await getLedger()).toEqual({
        [germanyPlusURL]: entry("removed", "migration"),
        [easylistURL]: entry("disabled", "migration"),
        [germanyURL]: entry("disabled", "migration")
      });
    });
  });

  describe("switching the installation over", function() {
    beforeEach(function() {
      prefs.language_only_filter_lists = null;
    });

    function subscribeToBundledList() {
      // eslint-disable-next-line no-undef
      const {CountableSubscription} = global.subscriptionClasses;
      // eslint-disable-next-line no-undef
      global.filterStorageSubscriptions.push(new CountableSubscription());
    }

    afterEach(function() {
      // eslint-disable-next-line no-undef
      delete global.filterStorageFirstRun;
    });

    it("records the migration as the reason for language-only lists", async function() {
      subscribeToBundledList();

      await migrateToLanguageOnlyFilterLists(true);

      expect(prefs.language_only_filter_lists).toBe("migration");
    });

    it("records it even if a combined list can't be replaced", async function() {
      subscribeToBundledList();
      subscribe(germanyPlusEasylist);
      failingRulesetIds = [germany.id];

      await expect(migrateToLanguageOnlyFilterLists(true)).rejects.toThrow();

      expect(prefs.language_only_filter_lists).toBe("migration");
    });

    it("keeps the reason of an installation that already uses them", async function() {
      prefs.language_only_filter_lists = "default";
      subscribeToBundledList();
      subscribe(germanyPlusEasylist);

      await migrateToLanguageOnlyFilterLists(true);

      expect(prefs.language_only_filter_lists).toBe("default");
      expect(getSubscriptionStates())
        .not.toContainEqual([germanyPlusEasylist.url, "enabled"]);
    });

    it("leaves an installation without subscriptions to addDefaults()", async function() {
      await migrateToLanguageOnlyFilterLists(true);

      expect(prefs.language_only_filter_lists).toBeNull();
    });

    it("leaves a new installation to addDefaults(), even if it got filters first", async function() {
      // eslint-disable-next-line no-undef
      global.filterStorageFirstRun = true;
      subscribeToBundledList();
      subscribe(germanyPlusEasylist);

      await migrateToLanguageOnlyFilterLists(true);

      expect(prefs.language_only_filter_lists).toBeNull();
      expect(getSubscriptionStates())
        .toContainEqual([germanyPlusEasylist.url, "enabled"]);
      expect(await getLedger()).toEqual({});
    });

    it("doesn't take a preference that isn't loaded as switched over", async function() {
      delete prefs.language_only_filter_lists;
      subscribeToBundledList();

      await migrateToLanguageOnlyFilterLists(true);

      expect(prefs.language_only_filter_lists).toBe("migration");
    });

    it("changes nothing while the migration is turned off", async function() {
      for (const reason of [null, "default", "recovery", "migration"]) {
        prefs.language_only_filter_lists = reason;
        env.setFilterStorageSubscriptions([]);
        subscribeToBundledList();
        subscribe(germanyPlusEasylist);

        await migrateToLanguageOnlyFilterLists(false);

        expect(prefs.language_only_filter_lists).toBe(reason);
        expect(getSubscriptionStates())
          .toContainEqual([germanyPlusEasylist.url, "enabled"]);
        expect(await getLedger()).toEqual({});
      }
    });
  });
});
