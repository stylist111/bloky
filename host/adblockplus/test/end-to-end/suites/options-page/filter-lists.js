/*
 * This file is part of Adblock Plus <https://adblockplus.org/>,
 * Copyright (C) 2024-present eyeo GmbH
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

import { expect } from "expect";

import {
  isCheckboxPropertyEnabled,
  getDisplayedElement,
  clickOnDisplayedElement,
  findUrl,
  clickAndSendKeys,
  waitForNotDisplayed,
  wait
} from "@eyeo/test-utils/driver";
import {
  getOptionsHandle,
  subscriptionUrl,
  removeAllFilters
} from "@eyeo/test-utils/extension";
import { resetMockServer } from "@eyeo/test-utils/mock-server";
import {
  easylistFilter,
  customBlockingFilter
} from "@eyeo/test-utils/host-filters";

import {
  initOptionsAdvancedTab,
  initOptionsGeneralTab,
  getFLSelectors,
  clickFLCheckboxAndCheck,
  getLanguageFilterLists,
  addLanguageFilterList,
  removeLanguageFilterList,
  addCustomFilters,
  getCustomFilters,
  deleteCustomFilters,
  clickOnCustomFilterToggleAndCheck,
  getTooltipMsg,
  manageFilterListsError,
  getElemTextSafe,
  checkSubscriptionsState,
  changeLanguageFilterList,
  clickFLAndCheck,
  isFLInCorrectState
} from "../../utils/page.js";
import {
  getDefaultFilterLists,
  getBuiltinFilterLists,
  freeFilterLists,
  aiSummariesFilterList
} from "../../utils/dataset.js";

// A filter list that was just added or turned on may still be updating
const addedListStateOptions = {
  timeout: 5000,
  regexp: /Just now|minutes ago|Updating/
};

// A filter list toggle flips before the background handles the click
async function waitForBackgroundState(name, enable) {
  await wait(
    () => isFLInCorrectState(name, { enable }),
    3000,
    `"${name}" wasn't ${enable ? "enabled" : "disabled"} in the background`
  );
}

// Removes the given filter lists and adds or enables EasyList through the
// background, so that it also works after a test failed part way
async function restoreEasyListOnly(titles) {
  await driver.executeScript(async (removedTitles) => {
    const send = (message) => browser.runtime.sendMessage(message);
    const subscriptions = await send({ type: "subscriptions.get" });
    for (const { title, url } of subscriptions) {
      if (removedTitles.includes(title)) {
        await send({ type: "subscriptions.remove", url });
      }
    }

    const easylist = subscriptions.find(({ title }) => title === "EasyList");
    if (!easylist) {
      const recommendations = await send({
        type: "subscriptions.getRecommendations"
      });
      const { url } = recommendations.find(({ title }) => title === "EasyList");
      await send({ type: "subscriptions.add", url });
    } else if (easylist.disabled) {
      await send({
        type: "subscriptions.toggle",
        keepInstalled: true,
        url: easylist.url
      });
    }
  }, titles);
}

const combinedPolishUrl =
  "https://easylist-downloads.adblockplus.org/v3/full/easylistpolish+easylist.txt";

async function setFilterListUrl(url) {
  await clickOnDisplayedElement("#filterlist-by-url-wrap");
  await clickAndSendKeys("#import-list-url", url);
  await clickOnDisplayedElement('[data-i18n="options_dialog_import_title"]');
}

export default () => {
  beforeEach(async function () {
    await initOptionsAdvancedTab(getOptionsHandle());
  });

  after(async function () {
    await initOptionsGeneralTab(getOptionsHandle());
    await removeAllFilters();
  });

  it("shows the built in filter list dropdown", async function () {
    const languageElems = await getLanguageFilterLists(false);

    const actualFilterLists = [];
    for (const elem of languageElems) {
      let text = await getElemTextSafe(elem);
      if (!text) {
        // premium filterlists are not shown, so they return an empty string
        continue;
      } else if (text === "LANGUAGE FILTER LISTS") {
        // This is a UI label, not a filterlist
        continue;
      } else if (text.startsWith("IndianList (")) {
        // The Indian list's title has non-ASCII language names, which vary
        // across E2E environments, so only the list name is compared. See
        // getBuiltinFilterLists()
        text = "IndianList";
      }

      actualFilterLists.push(text);
    }

    const expectedFilterLists = getBuiltinFilterLists(
      extension.manifestVersion
    );
    expect(actualFilterLists).toEqual(expectedFilterLists);
  });

  it("goes to a filter list source page", async function () {
    const name = "Allow nonintrusive advertising";
    const aaUrl =
      extension.manifestVersion === 2
        ? "https://easylist-downloads.adblockplus.org/exceptionrules.txt"
        : "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt";

    // Serve a small body for the filter list source page. Chromium 151+ takes
    // minutes to render the real multi-MB text file, which blocks WebDriver
    // commands on that tab until the page finishes loading.
    await mockServer
      .forGet(aaUrl)
      .thenReply(200, "[Adblock Plus 2.0]\n! Mocked filter list\n");

    try {
      const { gear, sourceLink } = getFLSelectors(name);
      await clickOnDisplayedElement(gear);
      await clickOnDisplayedElement(sourceLink);

      await findUrl(aaUrl);
    } finally {
      await resetMockServer();
    }
  });

  it("disables and reenables a filter list - advanced tab", async function () {
    const name = "EasyList";
    const { toggle } = getFLSelectors(name);

    // Check default state
    const enabled = await isCheckboxPropertyEnabled(toggle);
    expect({ name, enabled }).toEqual({ name, enabled: true });

    // Disable FL
    await clickFLCheckboxAndCheck(toggle, {
      enable: false,
      isToggle: true,
      name
    });

    // Reenable FL
    await clickFLCheckboxAndCheck(toggle, {
      enable: true,
      isToggle: true,
      name
    });

    await checkSubscriptionsState([{ name, enabled: true }], {
      timeout: 5000
    });
  });

  it("enables and disables a filter list - general tab", async function () {
    const { name } = freeFilterLists[0];

    await initOptionsGeneralTab(getOptionsHandle());
    await clickFLAndCheck(name, { enable: true });
    await clickFLAndCheck(name, { enable: false });
  });

  it("shows the AI search summaries filter list first with a New label - general tab", async function () {
    const { name, title, type } = aiSummariesFilterList;

    await initOptionsGeneralTab(getOptionsHandle());

    // Features marked as new are pinned to the top of the free features
    const firstRow = await getDisplayedElement(
      "#free-list-table li[aria-label]"
    );
    expect(await firstRow.getAttribute("aria-label")).toEqual(name);
    expect(await firstRow.getAttribute("data-recommended")).toEqual(type);

    const newLabel = await getDisplayedElement(
      `#free-list-table li[data-recommended="${type}"] .label.new`
    );
    // The label is rendered in uppercase via CSS
    expect((await newLabel.getText()).toLowerCase()).toEqual("new");

    // Enabling it subscribes to the filter list
    await clickFLAndCheck(name, { enable: true });
    await checkSubscriptionsState([{ name: title, enabled: true }], {
      timeout: 5000,
      regexp: /Just now|minutes ago|Updating/
    });

    // Disabling it removes the subscription again
    await initOptionsGeneralTab(getOptionsHandle());
    await clickFLAndCheck(name, { enable: false });
    await initOptionsAdvancedTab(getOptionsHandle());
    await waitForNotDisplayed(getFLSelectors(title).filterlist, {
      timeout: 5000
    });
  });

  it("changes the default language filter list", async function () {
    const defaultLangName = "English";
    const changedLangName = "Deutsch";

    await initOptionsGeneralTab(getOptionsHandle());
    // Deutsch requires EasyList, so English stays after the change
    await changeLanguageFilterList(defaultLangName, changedLangName, {
      isBeforeRequired: true
    });
    // Cleanup
    await removeLanguageFilterList(changedLangName);
  });

  it("adds and removes a built in language filter list", async function () {
    const langNameAdvancedTab = "EasyList Polish";
    const langNameGeneralTab = "polski";

    // Add filterlist on advanced tab
    await addLanguageFilterList(langNameAdvancedTab, {
      isOptionsGeneralTab: false
    });
    // EasyList, which it requires, was already there and stays enabled
    await checkSubscriptionsState(
      [
        { name: "EasyList", enabled: true },
        { name: langNameAdvancedTab, enabled: true }
      ],
      addedListStateOptions
    );

    // Check filterlist was added on general tab
    await initOptionsGeneralTab(getOptionsHandle());
    const { filterlist } = getFLSelectors(langNameGeneralTab, {
      isOptionsGeneralTab: true
    });
    await getDisplayedElement(filterlist);

    // Remove filterlist in general tab
    await removeLanguageFilterList(langNameGeneralTab);
  });

  it("adds or enables the filter lists a language filter list requires", async function () {
    const { filterlist, trashBtn, toggle } = getFLSelectors("EasyList");
    const polishToggle = getFLSelectors("EasyList Polish").toggle;

    try {
      // Remove EasyList, then add Deutsch, which requires it
      await clickOnDisplayedElement(trashBtn, { timeout: 4000 });
      await waitForNotDisplayed(filterlist);
      await initOptionsGeneralTab(getOptionsHandle());
      await addLanguageFilterList("Deutsch", { isOptionsGeneralTab: true });
      await checkSubscriptionsState(
        [
          { name: "EasyList", enabled: true },
          { name: "EasyList Germany", enabled: true }
        ],
        addedListStateOptions
      );

      // Disable EasyList, then add polski, which requires it too
      await clickFLCheckboxAndCheck(toggle, {
        enable: false,
        isToggle: true,
        name: "EasyList"
      });
      await waitForBackgroundState("EasyList", false);
      await addLanguageFilterList("EasyList Polish", {
        isOptionsGeneralTab: false
      });
      await checkSubscriptionsState(
        [
          { name: "EasyList", enabled: true },
          { name: "EasyList Polish", enabled: true }
        ],
        addedListStateOptions
      );

      // Disable EasyList and polski, then turn polski back on
      await clickFLCheckboxAndCheck(toggle, {
        enable: false,
        isToggle: true,
        name: "EasyList"
      });
      await waitForBackgroundState("EasyList", false);
      await clickFLCheckboxAndCheck(polishToggle, {
        enable: false,
        isToggle: true,
        name: "EasyList Polish"
      });
      await waitForBackgroundState("EasyList Polish", false);
      await clickFLCheckboxAndCheck(polishToggle, {
        enable: true,
        isToggle: true,
        name: "EasyList Polish"
      });
      await checkSubscriptionsState(
        [
          { name: "EasyList", enabled: true },
          { name: "EasyList Polish", enabled: true }
        ],
        addedListStateOptions
      );
    } finally {
      await restoreEasyListOnly(["EasyList Germany", "EasyList Polish"]);
    }
  });

  it("shows the EasyList notice while EasyList is off", async function () {
    const { filterlist, trashBtn, toggle } = getFLSelectors("EasyList");
    const generalNotice = "#easylist-notice-general";
    const advancedNotice = "#easylist-notice-advanced";
    const turnOnButton = '[data-action="turn-on-easylist"]';

    try {
      // Removing EasyList shows the notice, also without a language list
      await clickOnDisplayedElement(trashBtn, { timeout: 4000 });
      await waitForNotDisplayed(filterlist);
      await getDisplayedElement(advancedNotice, { timeout: 3000 });

      // Its button adds EasyList back
      await clickOnDisplayedElement(`${advancedNotice} ${turnOnButton}`);
      await getDisplayedElement(filterlist, { timeout: 5000 });
      await waitForBackgroundState("EasyList", true);
      await waitForNotDisplayed(advancedNotice, { timeout: 3000 });

      // With Deutsch, turning EasyList off shows the notice in both tabs
      await initOptionsGeneralTab(getOptionsHandle());
      await addLanguageFilterList("Deutsch", { isOptionsGeneralTab: true });
      await initOptionsAdvancedTab(getOptionsHandle());
      await clickFLCheckboxAndCheck(toggle, {
        enable: false,
        isToggle: true,
        name: "EasyList"
      });
      await waitForBackgroundState("EasyList", false);
      const title = await getDisplayedElement(`${advancedNotice} strong`, {
        timeout: 3000
      });
      expect(await title.getText()).toEqual("EasyList is turned off.");
      await initOptionsGeneralTab(getOptionsHandle());
      await getDisplayedElement(generalNotice, { timeout: 3000 });

      // It's still shown when the settings page is opened again
      await driver.navigate().refresh();
      await initOptionsGeneralTab(getOptionsHandle());
      await getDisplayedElement(generalNotice, { timeout: 5000 });

      // Its button turns EasyList back on
      await clickOnDisplayedElement(`${generalNotice} ${turnOnButton}`);
      await waitForBackgroundState("EasyList", true);
      await waitForNotDisplayed(generalNotice, { timeout: 3000 });
      await initOptionsAdvancedTab(getOptionsHandle());
      await waitForNotDisplayed(advancedNotice, { timeout: 3000 });
    } finally {
      await restoreEasyListOnly(["EasyList Germany"]);
    }
  });

  it("removes and adds back a filter list", async function () {
    const name = "EasyList";
    const langName = "English";
    const { filterlist, trashBtn } = getFLSelectors(name);

    // Remove EasyList
    await clickOnDisplayedElement(trashBtn, { timeout: 4000 });
    await waitForNotDisplayed(filterlist);

    // Check no language-specific filters message
    await initOptionsGeneralTab(getOptionsHandle());
    const msgElem = await getDisplayedElement(
      "#blocking-languages-table .empty-placeholder"
    );
    expect(await msgElem.getText()).toEqual(
      "You don't have any language-specific filters."
    );

    // Add EasyList back
    await addLanguageFilterList(langName, { isOptionsGeneralTab: true });

    // Check EasyList on advanced tab
    await checkSubscriptionsState([{ name, enabled: true }], { timeout: 3000 });
  });

  it("adds and removes a filter list via URL", async function () {
    await setFilterListUrl(subscriptionUrl);
    await checkSubscriptionsState([{ name: subscriptionUrl, enabled: true }]);

    const { filterlist, trashBtn } = getFLSelectors(subscriptionUrl);
    await clickOnDisplayedElement(trashBtn);
    await waitForNotDisplayed(filterlist, {
      timeout: 5000,
      displayedTimeout: 1000
    });
  });

  it("adds the filter lists a combined language filter list includes via URL", async function () {
    try {
      await setFilterListUrl(combinedPolishUrl);
      await checkSubscriptionsState(
        [
          { name: "EasyList", enabled: true },
          { name: "EasyList Polish", enabled: true }
        ],
        addedListStateOptions
      );

      const addedUrls = await driver.executeScript(async () => {
        const subscriptions = await browser.runtime.sendMessage({
          type: "subscriptions.get"
        });
        return subscriptions.map(({ url }) => url);
      });
      expect(addedUrls).not.toContain(combinedPolishUrl);
    } finally {
      await restoreEasyListOnly(["EasyList Polish"]);
    }
  });

  it("turns on the filter lists a combined language filter list includes via URL", async function () {
    try {
      // EasyList Polish is installed but turned off
      await driver.executeScript(async (title) => {
        const send = (message) => browser.runtime.sendMessage(message);
        const recommendations = await send({
          type: "subscriptions.getRecommendations"
        });
        const { url } = recommendations.find((each) => each.title === title);
        await send({ type: "subscriptions.add", url, title });
        await send({ type: "subscriptions.toggle", url, keepInstalled: true });
      }, "EasyList Polish");
      await waitForBackgroundState("EasyList Polish", false);

      await setFilterListUrl(combinedPolishUrl);

      await waitForBackgroundState("EasyList Polish", true);
      await checkSubscriptionsState(
        [
          { name: "EasyList", enabled: true },
          { name: "EasyList Polish", enabled: true }
        ],
        addedListStateOptions
      );
    } finally {
      await restoreEasyListOnly(["EasyList Polish"]);
    }
  });

  it("locks the filter lists that a combined language filter list in an admin policy includes", async function () {
    const setPolicy = (urls) =>
      driver.executeScript(
        (value) =>
          browser.runtime.sendMessage({
            type: "prefs.set",
            key: "additional_subscriptions",
            value
          }),
        urls
      );

    try {
      await setPolicy([combinedPolishUrl]);
      await driver.executeScript(
        (url) =>
          browser.runtime.sendMessage({ type: "subscriptions.add", url }),
        combinedPolishUrl
      );
      await driver.navigate().refresh();
      await initOptionsAdvancedTab(getOptionsHandle());

      for (const name of ["EasyList", "EasyList Polish"]) {
        const { filterlist, trashBtn } = getFLSelectors(name);
        const row = await getDisplayedElement(filterlist, { timeout: 5000 });
        expect(await row.getAttribute("class")).toContain("preconfigured");
        await waitForNotDisplayed(trashBtn);
      }
    } finally {
      await setPolicy([]);
      await restoreEasyListOnly(["EasyList Polish"]);
    }
  });

  it("updates all filter lists", async function () {
    // A long timeout is needed because the 'Last Updated' text is changed to 'minutes ago'
    // one minute after installing. When running tests in the CI, more than a minute should
    // already pass before we get to this test, but when running it locally in isolation,
    // it will need more than a minute to run
    const longTimeout = 70000;
    this.timeout(longTimeout + 10000);

    const defaultFilterLists = getDefaultFilterLists(extension.manifestVersion);
    try {
      // Wait for filterlists to be updated "minutes ago". Refreshing because
      // the text does not automatically update from "Just now" to "minutes ago"
      await checkSubscriptionsState(defaultFilterLists, {
        timeout: longTimeout,
        regexp: /minutes ago/,
        refresh: true
      });
      await clickOnDisplayedElement("#update");
      await checkSubscriptionsState(defaultFilterLists, {
        timeout: 5000,
        regexp: /Just now/
      });
    } catch (err) {
      await manageFilterListsError(err);
    }
  });

  it("displays an error for invalid filter list via URL", async function () {
    const invalidSubscriptionUrl = "invalid.txt";

    await setFilterListUrl(invalidSubscriptionUrl);
    const elem = await getDisplayedElement("#filterlist-by-url .error-msg");
    expect(await elem.getText()).toEqual("URL must start with https://.");
  });

  it("adds and removes custom filters", async function () {
    await addCustomFilters([customBlockingFilter]);
    expect(await getCustomFilters()).toContain(customBlockingFilter);

    await deleteCustomFilters();
    expect(await getCustomFilters()).not.toContain(customBlockingFilter);
  });

  it("re-enables Add button after adding a custom filter", async function () {
    await addCustomFilters([customBlockingFilter]);

    await getDisplayedElement("#custom-filters button[disabled]");

    const input = await getDisplayedElement("#custom-filters input");
    await input.sendKeys("a");
    await waitForNotDisplayed("#custom-filters button[disabled]");

    await input.clear();
    await deleteCustomFilters();
  });

  it("displays an error for disabled filters", async function () {
    const name = "EasyList";
    const errorMsg =
      "There are one or more issues with this filter list:\n" +
      "Some filters in this filter list are disabled.\nEnable them";
    const { toggle, tooltip } = getFLSelectors(name);

    // Check that EasyList is enabled
    let enabled = await isCheckboxPropertyEnabled(toggle);
    expect({ name, enabled }).toEqual({ name, enabled: true });

    await addCustomFilters([easylistFilter]);
    // Disable custom filter
    const customSelector = await clickOnCustomFilterToggleAndCheck(
      easylistFilter,
      { enable: false }
    );

    // Check error message
    expect(await getTooltipMsg(tooltip)).toEqual(errorMsg);

    // Reenable custom filter through tooltip link
    await clickOnDisplayedElement(`${tooltip} [data-action="enable-filters"]`);
    await waitForNotDisplayed(tooltip, { timeout: 3000 });
    enabled = await isCheckboxPropertyEnabled(customSelector);
    expect({ easylistFilter, enabled }).toEqual({
      easylistFilter,
      enabled: true
    });
  });
};
