import env from "./environment.js";
import {mock} from "./mock/mock.js";
import expect from "expect";
import sinon from "sinon/pkg/sinon.js";
import {MILLIS_IN_SECOND} from "#adblockpluscore/lib/time.js";

const PING_INTERVAL_MILLIS = 20 * MILLIS_IN_SECOND;
const PING_STORAGE_KEY = "__ewe_keepalive_ping";

describe("DNR subscription updates", function() {
  let clock;
  let dnrFilters;
  let pingSpy;
  let settleDynamicRules;

  function pingCount() {
    return pingSpy.getCalls()
      .filter(call => call.args[0] === PING_STORAGE_KEY).length;
  }

  function createSubscription() {
    return {
      url: "https://example.com/subscription.txt",
      id: "00000000-0000-0000-0000-000000000000",
      type: "ads",
      downloadable: true,
      disabled: false,
      updateFilterText() {
        return {};
      }
    };
  }

  beforeEach(async function() {
    env.configure();
    env.setFilterStorageSubscriptions([]);
    env.setPrefs({});
    global.fileContent = "[Adblock Plus]";
    env.browser.runtime.id = "test-extension";
    global.chrome = {runtime: {id: "test-extension"}};
    env.navigator.userAgent = "Chrome/130.0.0.0";
    env.navigator.locks = {
      request: async(name, callback) => callback()
    };
    env.browser.runtime.manifest.manifest_version = 3;
    Object.assign(env.browser.declarativeNetRequest, {
      MAX_NUMBER_OF_DYNAMIC_RULES: 30000,
      MAX_NUMBER_OF_DYNAMIC_AND_SESSION_RULES: 5000,
      getDynamicRules() {
        return new Promise((resolve, reject) => {
          settleDynamicRules = {resolve, reject};
        });
      },
      async getSessionRules() {
        return [];
      },
      async updateDynamicRules() {}
    });

    dnrFilters = await mock("dnr-filters.js", ["#adblockpluscore"]);
    pingSpy = sinon.spy(env.browser.storage.local, "get");
    clock = sinon.useFakeTimers();
  });

  afterEach(function() {
    clock.restore();
    delete global.chrome;
    delete global.fileContent;
  });

  function testUpdate(name, runUpdate, errorStatus) {
    describe(name, function() {
      it("keeps the service worker alive while the update is in progress",
        async function() {
          let update = runUpdate(createSubscription());

          await clock.tickAsync(PING_INTERVAL_MILLIS * 2);
          expect(pingCount()).toBe(3);

          settleDynamicRules.resolve([]);
          await update;
        });

      it("stops keeping the service worker alive once the update finishes",
        async function() {
          let subscription = createSubscription();
          let update = runUpdate(subscription);
          await clock.tickAsync(PING_INTERVAL_MILLIS);

          settleDynamicRules.resolve([]);
          await update;
          expect(subscription.downloadStatus).toBeUndefined();
          let countAfterUpdate = pingCount();

          await clock.tickAsync(PING_INTERVAL_MILLIS * 5);
          expect(pingCount()).toBe(countAfterUpdate);
        });

      it("stops keeping the service worker alive once the update fails",
        async function() {
          let subscription = createSubscription();
          let update = runUpdate(subscription);
          await clock.tickAsync(PING_INTERVAL_MILLIS);

          settleDynamicRules.reject(new Error("DNR failure"));
          await update;
          expect(subscription.downloadStatus).toBe(errorStatus);
          let countAfterUpdate = pingCount();

          await clock.tickAsync(PING_INTERVAL_MILLIS * 5);
          expect(pingCount()).toBe(countAfterUpdate);
        });
    });
  }

  testUpdate(
    "diff update",
    subscription => dnrFilters.dnrDiffSubscriptionUpdate(
      subscription,
      {added: [], removed: []}
    ),
    "synchronize_diff_error"
  );
  testUpdate(
    "full update",
    subscription => dnrFilters.dnrFullSubscriptionUpdate(
      subscription,
      ["[Adblock Plus]"]
    ),
    "synchronize_dnr_error"
  );

  describe("removing orphaned dynamic filters", function() {
    const added = {id: "added-id", url: "https://example.com/added.txt"};
    const disabled = {
      id: "disabled-id", url: "https://example.com/disabled.txt",
      disabled: true
    };
    let dynamicRuleUpdates;

    beforeEach(function() {
      dynamicRuleUpdates = [];
      Object.assign(env.browser.declarativeNetRequest, {
        async getDynamicRules() {
          return [];
        },
        async updateDynamicRules(options) {
          dynamicRuleUpdates.push(options);
        }
      });
    });

    async function removeOrphanedDynamicFilters(dynamicFilters,
                                                subscriptions) {
      global.prefs.dynamic_filters = dynamicFilters;
      env.setFilterStorageSubscriptions(subscriptions);
      await dnrFilters.init();
      await dnrFilters.removeOrphanedDynamicFilters();
      return new Map(global.prefs.dynamic_filters);
    }

    it("removes the filters of removed or disabled subscriptions, with their rules", async function() {
      const filters = await removeOrphanedDynamicFilters([
        ["||removed.invalid^", {ruleIds: [1, 2], subscriptionIds: ["gone"]}],
        ["||disabled.invalid^",
         {ruleIds: [3], subscriptionIds: [disabled.id]}],
        ["||added.invalid^", {ruleIds: [4], subscriptionIds: [added.id]}]
      ], [added, disabled]);

      expect([...filters.keys()]).toEqual(["||added.invalid^"]);
      expect(dynamicRuleUpdates).toEqual([{removeRuleIds: [1, 2, 3]}]);
    });

    it("keeps a filter that an enabled subscription has too", async function() {
      const filters = await removeOrphanedDynamicFilters([
        ["||shared.invalid^",
         {ruleIds: [1], subscriptionIds: ["gone", disabled.id, added.id]}]
      ], [added, disabled]);

      expect(filters.get("||shared.invalid^").subscriptionIds)
        .toEqual([added.id]);
      expect(dynamicRuleUpdates).toEqual([]);
    });

    it("leaves the user's filters and those of enabled subscriptions alone", async function() {
      const custom = {url: "https://example.com/custom.txt"};
      const dynamicFilters = [
        ["||user.invalid^", {ruleIds: [1], subscriptionIds: [null]}],
        ["||older-user.invalid^", {ruleIds: [2]}],
        ["||custom.invalid^", {ruleIds: [3], subscriptionIds: [custom.url]}],
        ["||added.invalid^", {ruleIds: [4], subscriptionIds: [added.id]}]
      ];

      await removeOrphanedDynamicFilters(dynamicFilters, [custom, added]);

      // Not even saved again, since nothing changed
      expect(global.prefs.dynamic_filters).toBe(dynamicFilters);
      expect(dynamicRuleUpdates).toEqual([]);
    });

    it("skips stored data it can't make sense of", async function() {
      const filters = await removeOrphanedDynamicFilters([
        ["||malformed-ids.invalid^", {ruleIds: [1], subscriptionIds: "gone"}],
        ["||malformed-rules.invalid^",
         {ruleIds: "a", subscriptionIds: ["gone"]}]
      ], [added]);

      expect([...filters.keys()]).toEqual(["||malformed-ids.invalid^"]);
      expect(dynamicRuleUpdates).toEqual([]);
    });
  });
});

describe("DNR filters with an empty filter list", function() {
  let dnrFilters;
  let dynamicFiltersWrites;

  beforeEach(async function() {
    env.configure();
    env.setFilterStorageSubscriptions([]);
    dynamicFiltersWrites = 0;
    env.setPrefs({
      get dynamic_filters() {
        return [];
      },
      set dynamic_filters(value) {
        dynamicFiltersWrites++;
      }
    });
    env.navigator.locks = {
      request: async(name, callback) => callback()
    };
    // Needed to load dnr-filters.js: the WebExtension polyfill checks
    // `chrome.runtime.id` and browser detection reads the user agent.
    global.chrome = {runtime: {id: "test-extension"}};
    env.navigator.userAgent = "Chrome/130.0.0.0";
    Object.assign(env.browser.declarativeNetRequest, {
      async getDynamicRules() {
        return [];
      },
      async getSessionRules() {
        return [];
      },
      async updateDynamicRules() {}
    });
    dnrFilters = await mock("dnr-filters.js", ["#adblockpluscore"]);
  });

  afterEach(function() {
    delete global.chrome;
  });

  // The tab navigation and tab close handlers in filters.js call
  // `filters.remove([])` for tabs without tab-scoped filters.
  it("does not write dynamic filters to storage", async function() {
    await dnrFilters.removeOrDisableFilters([], true);
    await dnrFilters.removeOrDisableFilters([], false);
    await dnrFilters.enableFilters([]);

    expect(dynamicFiltersWrites).toBe(0);
  });
});
