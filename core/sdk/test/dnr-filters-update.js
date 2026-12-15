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

import browser from "webextension-polyfill";
import expect from "expect";
import {v4 as uuidv4} from "uuid";
import {DnrMapper} from "#adblockpluscore/lib/dnr/mapper.js";
import {EWE, clearTestEvents, expectTestEvents, getTestEvents} from "./messaging.js";
import {TEST_PAGES_URL, TEST_ADMIN_PAGES_URL} from "@eyeo/test-utils/sdk-urls";
import {Page, setEndpointResponse, shouldBeLoaded, setMinTimeout,
        expectElemHideVisible, expectElemHideHidden, syncSubHasLastFilter,
        syncSubHasNoLastFilter, waitForSubscriptionToBeSynchronized,
        clearRequestLogs, getRequestLogs, clearEndpointResponse,
        waitForSubscriptionToFailToUpdate, fetchFilterText}
  from "./utils.js";
import {subEasylistLocal, subTestCustom1, subTestUpdatable1,
        subAcceptableAdsLocal} from "./fixtures/subscriptions.js";
import {wait} from "./polling.js";
import {isFuzzingServiceWorker, suspendServiceWorker} from "./mocha/mocha-runner.js";
import {SPECIFIC_ALLOW_ALL_PRIORITY} from "#adblockpluscore/lib/dnr/rules.js";

const DYNAMIC_FILTER = "||b5gxiibirp.invalid^";
const DYNAMIC_FILTER2 = "||ttle10x9w7.invalid^";
const DYNAMIC_FILTER3 = "||ma50byuiyppz.invalid^";
const STATIC_FILTER_TO_DISABLE = "||kiihsbhe.invalid^";

const EMPTY_UPDATE = {
  added: [],
  removed: []
};

const EMPTY_DIFF_UPDATE = JSON.stringify({
  filters: {
    add: [],
    remove: []
  }
});

const UPDATES = {
  added: [
    "||qkq0b8rl0qa6.invalid^",
    "||aktc734q.invalid^",
    "||zjllt.invalid^",
    "||742y5g6ud9xk.invalid^"
  ],
  removed: [
    "||qd82zmh.invalid^",
    STATIC_FILTER_TO_DISABLE
  ]
};

const UPDATES2 = {
  added: [
    ...UPDATES.added,
    DYNAMIC_FILTER
  ],
  removed: [
    ...UPDATES.removed,
    "||apsj51qbzgh.invalid^"
  ]
};

const UPDATES3 = {
  added: [
    ...UPDATES2.added
  ],
  removed: [
    ...UPDATES2.removed
  ].filter(text => text != STATIC_FILTER_TO_DISABLE)
};

const UPDATES4 = {
  added: [
    ...UPDATES3.added,
    "1u2pp.invalid##.ads",
    DYNAMIC_FILTER2
  ],
  removed: [
    ...UPDATES3.removed
  ]
};

const UPDATES5 = {
  added: [
    ...UPDATES4.added,
    STATIC_FILTER_TO_DISABLE
  ],
  removed: [
    ...UPDATES4.removed,
    "###elem-hide"
  ]
};

function generateBlockingFilterTexts() {
  let filters = [];
  for (let i = 0; i < 20; i++) {
    filters.push(uuidv4());
  }
  return filters;
}

describe("DNR filters update [mv3-only]", function() {
  async function checkRulesAreDisabled(rulesetId, ruleIds) {
    let disabled = await browser.declarativeNetRequest.getDisabledRuleIds(
      {rulesetId}
    );
    expect(disabled).toEqual(expect.arrayContaining(
      ruleIds
    ));
  }

  async function checkRulesAreNotDisabled(rulesetId, ruleIds) {
    let disabled = await browser.declarativeNetRequest.getDisabledRuleIds(
      {rulesetId}
    );
    expect(disabled).toEqual(expect.not.arrayContaining(
      ruleIds
    ));
  }

  // Check the dynamic rule count. It will check consistency with the
  // content of the dynamicFilters.
  async function checkDynamicRuleCount(count) {
    let dynamicRules = await EWE.testing.getDynamicRules();
    expect(dynamicRules.length).toEqual(count);

    // We count the number of rules in the dynamicFilters and compare that.
    let dynamicFilterRuleCount = 0;
    (await EWE.testing.getDynamicFilters()).forEach(dynamicFilter => {
      dynamicFilterRuleCount += dynamicFilter[1].ruleIds.length;
    });
    expect(dynamicFilterRuleCount).toEqual(count);
  }

  async function getDynamicFilter(text) {
    let dynFilters = new Map(await EWE.testing.getDynamicFilters());
    return dynFilters.get(text);
  }

  // Compare two sets of dynamic filters (as returned by
  // `EWE.testing.getDynamicFilters()`). But since the ruleIds can be
  // different, we take this into account.
  function areDynamicFiltersEquivalent(dynFilters1, dynFilters2) {
    expect(dynFilters1.length).toBe(dynFilters2.length);

    let map2 = new Map(dynFilters2);
    for (let [text, detail] of dynFilters1) {
      let detail2 = map2.get(text);
      expect(detail2);
      expect(detail.enabled).toBe(detail2.enabled);
      expect(detail.metadata).toStrictEqual(detail2.metadata);
      // Rule IDs will change, but we should have the same number.
      expect(detail.ruleIds.length).toBe(detail2.ruleIds.length);
      expect(detail.subscriptionIds).toStrictEqual(detail2.subscriptionIds);
      map2.delete(text);
    }

    expect(map2.size).toBe(0);
    return true;
  }

  // Check that a specific state of for subscription `id` has been
  // saved.
  async function checkFilterEngineFiltersUpdated(sub, update) {
    let expectedFilterTexts = await fetchFilterText(sub.url);
    for (let added of update.added) {
      expectedFilterTexts.push(added);
    }
    for (let removed of update.removed) {
      let i = expectedFilterTexts.findIndex(
        filterText => filterText == removed
      );
      expect(i).toBeGreaterThanOrEqual(0);
      expectedFilterTexts.splice(i, 1);
    }

    let filters = await EWE.subscriptions.getFilters(sub.url);

    // Some comment filters are metadata which is extracted, and some are left
    // as comment filters. To simplify these tests, we just ignore all comment
    // filters.
    let actualFilterText = filters.map(filter => filter.text)
        .filter(filterText => filterText.length > 0 && filterText[0] != "!");

    expect(actualFilterText)
      .toBeArrayContainingExactly(expectedFilterTexts);
  }

  beforeEach(async function() {
    await clearRequestLogs();
    await setEndpointResponse(subTestUpdatable1.diff_url, EMPTY_DIFF_UPDATE);
    await EWE.testing.clearIsDnrSubscriptionUpdating();

    // Ensure it is enabled.
    await EWE.subscriptions.add(subTestUpdatable1.url);

    await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
  });

  it("Updates subscriptions [fuzz]", async function() {
    let mapper = new DnrMapper(async() =>
      await EWE.testing.getSubscriptionRulesetMap(subTestUpdatable1.id)
    );
    await mapper.load();

    // The case of the first update.
    // Will add 4 new dynamic rules, and disable 2 static rules.
    let dynamicRules = await browser.declarativeNetRequest.getDynamicRules();
    expect(dynamicRules.length).toEqual(0);
    let ids = UPDATES.removed.flatMap(text => mapper.get(text));
    expect(ids.length).toEqual(2);
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES);
    await checkRulesAreDisabled(subTestUpdatable1.id, ids);
    // Check that 4 dynamic rules have been added.
    let added = await browser.declarativeNetRequest.getDynamicRules();
    expect(added.length).toEqual(4);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES);

    // Check that these are not reported as user filter.
    let userFilters = await EWE.filters.getUserFilters();
    expect(userFilters.length).toEqual(0);

    // The update disables one more static rule, and add DYNAMIC_FILTER
    ids = UPDATES2.removed.flatMap(text => mapper.get(text));
    expect(ids.length).toEqual(3);
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES2);
    await checkRulesAreDisabled(subTestUpdatable1.id, ids);
    // Check that we have 5 dynamic rules.
    added = await browser.declarativeNetRequest.getDynamicRules();
    expect(added.length).toEqual(5);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES2);

    // The case of the update reenabling a previously disabled static
    // rule STATIC_FILTER_TO_DISABLE
    ids = mapper.get(STATIC_FILTER_TO_DISABLE);
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES3);
    await checkRulesAreNotDisabled(subTestUpdatable1.id, ids);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES3);

    // Add a user dynamic filter. This will be used to check overlaps with
    // subscription. This is DYNAMIC_FILTER2
    await EWE.filters.add([DYNAMIC_FILTER2]);
    await checkDynamicRuleCount(6);
    // Still the same update state
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES3);

    userFilters = await EWE.filters.getUserFilters();
    expect(userFilters.length).toEqual(1);

    // Update that also bring rule DYNAMIC_FILTER2
    let dynFilter = await getDynamicFilter(DYNAMIC_FILTER2);
    expect(dynFilter.subscriptionIds.indexOf(subTestUpdatable1.id))
      .toEqual(-1);
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES4);
    await checkDynamicRuleCount(6);
    let dynFilter2 = await getDynamicFilter(DYNAMIC_FILTER2);
    expect(dynFilter2.subscriptionIds.indexOf(subTestUpdatable1.id))
      .not.toEqual(-1);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES4);

    // Revert the update so that DYNAMIC_FILTER2 is no longer part of
    // this but is still present.
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES3);
    await checkDynamicRuleCount(6);
    dynFilter2 = await getDynamicFilter(DYNAMIC_FILTER2);
    expect(dynFilter).toEqual(dynFilter2);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES3);

    // This update will try to enable a static rules that is enabled.
    // It should not change the dynamic rules.

    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES5);
    await checkDynamicRuleCount(6);

    let dynFilter3 = await getDynamicFilter(STATIC_FILTER_TO_DISABLE);
    expect(dynFilter3).toBeUndefined();
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES5);

    // Empty update: no disabled rules, no dynamic rules.
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, EMPTY_UPDATE);
    let disabled = await browser.declarativeNetRequest.getDisabledRuleIds(
      {rulesetId: subTestUpdatable1.id}
    );
    expect(disabled.length).toBe(0);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, EMPTY_UPDATE);

    // DYNAMIC_FILTER2 is the last one left.
    await checkDynamicRuleCount(1);
  });

  async function hasFilterInSubscription(url, text) {
    let subscriptions = await EWE.subscriptions.getForFilter(text);
    let subscription = subscriptions.find(sub => sub.url == url);
    return !!subscription;
  }

  it("does update the filterStorage", async function() {
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES4);
    await checkDynamicRuleCount(6);
    let dynFilter = await getDynamicFilter(DYNAMIC_FILTER2);
    expect(dynFilter.subscriptionIds.indexOf(subTestUpdatable1.id))
      .not.toEqual(-1);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES4);

    expect(await hasFilterInSubscription(
      subTestUpdatable1.url, "###elem-hide")).toBe(true);
    expect(await hasFilterInSubscription(
      subTestUpdatable1.url, DYNAMIC_FILTER2)).toBe(true);
    expect(await hasFilterInSubscription(
      subTestUpdatable1.url, "1u2pp.invalid##.ads")).toBe(true);

    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES5);
    await checkDynamicRuleCount(6);

    let dynFilter2 = await getDynamicFilter(STATIC_FILTER_TO_DISABLE);
    expect(dynFilter2).toBeUndefined();
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES5);
    // This filter is removed in that update
    expect(await hasFilterInSubscription(
      subTestUpdatable1.url, "###elem-hide")).toBe(false);
  });

  it("does not add dynamic rules when not added", async function() {
    await EWE.subscriptions.remove(subTestUpdatable1.url);

    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES4);
    await checkDynamicRuleCount(0);
  });

  it("does not add dynamic rules when not enabled", async function() {
    await EWE.subscriptions.disable(subTestUpdatable1.url);
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES4);
    await checkDynamicRuleCount(0);
  });

  it("removes dynamic rules when removed", async function() {
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES4);
    await checkDynamicRuleCount(6);

    // If we remove the subscription all the dynamic rules should be removed
    await EWE.subscriptions.remove(subTestUpdatable1.url);
    await checkDynamicRuleCount(0);
  });

  it("removes dynamic rules that a diff tied to a removed subscription on start", async function() {
    await EWE.subscriptions.add(subEasylistLocal.url);
    await waitForSubscriptionToBeSynchronized(subEasylistLocal.url);
    const shared = {added: [DYNAMIC_FILTER], removed: []};
    await EWE.testing._dnrDiffSubscriptionUpdate(subTestUpdatable1.url, {
      added: [DYNAMIC_FILTER, DYNAMIC_FILTER2], removed: []
    });
    await EWE.subscriptions.remove(subEasylistLocal.url);
    await EWE.testing._dnrDiffSubscriptionUpdate(subEasylistLocal.url, shared);
    // The filter stays for the removed subscription once the other drops it
    await EWE.testing._dnrDiffSubscriptionUpdate(subTestUpdatable1.url, {
      added: [DYNAMIC_FILTER2], removed: []
    });
    expect((await getDynamicFilter(DYNAMIC_FILTER)).subscriptionIds)
      .toEqual([subEasylistLocal.id]);

    await suspendServiceWorker(this);

    await wait(async() => !await getDynamicFilter(DYNAMIC_FILTER), 5000,
               "The filter of the removed subscription wasn't removed");
    expect((await getDynamicFilter(DYNAMIC_FILTER2)).subscriptionIds)
      .toEqual([subTestUpdatable1.id]);
    await checkDynamicRuleCount(1);
  });

  it("removes dynamic rules when disabled", async function() {
    await EWE.testing._dnrDiffSubscriptionUpdate(
      subTestUpdatable1.url, UPDATES4);
    await checkDynamicRuleCount(6);

    // If we disable the subscription all the dynamic rules should be removed
    await EWE.subscriptions.disable(subTestUpdatable1.url);
    await checkDynamicRuleCount(0);
  });

  it("keeps the subscriptions of a filter that is disabled and enabled again", async function() {
    await EWE.testing._dnrDiffSubscriptionUpdate(subTestUpdatable1.url, {
      added: [DYNAMIC_FILTER], removed: []
    });

    await EWE.filters.disable(DYNAMIC_FILTER);
    await EWE.filters.enable(DYNAMIC_FILTER);

    expect((await getDynamicFilter(DYNAMIC_FILTER)).subscriptionIds)
      .toEqual([subTestUpdatable1.id]);
    expect((await EWE.filters.getUserFilters()).map(filter => filter.text))
      .not.toContain(DYNAMIC_FILTER);

    await EWE.subscriptions.remove(subTestUpdatable1.url);
    await checkDynamicRuleCount(0);
  });

  it("keeps the subscriptions of a disabled user filter that is removed", async function() {
    await EWE.testing._dnrDiffSubscriptionUpdate(subTestUpdatable1.url, {
      added: [DYNAMIC_FILTER], removed: []
    });
    await EWE.filters.add(DYNAMIC_FILTER);

    await EWE.filters.disable(DYNAMIC_FILTER);
    await EWE.filters.remove(DYNAMIC_FILTER);

    expect(await getDynamicFilter(DYNAMIC_FILTER)).toEqual(
      expect.objectContaining({
        enabled: true,
        subscriptionIds: [subTestUpdatable1.id]
      })
    );
    expect((await EWE.filters.getUserFilters()).map(filter => filter.text))
      .not.toContain(DYNAMIC_FILTER);
    await checkDynamicRuleCount(1);
  });

  it("updates a subscription that has a filter stored without subscriptions", async function() {
    await EWE.testing._dnrDiffSubscriptionUpdate(subTestUpdatable1.url, {
      added: [DYNAMIC_FILTER], removed: []
    });

    await suspendServiceWorker(this);
    let storage = await browser.storage.local.get("abp:pref:dynamic_filters");
    let dynamicFiltersArray = storage["abp:pref:dynamic_filters"];
    delete dynamicFiltersArray.find(([text]) => text == DYNAMIC_FILTER)[1]
      .subscriptionIds;
    await browser.storage.local.set({
      "abp:pref:dynamic_filters": dynamicFiltersArray
    });

    await EWE.testing._dnrDiffSubscriptionUpdate(subTestUpdatable1.url, {
      added: [DYNAMIC_FILTER, DYNAMIC_FILTER2], removed: []
    });

    expect((await getDynamicFilter(DYNAMIC_FILTER)).subscriptionIds)
      .toEqual([null, subTestUpdatable1.id]);
    expect((await getDynamicFilter(DYNAMIC_FILTER2)).subscriptionIds)
      .toEqual([subTestUpdatable1.id]);
    await checkDynamicRuleCount(2);
  });

  it("restores dynamic rules when reenabled", async function() {
    await setEndpointResponse(subTestUpdatable1.diff_url,
                              JSON.stringify({filters: {
                                add: UPDATES4.added,
                                remove: UPDATES4.removed
                              }}));

    await EWE.subscriptions.sync(subTestUpdatable1.url);
    await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
    await checkDynamicRuleCount(6);

    await EWE.subscriptions.disable(subTestUpdatable1.url);
    await checkDynamicRuleCount(0);

    await EWE.subscriptions.enable(subTestUpdatable1.url);
    await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
    await checkDynamicRuleCount(6);
  });

  it("properly processes filter text when adding subscription ID to existing filter", async function() {
    // subTestUpdatable1 is already added in a beforeEach
    await EWE.subscriptions.add(subAcceptableAdsLocal.url);
    await waitForSubscriptionToBeSynchronized(subAcceptableAdsLocal.url);

    let filters = generateBlockingFilterTexts();

    let subs = [subAcceptableAdsLocal, subTestUpdatable1];

    await EWE.testing._dnrDiffSubscriptionUpdate(subs[1].url, {
      added: filters,
      removed: []
    });

    expect(await EWE.testing.getDynamicFilters()).toHaveLength(filters.length);

    for (let i = 0; i < 10; ++i) {
      await Promise.all([
        EWE.testing._dnrDiffSubscriptionUpdate(
          subs[0].url, {
            added: filters,
            removed: []
          }
        ),
        EWE.testing._dnrDiffSubscriptionUpdate(
          subs[1].url, {
            added: [],
            removed: []
          }
        )
      ]);

      let dynamicFilters = await EWE.testing.getDynamicFilters();

      let expectedEntries = filters.map(filterText =>
        [filterText, {
          enabled: true,
          metadata: {},
          ruleIds: [expect.any(Number)],
          subscriptionIds: [subs[0].id]
        }]);

      expect(dynamicFilters).toEqual(expectedEntries);

      subs.reverse();
    }
  });

  it("restores latest dynamic rules when reenabled if there are new dynamic rules", async function() {
    await setEndpointResponse(subTestUpdatable1.diff_url,
                              JSON.stringify({filters: {
                                add: UPDATES.added,
                                remove: UPDATES.removed
                              }}));

    await EWE.subscriptions.sync(subTestUpdatable1.url);
    await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
    await checkDynamicRuleCount(4);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES);

    await EWE.subscriptions.disable(subTestUpdatable1.url);
    await checkDynamicRuleCount(0);

    await setEndpointResponse(subTestUpdatable1.diff_url,
                              JSON.stringify({
                                filters: {
                                  add: UPDATES4.added,
                                  remove: UPDATES4.removed
                                }
                              }));

    await EWE.subscriptions.enable(subTestUpdatable1.url);
    await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
    await checkDynamicRuleCount(6);
    await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES4);
  });

  // Specific test cases for rollback.
  const UPDATES2A = {
    added: [
      ...UPDATES.added,
      DYNAMIC_FILTER3
    ],
    removed: [
      ...UPDATES2.removed
    ]
  };

  const UPDATES2B = {
    added: [
      ...UPDATES.added
    ],
    removed: [
      ...UPDATES2.removed
    ]
  };

  describe("Rollback updates", function() {
    afterEach(async function() {
      await EWE.testing.testSetDynamicRulesAvailable(0);
    });

    it("Rollback on maximum subscriptions after update", async function() {
      await EWE.testing.testSetDynamicRulesAvailable(5);

      await EWE.filters.add([DYNAMIC_FILTER]);
      await checkDynamicRuleCount(1);

      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, UPDATES);
      await checkDynamicRuleCount(5);
      await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES);

      // UPDATES2 will add DYNAMIC_FILTER, but it's already there.
      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, UPDATES2);
      await checkDynamicRuleCount(5);
      await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES2);
      let dynFilters = await EWE.testing.getDynamicFilters();

      {
        let map = new Map(dynFilters);
        let detail = map.get(DYNAMIC_FILTER);
        expect(detail);
        expect(detail.subscriptionIds.length).toBe(2);
      }

      await clearTestEvents("subscriptions.onChanged");
      // This update should fail
      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, UPDATES2A
      );

      const lastEvent = getTestEvents("subscriptions.onChanged").slice(-1);
      expect(lastEvent).toEqual(
        [
          [
            expect.objectContaining({
              url: subTestUpdatable1.url,
              downloadStatus: "synchronize_diff_too_many_filters"
            }),
            "downloadStatus"
          ]
        ]
      );

      await checkDynamicRuleCount(5);
      // The previous update state should have been kept
      await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES2);

      // Check that DYNAMIC_FILTER is still here
      let dynFilters2 = await EWE.testing.getDynamicFilters();

      {
        let map = new Map(dynFilters2);
        let detail = map.get(DYNAMIC_FILTER);
        expect(detail);
        expect(detail.subscriptionIds.length).toBe(2);
      }

      // `subscriptionIds` WILL be different.
      areDynamicFiltersEquivalent(dynFilters, dynFilters2);

      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, UPDATES2B);
      await checkDynamicRuleCount(5);
      dynFilters2 = await EWE.testing.getDynamicFilters();
      await checkFilterEngineFiltersUpdated(subTestUpdatable1, UPDATES2B);

      // Check that DYNAMIC_FILTERS has the proper subscriptions, ie NOT
      // just `null`
      let f2 = dynFilters2.find(element => element[0] == DYNAMIC_FILTER);
      expect(f2);
      expect(f2[1].subscriptionIds).toEqual(
        expect.not.arrayContaining([subTestUpdatable1.id])
      );
      expect(f2[1].subscriptionIds.length).toBe(1);
      expect(f2[1].subscriptionIds).toEqual(
        expect.arrayContaining([null])
      );
    });

    it("Rollback on maximum subscriptions with no updates", async function() {
      await EWE.testing.testSetDynamicRulesAvailable(3);

      await clearTestEvents("subscriptions.onChanged");
      // This update should fail
      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, UPDATES
      );

      const lastEvent = getTestEvents("subscriptions.onChanged").slice(-1);
      expect(lastEvent).toEqual(
        [
          [
            expect.objectContaining({
              url: subTestUpdatable1.url,
              downloadStatus: "synchronize_diff_too_many_filters"
            }),
            "downloadStatus"
          ]
        ]
      );

      await checkDynamicRuleCount(0);
      await checkFilterEngineFiltersUpdated(subTestUpdatable1, EMPTY_UPDATE);
    });
  });

  describe("Updates using the diffing mechanism", function() {
    setMinTimeout(this, isFuzzingServiceWorker() ? 30000 : 10000);

    const testDiffSubscriptionUrl = `${TEST_ADMIN_PAGES_URL}/updatable_subscription.txt`;
    const testDiffUrlEndpoint = "/updatable_subscription/diff.json";
    const testDiffUrl = TEST_ADMIN_PAGES_URL + testDiffUrlEndpoint;

    beforeEach(async function() {
      await EWE.subscriptions.remove(subTestUpdatable1.url);
      await EWE.testing.clearIsDnrSubscriptionUpdating();
      await clearTestEvents("subscriptions.onChanged");
    });

    it("creates a diff enabled subscription when adding one [mv3-only]", async function() {
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: ["###elem-hide-img-request"],
          remove: []
        }
      }));

      await EWE.subscriptions.add(testDiffSubscriptionUrl);

      let subs = await EWE.subscriptions.getSubscriptions();

      expect(subs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            diffURL: testDiffUrl,
            enabled: true,
            id: subTestUpdatable1.id,
            lastModified: "14 March 2023 00:06 UTC",
            url: testDiffSubscriptionUrl
          })
        ])
      );

      await EWE.subscriptions.sync(testDiffSubscriptionUrl);
      // There's a chance that this could get out of sync.

      await expectTestEvents(
        "subscriptions.onAdded",
        expect.arrayContaining([[
          expect.objectContaining({
            url: testDiffSubscriptionUrl,
            diffURL: testDiffUrl
          })
        ]])
      );
    });

    async function diffUpdateIsApplied(subscription, endpoint) {
      // start with empty diffs
      await setEndpointResponse(endpoint, EMPTY_DIFF_UPDATE);

      await EWE.subscriptions.add(subscription);
      await waitForSubscriptionToBeSynchronized(subscription);

      await shouldBeLoaded(
        "image.html",
        "image.png"
      );

      // new filters added to the diffs
      await setEndpointResponse(endpoint, JSON.stringify({
        filters: {
          add: ["image.png"],
          remove: []
        }
      }));
      await EWE.subscriptions.sync(subscription);

      await wait(async() => {
        let newDNRrules = await browser.declarativeNetRequest.getDynamicRules();
        if (newDNRrules.length > 0) {
          return true;
        }
      }, 4000, "Subscription was not synchronised properly.");

      // now we block the image
      await new Page("image.html").expectResource("image.png").toBeBlocked();
    }

    it("filters from diffs are not removed when removing the same user filter", async function() {
      await EWE.filters.add("image.png");

      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: ["image.png"],
          remove: []
        }
      }));

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      await new Page("image.html")
        .expectResource("image.png")
        .toBeBlocked();
      expect(await EWE.filters.getUserFilters())
        .toEqual([expect.objectContaining({text: "image.png"})]);

      await EWE.filters.remove("image.png");

      await new Page("image.html")
        .expectResource("image.png")
        .toBeBlocked();
      expect(await EWE.filters.getUserFilters()).toEqual([]);
    });

    it("applies and blocks with new request filters added in the diffs [mv3-only]", async function() {
      await diffUpdateIsApplied(testDiffSubscriptionUrl, testDiffUrlEndpoint);
    });

    it("applies and blocks with new content filters added in the diffs [mv3-only]", async function() {
      setMinTimeout(this, 30000);

      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl);

      const elemId = "diff-elem-item";
      await expectElemHideVisible({elemId});

      // add filter
      const filter = "###diff-elem-item";
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [filter],
          remove: []
        }
      }));

      await syncSubHasLastFilter(testDiffSubscriptionUrl, filter);

      await expectElemHideHidden({elemId, timeout: 10000});

      // remove filter
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [],
          remove: [filter]
        }
      }));

      await syncSubHasNoLastFilter(testDiffSubscriptionUrl, filter);

      await expectElemHideVisible({elemId});
    });

    it("Subscriptions with empty diffs still block with normal filters [mv3-only]", async function() {
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);

      await shouldBeLoaded(
        "image-from-subscription.html",
        "image-from-subscription.png",
        "Image from subscription did not load correctly even before of adding the subscription");

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();
    });

    it("doesnt apply filters removed by the diffs [mv3-only]", async function() {
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();

      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [],
          remove: ["/image-from-subscription.png^$image"]
        }
      }));
      await EWE.subscriptions.sync(testDiffSubscriptionUrl);
      await shouldBeLoaded(
        "image-from-subscription.html",
        "image-from-subscription.png"
      );
    });

    it("doesn't remove enabled user filters which conflict with subscription filters", async function() {
      setMinTimeout(this, 20000);

      let filter = "/image-from-custom-filter.png^$image";
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [filter],
          remove: []
        }
      }));

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      await EWE.filters.add([filter]);
      let userFilters = await EWE.filters.getUserFilters();
      expect(userFilters[0]).toMatchObject(
        {
          csp: null,
          enabled: true,
          selector: null,
          slow: false,
          text: "/image-from-custom-filter.png^$image",
          thirdParty: null,
          type: "blocking"
        }
      );
      await new Page("image-from-custom-filter.html")
        .expectResource("image-from-custom-filter.png")
        .toBeBlocked();

      // update reply on the server to remove filter
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [],
          remove: [filter]
        }
      }));

      await EWE.subscriptions.sync(testDiffSubscriptionUrl);

      userFilters = await EWE.filters.getUserFilters();
      expect(userFilters[0]).toMatchObject({
        csp: null,
        enabled: true,
        selector: null,
        slow: false,
        text: "/image-from-custom-filter.png^$image",
        thirdParty: null,
        type: "blocking"
      });
      await new Page("image-from-custom-filter.html")
        .expectResource("image-from-custom-filter.png")
        .toBeBlocked();
    });

    it("disables and enables filter from static rulesets", async function() {
      setMinTimeout(this, 20000);

      const filter = "/image-from-subscription.png^$image";

      await EWE.subscriptions.add(subTestCustom1.url);
      await waitForSubscriptionToBeSynchronized(subTestCustom1.url);

      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();

      // not added by user
      await EWE.filters.disable(filter);

      await shouldBeLoaded(
        "image-from-subscription.html",
        "image-from-subscription.png",
        "Image was blocked even though the filter was disabled by user");

      await EWE.filters.enable(filter);

      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();
    });

    it("disables and enables user filter that duplicates filter from static ruleset", async function() {
      setMinTimeout(this, 20000);

      const filter = "/image-from-subscription.png^$image";

      await EWE.subscriptions.add(subTestCustom1.url);
      await waitForSubscriptionToBeSynchronized(subTestCustom1.url);

      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();

      // user filter that is exactly the same as in static ruleset
      await EWE.filters.add(filter);
      await EWE.filters.disable(filter);

      await shouldBeLoaded(
        "image-from-subscription.html",
        "image-from-subscription.png",
        "Image was blocked even though the user filter was created and disabled by user");

      await EWE.filters.enable(filter);

      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();
    });

    it("enables subscription filter when according disabled user filter is removed", async function() {
      setMinTimeout(this, 20000);

      let filter = "/image-from-custom-filter.png^$image";

      await EWE.filters.add(filter);
      await EWE.filters.disable(filter);

      let userFilters = await EWE.filters.getUserFilters();
      expect(userFilters[0]).toEqual(expect.objectContaining({
        text: filter,
        enabled: false
      }));

      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [filter],
          remove: []
        }
      }));

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      userFilters = await EWE.filters.getUserFilters();
      expect(userFilters[0]).toEqual(expect.objectContaining({
        text: filter,
        enabled: false
      }));

      await shouldBeLoaded(
        "image-from-custom-filter.html",
        "image-from-custom-filter.png",
        "Image was blocked even though the user filter was created and disabled by user");

      await EWE.filters.remove(filter);

      await new Page("image-from-custom-filter.html")
        .expectResource("image-from-custom-filter.png")
        .toBeBlocked();
    });

    it("fetches the dynamic filters if a subscription is removed and readded", async function() {
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: ["any-dnr-filter"],
          remove: []
        }
      }));

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      expect(await await browser.declarativeNetRequest.getDynamicRules())
        .toHaveLength(1);

      await EWE.subscriptions.remove(testDiffSubscriptionUrl);
      await suspendServiceWorker();

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      expect(await await browser.declarativeNetRequest.getDynamicRules())
        .toHaveLength(1);
    });

    it("doesn't synchronize the same DiffUpdatable subscription concurrently", async function() {
      setMinTimeout(this, 25000);

      let filter = "someFilter";
      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [filter],
          remove: []
        }
      }));
      await EWE.subscriptions.add(testDiffSubscriptionUrl);

      const syncAttempts = 200;
      for (let i = 0; i < syncAttempts; i++) {
        await EWE.subscriptions.sync(testDiffSubscriptionUrl);
      }

      let filters = await EWE.subscriptions.getFilters(
        testDiffSubscriptionUrl);
      expect(filters.filter(eachFilter => eachFilter.text === filter).length)
        .toEqual(1);
    });

    it("wipes out diff updates after webext update", async function() {
      setMinTimeout(this, 15000);

      let filterToAdd = "image.png";
      let filterToDisable = "/image-from-subscription.png^$image";

      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [filterToAdd],
          remove: [filterToDisable]
        }
      }));

      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      await wait(async() => {
        let newDNRrules = await browser.declarativeNetRequest.getDynamicRules();
        if (newDNRrules.length > 0 &&
          newDNRrules[0].condition.urlFilter == "image.png") {
          return true;
        }
      }, 3000, "Subscription was not synchronised properly.");

      // filter which is delivered with diff updates is active
      await new Page("image.html")
        .expectResource("image.png")
        .toBeBlocked();

      await shouldBeLoaded(
        "image-from-subscription.html",
        "image-from-subscription.png"
      );

      await clearEndpointResponse(testDiffUrlEndpoint);

      // simulate webext restart
      await EWE.testing.clearSkipInitRulesets(); // called in `onInstalled()`
      await EWE.testing.checkAndInitSubscriptions(false);

      // no dynamic filters
      await checkDynamicRuleCount(0);

      // all diff filters should be wiped out
      let subscriptions = await EWE.subscriptions.getForFilter(filterToAdd);
      expect(subscriptions.length).toEqual(0);

      // filterToAdd is removed and thus is not blocking
      await shouldBeLoaded(
        "image.html",
        "image.png");

      // filterToRemove is added back and thus is blocking
      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();

      await checkFilterEngineFiltersUpdated(subTestUpdatable1, EMPTY_UPDATE);
    });

    it("does not wipe out user filters after webext update", async function() {
      setMinTimeout(this, 15000);

      let filterToAdd = "image.png";

      await EWE.filters.add(filterToAdd);
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      // user filter is active
      await new Page("image.html")
        .expectResource("image.png")
        .toBeBlocked();

      // simulate webext restart
      await EWE.testing.clearSkipInitRulesets(); // called in `onInstalled()`
      await EWE.testing.checkAndInitSubscriptions(false);

      // user filter is still listed and active
      let userFilters = await EWE.filters.getUserFilters();
      expect(userFilters.length).toEqual(1);

      await new Page("image.html")
        .expectResource("image.png")
        .toBeBlocked();
    });

    it("removes user filters that are also diff filters", async function() {
      let filterText = "image.png";

      await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
        filters: {
          add: [filterText],
          remove: []
        }
      }));
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      await EWE.filters.add(filterText);
      expect(await EWE.filters.getUserFilters())
        .toEqual([expect.objectContaining({text: filterText})]);

      await EWE.filters.remove(filterText);
      expect(await EWE.filters.getUserFilters()).toEqual([]);
    });

    it("passes users counting data to back-end", async function() {
      await clearRequestLogs();
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      let requests = (await getRequestLogs()).filter(
        eachRequest => eachRequest.url.includes(testDiffUrlEndpoint));
      expect(requests).toEqual(expect.arrayContaining([expect.objectContaining({
        query: expect.objectContaining({
          addonName: expect.any(String),
          addonVersion: expect.any(String),
          application: expect.any(String),
          applicationVersion: expect.any(String),
          platform: expect.any(String),
          platformVersion: expect.any(String),
          lastVersion: expect.any(String),
          downloadCount: expect.any(String),
          disabled: "false",
          manifestVersion: "3"
        })
      })]));
    });

    it("passes firstVersion and lastVersion", async function() {
      let analytics = await EWE.testing._getPrefs("analytics");
      let previousTrustedHosts = analytics.trustHosts;
      try {
        // we need to make 'localhost' trustedHost to record the response's
        // 'version' as 'firstVersion'.
        analytics.trustedHosts = ["localhost:3003"];
        delete analytics.data; // removes the "firstVersion"
        await EWE.testing._setPrefs("analytics", analytics);

        await clearRequestLogs();
        await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
        await EWE.subscriptions.add(testDiffSubscriptionUrl);
        await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

        await clearRequestLogs();
        await EWE.subscriptions.sync(testDiffSubscriptionUrl);
        await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

        let now = new Date();
        let today = `${now.getFullYear()}`;
        today += (now.getMonth() + 1).toString().padStart(2, "0");
        today += now.getDate().toString().padStart(2, "0");

        let requests = (await getRequestLogs()).filter(
          eachRequest => eachRequest.url.includes(testDiffUrlEndpoint));
        for (let eachRequest of requests) {
          expect(eachRequest.query["lastVersion"].startsWith(today)).toEqual(true);
          expect(eachRequest.query["firstVersion"].startsWith(today)).toEqual(true);
        }
      }
      finally {
        analytics.trustHosts = previousTrustedHosts;
        await EWE.testing._setPrefs("analytics", analytics);
      }
    });

    it("passes users counting data to back-end even for disabled subscriptions", async function() {
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl, {}, "add() from test");
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      await EWE.subscriptions.disable(testDiffSubscriptionUrl);
      await clearRequestLogs();

      await EWE.subscriptions.sync(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      let requests = (await getRequestLogs()).filter(
        eachRequest => eachRequest.url.includes(testDiffUrlEndpoint));
      expect(requests).toEqual(expect.arrayContaining([expect.objectContaining({
        query: expect.objectContaining({
          disabled: "true"
        })
      })]));
    });

    it("increments downloadCount", async function() {
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      // after 4 we start sending "4+" to keep the request anonymized
      for (let expectedDownloadCount of ["1", "2", "3", "4", "4+", "4+"]) {
        await clearRequestLogs();
        await EWE.subscriptions.sync(testDiffSubscriptionUrl);
        await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

        let request = (await getRequestLogs()).find(
          eachRequest => eachRequest.url.includes(testDiffUrlEndpoint));
        expect(request.query["downloadCount"]).toEqual(expectedDownloadCount);
      }
    });

    it("increments lastVersion", async function() {
      let firstDate = "Wed, 17 Jan 2024 10:30:27 GMT";
      let expectedFirstVersion = "202401171030";
      let secondDate = "Tue, 23 Jan 2024 10:40:27 GMT";
      let expectedSecondVersion = "202401231040";

      let checkLastVersionSentToEndpoint = async expectedLastVersion => {
        await clearRequestLogs();
        await EWE.subscriptions.sync(testDiffSubscriptionUrl);
        await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);
        let requests = await getRequestLogs(testDiffUrlEndpoint);
        expect(requests[0].query["lastVersion"]).toBe(expectedLastVersion);
      };

      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE, "GET",
                                200, {date: firstDate});
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl);

      // Current version of the subscription should now be expectedFirstVersion,
      // from the first sync.
      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE, "GET",
                                200, {date: secondDate});
      await checkLastVersionSentToEndpoint(expectedFirstVersion);

      // When the last sync happened, it also updated the current version of the
      // subscription to expectedSecondVersion.
      await checkLastVersionSentToEndpoint(expectedSecondVersion);
    });

    it("notifies the error when the DNR limit is reached", async function() {
      try {
        await EWE.testing.testSetDynamicRulesAvailable(1);
        await setEndpointResponse(testDiffUrlEndpoint, JSON.stringify({
          filters: {
            add: ["filterThatFits", "filterThatDoesNotFitIntoTheLimit"],
            remove: []
          }
        }));

        await clearTestEvents("subscriptions.onChanged");
        await EWE.subscriptions.add(subTestUpdatable1.url);

        await waitForSubscriptionToFailToUpdate(
          subTestUpdatable1.url, "synchronize_diff_too_many_filters"
        );
      }
      finally {
        await EWE.testing.testSetDynamicRulesAvailable(0);
      }
    });

    it("notifies subscribed listeners", async function() {
      setMinTimeout(this, 20000);

      await setEndpointResponse(testDiffUrlEndpoint, EMPTY_DIFF_UPDATE);
      await EWE.subscriptions.add(testDiffSubscriptionUrl);
      await waitForSubscriptionToBeSynchronized(testDiffSubscriptionUrl, false);

      await wait(async() => {
        let hasDownloadingTrue = false;
        let hasDownloadingFalse = false;
        let hasLastDownload = false;
        let hasDownloadStatus = false;
        let lastDownloadingFalse = false;

        const events = getTestEvents("subscriptions.onChanged");
        for (const event of events) {
          const subscription = event[0];
          const changedProperty = event[1];

          if (subscription.url != testDiffSubscriptionUrl) {
            continue;
          }

          // Check that the last subscription update event
          // has the correct downloading property.
          // Fixed in https://eyeo.atlassian.net/browse/EXT-402
          lastDownloadingFalse = subscription.downloading === false;

          if (changedProperty === "downloading") {
            hasDownloadingTrue |= subscription.downloading === true;
            hasDownloadingFalse |= subscription.downloading === false;
          }
          else if (changedProperty === "lastDownload") {
            hasLastDownload = true;
          }
          else if (changedProperty === "downloadStatus") {
            hasDownloadStatus = true;
          }
        }

        return hasDownloadingTrue && hasDownloadingFalse &&
          hasLastDownload && hasDownloadStatus && lastDownloadingFalse;
      }, 3000, "Not enough events");
    });

    it("adds valid diff update filters even if other filters are invalid", async function() {
      setMinTimeout(this, 20000);

      let invalidUnicodeElemhide = "invalid-unicode-🔥.com###example";
      let invalidUnicodeRequest = "foo$domain=invalid-unicode-🔥.com";
      let invalidRegex = "/^https?://.*/[a-z0-9A-Z_]{2,15}.(php|jx|jsx|1ph|jsf|jz|jsm|j$)/";
      let invalidWildcardDomain = "foo$domain=example.*.*";
      let valid = "image.png";

      let addedFilters = [
        invalidUnicodeElemhide,
        invalidUnicodeRequest,
        invalidRegex,
        invalidWildcardDomain,
        valid
      ];

      await setEndpointResponse(
        subTestUpdatable1.diff_url, JSON.stringify({
          filters: {
            add: addedFilters,
            remove: []
          }
        }));

      await EWE.subscriptions.add(subTestUpdatable1.url);
      await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);

      await new Page("image-from-subscription.html")
        .expectResource("image-from-subscription.png")
        .toBeBlocked();

      let filters = await EWE.subscriptions.getFilters(subTestUpdatable1.url);
      expect(filters).toEqual(expect.arrayContaining(
        addedFilters.map(text => expect.objectContaining({text}))
      ));

      await new Page("image.html").expectResource("image.png").toBeBlocked();
    });

    it("applies diffs correctly after the subscription is removed and readded", async function() {
      setMinTimeout(this, 15000);

      const elemId = "diff-elem-item";
      let diff = {
        filters: {
          add: ["###diff-elem-item"],
          remove: []
        }
      };
      await setEndpointResponse(subTestUpdatable1.diff_url,
                                JSON.stringify(diff));

      await EWE.subscriptions.add(subTestUpdatable1.url);
      await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);

      await expectElemHideHidden({elemId, timeout: 10000});

      await EWE.subscriptions.remove(subTestUpdatable1.url);
      await EWE.subscriptions.add(subTestUpdatable1.url);
      await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);

      await expectElemHideHidden({elemId, timeout: 10000});
    });

    it("properly processes filter texts when updating multiple distinct subscriptions simultaneously", async function() {
      await EWE.subscriptions.add(subTestUpdatable1.url);
      await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
      await EWE.subscriptions.add(subAcceptableAdsLocal.url);
      await waitForSubscriptionToBeSynchronized(subAcceptableAdsLocal.url);
      await EWE.subscriptions.add(subEasylistLocal.url);
      await waitForSubscriptionToBeSynchronized(subEasylistLocal.url);

      let filters1 = generateBlockingFilterTexts();
      let filters2 = generateBlockingFilterTexts();
      let filters3 = generateBlockingFilterTexts();

      await Promise.all([
        EWE.testing._dnrDiffSubscriptionUpdate(
          subTestUpdatable1.url, {
            added: filters1,
            removed: []
          }
        ),
        EWE.testing._dnrDiffSubscriptionUpdate(
          subAcceptableAdsLocal.url, {
            added: filters2,
            removed: []
          }
        ),
        EWE.testing._dnrDiffSubscriptionUpdate(
          subEasylistLocal.url, {
            added: filters3,
            removed: []
          }
        )
      ]);

      let dynamicFilters = await EWE.testing.getDynamicFilters();
      expect(dynamicFilters)
        .toHaveLength(filters1.length + filters2.length + filters3.length);
    });

    it("properly initializes the rule count before doing diff updates", async function() {
      await EWE.subscriptions.add(subTestUpdatable1.url);
      await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);

      let filters1 = generateBlockingFilterTexts();
      let filters2 = generateBlockingFilterTexts();

      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, {
          added: filters1,
          removed: []
        }
      );

      let dynamicFiltersBefore = await EWE.testing.getDynamicFilters();
      expect(dynamicFiltersBefore).toHaveLength(filters1.length);

      await suspendServiceWorker(this);

      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, {
          added: filters1.concat(filters2),
          removed: []
        }
      );

      let dynamicFiltersAfter = await EWE.testing.getDynamicFilters();
      expect(dynamicFiltersAfter)
        .toHaveLength(filters1.length + filters2.length);
    });

    it("detects unexpected DNR dynamic rules during initialization and still allows adding new diff rules", async function() {
      let filters = generateBlockingFilterTexts();

      await EWE.subscriptions.add(subTestUpdatable1.url);
      await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);

      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, {
          added: [filters[0], filters[1]],
          removed: []
        }
      );

      let dynamicFiltersInitial = await EWE.testing.getDynamicFilters();
      expect(dynamicFiltersInitial).toHaveLength(2);

      let lastDynamicFilterRuleId = dynamicFiltersInitial[1][1].ruleIds[0];
      let extraRuleIds = [
        lastDynamicFilterRuleId + 1,
        lastDynamicFilterRuleId + 2
      ];
      await browser.declarativeNetRequest.updateDynamicRules({
        addRules: [{
          id: extraRuleIds[0],
          priority: 100,
          condition: {
            urlFilter: "||example.com"
          },
          action: {type: "block"}
        }, {
          id: extraRuleIds[1],
          priority: 100,
          condition: {
            urlFilter: "||example.com/foo"
          },
          action: {type: "block"}
        }],
        removeRuleIds: [lastDynamicFilterRuleId]
      });

      expect(
        await browser.declarativeNetRequest.getDynamicRules()
      ).toHaveLength(3);

      await suspendServiceWorker(this);

      await EWE.testing._waitForInitialization();
      let rulesAfterInit =
          await browser.declarativeNetRequest.getDynamicRules();
      let dynamicFiltersAfterInit = await EWE.testing.getDynamicFilters();
      expect(dynamicFiltersAfterInit).toHaveLength(2);
      expect(rulesAfterInit.map(r => r.id))
        .toEqual([dynamicFiltersInitial[0][1].ruleIds[0], ...extraRuleIds]);

      await EWE.testing._dnrDiffSubscriptionUpdate(
        subTestUpdatable1.url, {
          added: filters,
          removed: []
        }
      );

      let dynamicFiltersAfterUpdate = await EWE.testing.getDynamicFilters();
      expect(dynamicFiltersAfterUpdate).toHaveLength(filters.length);
      let expectedDNRRuleAfterUpdate = dynamicFiltersAfterUpdate
          .flatMap(f => f[1].ruleIds)
          .filter(id => id != lastDynamicFilterRuleId)
          .concat(extraRuleIds)
          .sort();

      let dynamicRulesAfterUpdate =
        await browser.declarativeNetRequest.getDynamicRules();
      expect(dynamicRulesAfterUpdate.map(r => r.id).sort())
        .toEqual(expectedDNRRuleAfterUpdate);
    });

    it("starts up successfully if there is invalid data in storage", async function() {
      await EWE.filters.add(DYNAMIC_FILTER);

      await suspendServiceWorker(this);

      let storage = await browser.storage.local.get("abp:pref:dynamic_filters");
      let dynamicFiltersArray = storage["abp:pref:dynamic_filters"];
      expect(dynamicFiltersArray).toHaveLength(1);
      dynamicFiltersArray[0][1].ruleIds = "a";
      dynamicFiltersArray.push([]);
      dynamicFiltersArray.push([null, null]);
      await browser.storage.local.set({
        "abp:pref:dynamic_filters": dynamicFiltersArray
      });

      await EWE.filters.add(DYNAMIC_FILTER2);

      let dynamicFiltersArrayAfter = await EWE.testing.getDynamicFilters();
      expect(dynamicFiltersArrayAfter).toHaveLength(2);

      let modifiedRuleEntry = dynamicFiltersArrayAfter
          .find(entry => entry[0] == DYNAMIC_FILTER);
      expect(modifiedRuleEntry[1].ruleIds).toEqual("a");
    });

    it("re-initializes rules after upgrade if priority changed", async function() {
      await EWE.filters.add("@@||localhost^$document");

      let dynamicFilters = await EWE.testing.getDynamicFilters();
      expect(dynamicFilters).toHaveLength(1);

      const rule = (await browser.declarativeNetRequest.getDynamicRules())[0];
      await browser.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: [rule.id],
        addRules: [{
          ...rule,
          priority: 33333 // changed priority
        }]
      });

      // simulate webext restart
      await EWE.testing.clearSkipInitRulesets();
      await suspendServiceWorker(this);
      await EWE.testing._waitForInitialization();

      await wait(async() => {
        const updatedRule =
          (await browser.declarativeNetRequest.getDynamicRules())[0];
        return updatedRule.priority === SPECIFIC_ALLOW_ALL_PRIORITY;
      }, 10000, "Rule priority was not updated on initialization.");
    });

    describe("Disabled rule limits", function() {
      const BIG_DISABLED_SUBSCRIPTION =
            `${TEST_PAGES_URL}/subscription-with-5000-disabled-filters.txt`;

      beforeEach(async function() {
        // This sub has 5000 disabled rules, which means after it's added we
        // can't add any more disabled rules.
        await EWE.subscriptions.add(BIG_DISABLED_SUBSCRIPTION);
        await waitForSubscriptionToBeSynchronized(BIG_DISABLED_SUBSCRIPTION);

        await setEndpointResponse(
          subTestUpdatable1.diff_url, JSON.stringify({
            filters: {
              add: [],
              remove: [
                "/image-from-subscription.png^$image"
              ]
            }
          }));
      });

      it("sets the download status to synchronize_diff_too_many_filters when the disabled static rules limit is reached", async function() {
        await EWE.subscriptions.add(subTestUpdatable1.url);
        await waitForSubscriptionToFailToUpdate(
          subTestUpdatable1.url, "synchronize_diff_too_many_filters"
        );
      });

      it("dynamic rules are not updated when the disabled limit is reached", async function() {
        await setEndpointResponse(
          subTestUpdatable1.diff_url, JSON.stringify({
            filters: {
              add: [
                "image.png",
                "#@##elem-hide"
              ],
              remove: [
                "/image-from-subscription.png^$image"
              ]
            }
          }));

        await EWE.subscriptions.add(subTestUpdatable1.url);
        await waitForSubscriptionToFailToUpdate(
          subTestUpdatable1.url, "synchronize_diff_too_many_filters"
        );

        await new Page("image.html").expectResource("image.png").toBeLoaded();
        await expectElemHideHidden();
      });

      it("disabled static rules do not contribute to the limit when the subscription is disabled", async function() {
        await EWE.subscriptions.disable(BIG_DISABLED_SUBSCRIPTION);

        await EWE.subscriptions.add(subTestUpdatable1.url);
        await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
      });

      it("disabled static rules do not contribute to the limit when the subscription is removed", async function() {
        await EWE.subscriptions.remove(BIG_DISABLED_SUBSCRIPTION);

        await EWE.subscriptions.add(subTestUpdatable1.url);
        await waitForSubscriptionToBeSynchronized(subTestUpdatable1.url);
      });
    });
  });
});
