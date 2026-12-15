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

import {sha256Prefix} from "../../../src/all/hashing.js";

describe("Client attributes", function() {
  const LEDGER_KEY = "ewe:subscriptionLedger";
  const MV2_BASE = "https://easylist-downloads.adblockplus.org/";
  const MV3_BASE = "https://easylist-downloads.adblockplus.org/v3/full/";
  const TRACKED_FILENAMES = [
    "easylist.txt",
    "exceptionrules.txt",
    "exceptionrules-privacy-friendly.txt",
    "abp-filters-anti-cv.txt",
    "easyprivacy.txt",
    "adblock_premium.txt"
  ];
  const TRACKED_URLS = TRACKED_FILENAMES.flatMap(
    f => [MV2_BASE + f, MV3_BASE + f]
  );

  const EASYLIST_MV3 = MV3_BASE + "easylist.txt";
  const EASYLIST_GERMANY_MV3 = MV3_BASE + "easylistgermany+easylist.txt";
  const ANTI_CV_MV2 = MV2_BASE + "abp-filters-anti-cv.txt";
  const ANTI_CV_MV3 = MV3_BASE + "abp-filters-anti-cv.txt";
  const LANGUAGE_FILTER_LISTS = "language_filter_lists";

  let clientAttributes;

  async function setLedger(entries) {
    await env.browser.storage.local.set({[LEDGER_KEY]: entries});
  }

  async function getFilterListsLedger() {
    const attributes = await clientAttributes.buildClientAttributes();
    const attribute = attributes.find(a => a.key === "filter_lists_ledger");
    return attribute && attribute.values;
  }

  // Expected values for all tracked filter lists, with `absent` for the ones
  // not passed in `recorded`, and no language filter lists on Manifest V3
  // unless `language` is passed.
  async function expectedValues(recorded = {},
                                language = "requested_0:applied_0") {
    const values = await Promise.all(TRACKED_URLS.map(async url => {
      const hash = await sha256Prefix(url);
      return url in recorded ? `${hash}:${recorded[url]}` : `${hash}:absent`;
    }));
    values.push(`${await sha256Prefix(LANGUAGE_FILTER_LISTS)}:${language}`);
    return values.sort();
  }

  beforeEach(async function() {
    env.configure();
    env.setRecommendations([]);
    env.setPrefs({language_only_filter_lists: null});
    global.__facts = {};
    clientAttributes = await mock("telemetry/client-attributes.js", null,
                                  ["./experiments.js"]);
  });

  afterEach(function() {
    delete global.__facts;
    delete global.__activeDeviceCountFlag;
  });

  it("still builds the attributes from the facts", async function() {
    global.__facts = {
      installDate: new Date("2023-10-01T01:12:34Z").getTime(),
      installType: "admin",
      filterLists: ["abc"],
      customFiltersCount: 53,
      dynamicRuleCount: 143
    };

    expect(await clientAttributes.buildClientAttributes()).toEqual(
      expect.arrayContaining([
        {
          key: "install_time",
          value: String(new Date("2023-10-01T00:00:00Z").getTime())
        },
        {key: "install_type", value: "admin"},
        {key: "filter_lists", values: ["abc"]},
        {key: "custom_filters_count", value: "50"},
        {key: "dynamic_rule_count", value: "100"}
      ])
    );
  });

  it("leaves out the install type if the fact is missing", async function() {
    global.__facts = {filterLists: ["abc"]};

    const attributes = await clientAttributes.buildClientAttributes();
    expect(attributes.find(a => a.key === "install_type")).toBeUndefined();
  });

  it("reports all tracked filter lists as absent for an empty ledger", async function() {
    const values = await getFilterListsLedger();

    expect(values).toHaveLength(13);
    expect(values).toEqual(await expectedValues());
  });

  it("reports the state and reason of recorded filter lists", async function() {
    await setLedger({
      [ANTI_CV_MV3]: {state: "removed", reason: "user_action", ts: 1},
      [EASYLIST_MV3]: {state: "enabled", reason: "default", ts: 2}
    });

    expect(await getFilterListsLedger()).toEqual(await expectedValues({
      [ANTI_CV_MV3]: "removed:user_action",
      [EASYLIST_MV3]: "enabled:default"
    }));
  });

  it("reports the latest of several subscribed EasyList variants", async function() {
    await setLedger({
      [EASYLIST_MV3]: {state: "enabled", reason: "default", ts: 1},
      [EASYLIST_GERMANY_MV3]: {state: "enabled", reason: "user_action", ts: 2}
    });

    expect(await getFilterListsLedger()).toEqual(await expectedValues({
      [EASYLIST_MV3]: "enabled:user_action"
    }));
  });

  it("reports a subscribed EasyList variant over a later removed base EasyList", async function() {
    await setLedger({
      [EASYLIST_MV3]: {state: "removed", reason: "user_action", ts: 2},
      [EASYLIST_GERMANY_MV3]: {state: "enabled", reason: "default", ts: 1}
    });

    expect(await getFilterListsLedger()).toEqual(await expectedValues({
      [EASYLIST_MV3]: "enabled:default"
    }));
  });

  it("reports a subscribed base EasyList over a later removed EasyList variant", async function() {
    await setLedger({
      [EASYLIST_MV3]: {state: "enabled", reason: "default", ts: 1},
      [EASYLIST_GERMANY_MV3]: {state: "removed", reason: "user_action", ts: 2}
    });

    expect(await getFilterListsLedger()).toEqual(await expectedValues({
      [EASYLIST_MV3]: "enabled:default"
    }));
  });

  it("reports the latest removal when all EasyList variants are removed", async function() {
    await setLedger({
      [EASYLIST_MV3]: {state: "removed", reason: "migration", ts: 1},
      [EASYLIST_GERMANY_MV3]: {state: "removed", reason: "user_action", ts: 2}
    });

    expect(await getFilterListsLedger()).toEqual(await expectedValues({
      [EASYLIST_MV3]: "removed:user_action"
    }));
  });

  it("ignores filter lists that aren't tracked", async function() {
    await setLedger({
      "https://example.com/subscription.txt":
        {state: "enabled", reason: "user_action", ts: 1}
    });

    expect(await getFilterListsLedger()).toEqual(await expectedValues());
  });

  it("reports a filter list removed by the migration separately from its replacement", async function() {
    await setLedger({
      [ANTI_CV_MV2]: {state: "removed", reason: "migration", ts: 1}
    });

    const values = await getFilterListsLedger();
    expect(values).toContain(`${await sha256Prefix(ANTI_CV_MV2)}:removed:migration`);
    expect(values).toContain(`${await sha256Prefix(ANTI_CV_MV3)}:absent`);
  });

  it("leaves out the ledger if it can't be read", async function() {
    global.__facts = {filterLists: ["abc"]};
    delete env.browser.declarativeNetRequest;
    env.browser.storage.local.get = async() => {
      throw new Error("Storage error");
    };

    const attributes = await clientAttributes.buildClientAttributes();
    expect(attributes).toEqual([
      {key: "filter_lists", values: ["abc"]},
      {key: "language_only_filter_lists", value: "undefined"}
    ]);
  });

  it("sorts the values", async function() {
    await setLedger({
      [ANTI_CV_MV3]: {state: "removed", reason: "user_action", ts: 1},
      [EASYLIST_MV3]: {state: "enabled", reason: "default", ts: 2}
    });

    const values = await getFilterListsLedger();
    expect(values).toEqual([...values].sort());
  });

  describe("static rule capacity", function() {
    const CAPACITY_KEYS = [
      "available_static_rule_count",
      "enabled_static_rule_count"
    ];

    async function getCapacityAttributes() {
      const attributes = await clientAttributes.buildClientAttributes();
      return attributes.filter(a => CAPACITY_KEYS.includes(a.key));
    }

    beforeEach(function() {
      global.__facts = {filterLists: ["abc"]};
      env.setRecommendations([
        {id: "easylist", ruleCount: 46116},
        {id: "exceptionrules", ruleCount: 8209},
        {id: "easyprivacy", ruleCount: 53663}
      ]);
      env.browser.declarativeNetRequest.getAvailableStaticRuleCount =
        async() => 7531;
      env.browser.declarativeNetRequest.getEnabledRulesets =
        async() => ["easylist", "exceptionrules"];
    });

    it("reports the available and enabled static rule counts with low precision", async function() {
      expect(await getCapacityAttributes()).toEqual([
        {key: "available_static_rule_count", value: "8000"},
        {key: "enabled_static_rule_count", value: "50000"}
      ]);
    });

    it("leaves out the static rule counts on Manifest V2", async function() {
      delete env.browser.declarativeNetRequest;

      expect(await getCapacityAttributes()).toEqual([]);
    });

    it("leaves out the static rule counts if the browser doesn't report a number", async function() {
      env.browser.declarativeNetRequest.getAvailableStaticRuleCount =
        async() => null;

      expect(await getCapacityAttributes()).toEqual([]);
    });

    it("leaves out the static rule counts if the browser can't be queried", async function() {
      env.browser.declarativeNetRequest.getAvailableStaticRuleCount =
        async() => {
          throw new Error("DNR error");
        };

      const attributes = await clientAttributes.buildClientAttributes();
      expect(attributes.filter(a => CAPACITY_KEYS.includes(a.key))).toEqual([]);
      expect(attributes).toEqual(
        expect.arrayContaining([{key: "filter_lists", values: ["abc"]}])
      );
    });
  });

  describe("ruleset state", function() {
    const EASYLIST_ID = "easylist";
    const EASYLIST_GERMANY_ID = "easylistgermany";
    const ANTI_CV_ID = "abp-filters-anti-cv";

    function setBundledRulesets(recommendations) {
      env.setRecommendations(recommendations);
      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        recommendations.map(({id}) => ({id}));
    }

    beforeEach(async function() {
      setBundledRulesets([
        {id: EASYLIST_ID, url: EASYLIST_MV3, ruleCount: 46116},
        {id: ANTI_CV_ID, url: ANTI_CV_MV3, ruleCount: 2153}
      ]);
      env.browser.declarativeNetRequest.getEnabledRulesets =
        async() => [ANTI_CV_ID];
      await setLedger({
        [EASYLIST_MV3]: {state: "enabled", reason: "default", ts: 1},
        [ANTI_CV_MV3]: {state: "enabled", reason: "default", ts: 1},
        [ANTI_CV_MV2]: {state: "removed", reason: "migration", ts: 1}
      });
    });

    it("reports whether the browser has enabled the ruleset of bundled filter lists", async function() {
      expect(await getFilterListsLedger()).toEqual(await expectedValues({
        [EASYLIST_MV3]: "enabled:default:ruleset_disabled",
        [ANTI_CV_MV3]: "enabled:default:ruleset_enabled",
        [ANTI_CV_MV2]: "removed:migration"
      }));
    });

    it("reports the ruleset of the subscribed EasyList variant", async function() {
      setBundledRulesets([
        {id: EASYLIST_ID, url: EASYLIST_MV3},
        {id: EASYLIST_GERMANY_ID, url: EASYLIST_GERMANY_MV3}
      ]);
      env.browser.declarativeNetRequest.getEnabledRulesets =
        async() => [EASYLIST_GERMANY_ID];
      await setLedger({
        [EASYLIST_MV3]: {state: "removed", reason: "user_action", ts: 2},
        [EASYLIST_GERMANY_MV3]: {state: "enabled", reason: "user_action", ts: 1}
      });

      expect(await getFilterListsLedger()).toEqual(await expectedValues({
        [EASYLIST_MV3]: "enabled:user_action:ruleset_enabled"
      }));
    });

    it("leaves the ruleset state out of filter lists without a bundled ruleset", async function() {
      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        [];

      expect(await getFilterListsLedger()).toEqual(await expectedValues({
        [EASYLIST_MV3]: "enabled:default",
        [ANTI_CV_MV3]: "enabled:default",
        [ANTI_CV_MV2]: "removed:migration"
      }));
    });

    it("leaves the ruleset state out on Manifest V2", async function() {
      delete env.browser.declarativeNetRequest;

      expect(await getFilterListsLedger()).toEqual(await expectedValues({
        [EASYLIST_MV3]: "enabled:default",
        [ANTI_CV_MV3]: "enabled:default",
        [ANTI_CV_MV2]: "removed:migration"
      }, "requested_0"));
    });

    it("leaves the ruleset state and the static rule counts out if the enabled rulesets can't be read", async function() {
      env.browser.declarativeNetRequest.getEnabledRulesets = async() => {
        throw new Error("DNR error");
      };

      const attributes = await clientAttributes.buildClientAttributes();
      const keys = attributes.map(a => a.key);
      expect(keys).not.toContain("available_static_rule_count");
      expect(keys).not.toContain("enabled_static_rule_count");
      const ledger = attributes.find(a => a.key === "filter_lists_ledger");
      expect(ledger.values).toEqual(await expectedValues({
        [EASYLIST_MV3]: "enabled:default",
        [ANTI_CV_MV3]: "enabled:default",
        [ANTI_CV_MV2]: "removed:migration"
      }));
    });
  });

  describe("language filter lists", function() {
    function filterList(id, file, properties) {
      return {
        id, type: "ads", url: MV3_BASE + file, mv2URL: MV2_BASE + file,
        ...properties
      };
    }

    const EASYLIST = filterList("easylist", "easylist.txt");
    const GERMANY = filterList("easylistgermany", "easylistgermany.txt",
                               {requires: ["easylist"]});
    const GERMANY_COMBINED = filterList(
      "easylistgermany+easylist", "easylistgermany+easylist.txt",
      {includes: ["easylist", "easylistgermany"]}
    );
    const FRANCE = filterList("liste_fr", "liste_fr.txt",
                              {requires: ["easylist"]});
    const EASYPRIVACY = filterList("easyprivacy", "easyprivacy.txt",
                                   {type: "privacy", requires: ["easylist"]});

    async function getLanguageValue() {
      const hash = await sha256Prefix(LANGUAGE_FILTER_LISTS);
      const values = await getFilterListsLedger();
      const value = values.find(v => v.startsWith(`${hash}:`));
      return value.slice(hash.length + 1);
    }

    function setEnabledRulesets(...filterLists) {
      env.browser.declarativeNetRequest.getEnabledRulesets =
        async() => filterLists.map(({id}) => id);
    }

    beforeEach(function() {
      const bundled =
        [EASYLIST, GERMANY, GERMANY_COMBINED, FRANCE, EASYPRIVACY];
      env.setRecommendations(bundled);
      env.browser.runtime.manifest.declarative_net_request.rule_resources =
        bundled.map(({id}) => ({id}));
      setEnabledRulesets();
    });

    it("reports the language filter lists separately from EasyList", async function() {
      setEnabledRulesets(EASYLIST, GERMANY);
      await setLedger({
        [EASYLIST.url]: {state: "enabled", reason: "default", ts: 1},
        [GERMANY.url]: {state: "enabled", reason: "user_action", ts: 2}
      });

      expect(await getFilterListsLedger()).toEqual(await expectedValues(
        {[EASYLIST.url]: "enabled:default:ruleset_enabled"},
        "requested_1:applied_1"
      ));
    });

    it("doesn't count a language filter list whose ruleset is disabled as applied", async function() {
      setEnabledRulesets(GERMANY);
      await setLedger({
        [GERMANY.url]: {state: "enabled", reason: "default", ts: 1},
        [FRANCE.url]: {state: "enabled", reason: "user_action", ts: 2}
      });

      expect(await getLanguageValue()).toEqual("requested_2:applied_1");
    });

    it("doesn't count a language filter list as applied if the enabled rulesets can't be read", async function() {
      env.browser.declarativeNetRequest.getEnabledRulesets = async() => {
        throw new Error("DNR error");
      };
      await setLedger({
        [GERMANY.url]: {state: "enabled", reason: "default", ts: 1}
      });

      expect(await getLanguageValue()).toEqual("requested_1:applied_0");
    });

    it("doesn't count disabled or removed language filter lists", async function() {
      setEnabledRulesets(GERMANY, FRANCE);
      await setLedger({
        [GERMANY.url]: {state: "disabled", reason: "user_action", ts: 1},
        [FRANCE.url]: {state: "removed", reason: "user_action", ts: 2}
      });

      expect(await getLanguageValue()).toEqual("requested_0:applied_0");
    });

    it("doesn't count EasyList, combined filter lists or filter lists that aren't ads filter lists", async function() {
      setEnabledRulesets(EASYLIST, GERMANY_COMBINED, EASYPRIVACY);
      await setLedger({
        [EASYLIST.url]: {state: "enabled", reason: "default", ts: 1},
        [GERMANY_COMBINED.url]: {state: "enabled", reason: "default", ts: 1},
        [EASYPRIVACY.url]: {state: "enabled", reason: "default", ts: 1}
      });

      expect(await getLanguageValue()).toEqual("requested_0:applied_0");
    });

    it("counts only the requested language filter lists on Manifest V2", async function() {
      delete env.browser.declarativeNetRequest;
      await setLedger({
        [GERMANY.mv2URL]: {state: "enabled", reason: "default", ts: 1},
        [FRANCE.mv2URL]: {state: "enabled", reason: "user_action", ts: 2}
      });

      expect(await getLanguageValue()).toEqual("requested_2");
    });

    it("ignores the Manifest V2 URLs on Manifest V3", async function() {
      setEnabledRulesets(GERMANY);
      await setLedger({
        [GERMANY.mv2URL]: {state: "enabled", reason: "default", ts: 1}
      });

      expect(await getLanguageValue()).toEqual("requested_0:applied_0");
    });
  });

  describe("language-only filter lists marker", function() {
    async function getMarker() {
      const attributes = await clientAttributes.buildClientAttributes();
      return attributes.find(a => a.key == "language_only_filter_lists");
    }

    it("reports why the installation got language-only filter lists", async function() {
      global.prefs.language_only_filter_lists = "recovery";

      expect(await getMarker())
        .toEqual({key: "language_only_filter_lists", value: "recovery"});
    });

    it("reports undefined if the installation didn't get them", async function() {
      expect(await getMarker())
        .toEqual({key: "language_only_filter_lists", value: "undefined"});
    });
  });

  describe("combined filter lists", function() {
    async function getCombinedLists() {
      const attributes = await clientAttributes.buildClientAttributes();
      return attributes.find(a => a.key == "combined_lists");
    }

    it("counts the combined filter lists that the ledger records as enabled or disabled", async function() {
      await setLedger({
        [EASYLIST_GERMANY_MV3]: {state: "enabled", reason: "default", ts: 1},
        [MV3_BASE + "liste_fr+easylist.txt"]:
          {state: "disabled", reason: "user_action", ts: 2},
        [MV3_BASE + "rolist+easylist.txt"]:
          {state: "removed", reason: "migration", ts: 3},
        [EASYLIST_MV3]: {state: "enabled", reason: "migration", ts: 4},
        "https://example.com/list+easylist.txt":
          {state: "enabled", reason: "user_action", ts: 5}
      });

      expect(await getCombinedLists())
        .toEqual({key: "combined_lists", value: "2"});
    });

    it("counts the Manifest V2 URLs of combined filter lists", async function() {
      delete env.browser.declarativeNetRequest;
      await setLedger({
        [MV2_BASE + "easylistgermany+easylist.txt"]:
          {state: "enabled", reason: "default", ts: 1}
      });

      expect(await getCombinedLists())
        .toEqual({key: "combined_lists", value: "1"});
    });

    it("reports 0 without combined filter lists", async function() {
      await setLedger({
        [EASYLIST_MV3]: {state: "enabled", reason: "default", ts: 1}
      });

      expect(await getCombinedLists())
        .toEqual({key: "combined_lists", value: "0"});
    });
  });

  describe("IndexedDB data loss", function() {
    const DATA_LOSS_KEY = "ewe:idb_data_loss";

    async function setDataLoss(dataLoss) {
      await env.browser.storage.local.set({[DATA_LOSS_KEY]: dataLoss});
    }

    async function getDataLossAttribute() {
      const attributes = await clientAttributes.buildClientAttributes();
      return attributes.find(a => a.key == "idb_data_loss");
    }

    function dataLossRecord(dataLossMessage, count = 1) {
      return {
        count,
        ts: 1,
        dataLoss: "total",
        dataLossMessage,
        oldVersion: 0
      };
    }

    it("reports none if no data loss was recorded", async function() {
      expect(await getDataLossAttribute())
        .toEqual({key: "idb_data_loss", value: "none"});
    });

    for (const [message, category] of [
      ["checksum mismatch", "checksum_mismatch"],
      ["Corruption: checksum mismatch", "checksum_mismatch"],
      ["block checksum mismatch", "block_checksum_mismatch"],
      ["Corruption: 1 missing files; e.g.: 000005.ldb", "missing_files"],
      ["bad block contents", "bad_block_contents"],
      ["corrupted compressed block contents",
       "corrupted_compressed_block_contents"],
      ["VersionEdit", "versionedit"],
      ["CURRENT file does not end with newline",
       "current_file_does_not_end_with_newline"],
      ["no meta-nextfile entry", "no_meta_nextfile_entry"],
      ["file is too short", "file_is_too_short"],
      ["Unknown corruption", "unknown_corruption"],
      ["Internal error opening backing store for indexedDB.open.",
       "open_failed"]
    ]) {
      it(`reports the category ${category} for "${message}"`, async function() {
        await setDataLoss(dataLossRecord(`IndexedDB (database was corrupt): ${message}`));

        expect(await getDataLossAttribute())
          .toEqual({key: "idb_data_loss", value: `total:1:${category}`});
      });
    }

    it("reports the category other for an unrecognized message", async function() {
      await setDataLoss(dataLossRecord("IO error: 000003.log: Input/output error"));

      expect(await getDataLossAttribute())
        .toEqual({key: "idb_data_loss", value: "total:1:other"});
    });

    it("reports the category other without a message", async function() {
      await setDataLoss(dataLossRecord(null));

      expect(await getDataLossAttribute())
        .toEqual({key: "idb_data_loss", value: "total:1:other"});
    });

    it("leaves the browser's message out", async function() {
      await setDataLoss(dataLossRecord(
        "IndexedDB (database was corrupt): Corruption: checksum mismatch: " +
        "/Users/someone/Library/Application Support/000005.ldb"
      ));

      const attributes = await clientAttributes.buildClientAttributes();
      expect(attributes).toContainEqual(
        {key: "idb_data_loss", value: "total:1:checksum_mismatch"}
      );
      expect(JSON.stringify(attributes)).not.toContain("someone");
    });

    it("reports how many times data was lost", async function() {
      await setDataLoss(dataLossRecord("Corruption: checksum mismatch", 14));

      expect(await getDataLossAttribute())
        .toEqual({key: "idb_data_loss", value: "total:14:checksum_mismatch"});
    });

    it("leaves out the data loss if it can't be read", async function() {
      env.browser.storage.local.get = async() => {
        throw new Error("Storage error");
      };

      expect(await getDataLossAttribute()).toBeUndefined();
    });
  });

  describe("addDefaults() trace", function() {
    async function getAddDefaultsAttribute() {
      const attributes = await clientAttributes.buildClientAttributes();
      return attributes.find(a => a.key == "debug_add_defaults");
    }

    it("reports none if addDefaults() never ran", async function() {
      expect(await getAddDefaultsAttribute())
        .toEqual({key: "debug_add_defaults", value: "none"});
    });

    for (const [stored, value] of [
      ["skipped", "skipped"],
      ["running", "running"],
      ["completed:2.346:0", "completed:2:0"],
      ["completed:0.043:0", "completed:0.04:0"],
      ["completed:753.2:2", "completed:800:2"],
      ["interrupted:browser_restarted", "interrupted:browser_restarted"],
      ["interrupted:same_session", "interrupted:same_session"]
    ]) {
      it(`reports ${value} for ${stored}`, async function() {
        await env.browser.storage.local.set(
          {"ewe:debug_add_defaults": stored}
        );

        expect(await getAddDefaultsAttribute())
          .toEqual({key: "debug_add_defaults", value});
      });
    }

    it("leaves out the trace if it can't be read", async function() {
      env.browser.storage.local.get = async() => {
        throw new Error("Storage error");
      };

      expect(await getAddDefaultsAttribute()).toBeUndefined();
    });
  });

  describe("active device count", function() {
    async function getActiveDeviceCountAttribute() {
      const attributes = await clientAttributes.buildClientAttributes();
      return attributes.find(a => a.key === "active_device_count");
    }

    it("reports the count while the flag is on", async function() {
      global.__activeDeviceCountFlag = true;

      expect(await getActiveDeviceCountAttribute())
        .toEqual({key: "active_device_count", value: "1"});
    });

    it("leaves out the count while the flag is off", async function() {
      expect(await getActiveDeviceCountAttribute()).toBeUndefined();
    });
  });
});
