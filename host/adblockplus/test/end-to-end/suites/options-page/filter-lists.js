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
  waitForNotDisplayed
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
  setAiSummariesRollout
} from "../../utils/page.js";
import {
  getDefaultFilterLists,
  getBuiltinFilterLists,
  freeFilterLists,
  aiSummariesFilterList
} from "../../utils/dataset.js";

async function setFilterListUrl(url) {
  await clickOnDisplayedElement("#filterlist-by-url-wrap");
  await clickAndSendKeys("#import-list-url", url);
  await clickOnDisplayedElement('[data-i18n="options_dialog_import_title"]');
}

export default () => {
  before(async function () {
    // The AI search summaries option is only shown to users in the rollout
    await setAiSummariesRollout(true);
  });

  after(async function () {
    await setAiSummariesRollout(false);
  });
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
      } else if (text.startsWith("IndianList+EasyList")) {
        // See getBuiltinFilterLists()
        text = "IndianList+EasyList";
      } else if (text.startsWith("IndianList (")) {
        // Same as above, for the language-only Indian list. Its title has the
        // same non-ASCII language names, which vary across E2E environments,
        // so only the list name is compared. See getBuiltinFilterLists()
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
    const changedLangName = "Deutsch + English";

    await initOptionsGeneralTab(getOptionsHandle());
    await changeLanguageFilterList(defaultLangName, changedLangName);
    // Cleanup
    await changeLanguageFilterList(changedLangName, defaultLangName);
  });

  it("adds and removes a built in language filter list", async function () {
    const langNameAdvancedTab = "EasyList Polish+EasyList";
    const langNameGeneralTab = "polski + English";

    // Add filterlist on advanced tab
    await addLanguageFilterList(langNameAdvancedTab, {
      isOptionsGeneralTab: false
    });

    // Check filterlist was added on general tab
    await initOptionsGeneralTab(getOptionsHandle());
    const { filterlist } = getFLSelectors(langNameGeneralTab, {
      isOptionsGeneralTab: true
    });
    await getDisplayedElement(filterlist);

    // Remove filterlist in general tab
    await removeLanguageFilterList(langNameGeneralTab);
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
