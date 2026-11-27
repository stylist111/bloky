/*
 * This file is part of AdBlock  <https://getadblock.com/>,
 * Copyright (C) 2024-present  Adblock, Inc.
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

import { expect } from "expect";
import { By, until } from "selenium-webdriver";

import {
  isCheckboxPropertyEnabled,
  getDisplayedElement,
  findUrl,
  waitForNotDisplayed,
  clickOnDisplayedElement,
  clickAndSendKeys,
  wait,
} from "@eyeo/test-utils/driver";
import { getOptionsHandle, subscriptionUrl } from "@eyeo/test-utils/extension";
import { resetMockServer } from "@eyeo/test-utils/mock-server";

import {
  initOptionsGeneralTab,
  initOptionsFiltersTab,
  checkSubscriptionsState,
  clickFilterlist,
} from "../../utils/page.js";
import {
  defaultFilterLists,
  languageFilterLists,
  languageOnlyFilterLists,
  aiSummariesFilterList,
} from "../../utils/dataset.js";

const combinedPolishUrl =
  "https://easylist-downloads.adblockplus.org/v3/full/easylistpolish+easylist.txt";

async function setFilterListUrl(url) {
  await clickAndSendKeys("#txtNewSubscriptionUrl", url);
  await clickOnDisplayedElement("#btnNewSubscriptionUrl");
}

export default () => {
  beforeEach(async function () {
    await initOptionsFiltersTab(getOptionsHandle());
  });

  it("shows the built in language filter list dropdown", async function () {
    const dropdown = await getDisplayedElement("#language_select");
    const actualLanguageLists = [];
    const hiddenLanguageListNames = [];
    for (const option of await dropdown.findElements(By.css("option"))) {
      const name = await option.getAttribute("value");
      if (!name) {
        continue;
      }

      // A new install gets EasyList plus language-only lists, so the lists
      // that also include EasyList are hidden
      if (await option.getAttribute("hidden")) {
        hiddenLanguageListNames.push(name);
        continue;
      }

      const text = await option.getText();
      actualLanguageLists.push({ name, text });
    }

    expect(actualLanguageLists).toEqual(
      languageOnlyFilterLists.map(({ name, text }) => ({ name, text })),
    );
    expect(hiddenLanguageListNames).toEqual(languageFilterLists.map(({ name }) => name));
  });

  it("updates all filter lists", async function () {
    this.timeout(60000); // Updating all filter list may take longer depending on network conditions

    const defaultEnabledFilterLists = defaultFilterLists.filter(({ enabled }) => enabled);
    await checkSubscriptionsState(defaultEnabledFilterLists, { timeout: 20000, regexp: /ago/ });

    await clickOnDisplayedElement("#btnUpdateNow");
    await checkSubscriptionsState(defaultEnabledFilterLists, {
      timeout: 10000,
      regexp: /right now/,
    });
    await checkSubscriptionsState(defaultEnabledFilterLists, {
      timeout: 20000,
      regexp: /seconds ago/,
    });
  });

  it("goes to a filter list source page", async function () {
    const aaUrl =
      extension.manifestVersion === 2
        ? "https://easylist-downloads.adblockplus.org/exceptionrules.txt"
        : "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt";

    const enableAdvancedUser = async () => {
      const advancedUserEnabled = await isCheckboxPropertyEnabled("#enable_show_advanced_options");
      if (!advancedUserEnabled) {
        await clickOnDisplayedElement("span:has(> #enable_show_advanced_options)");
        await wait(
          async () => isCheckboxPropertyEnabled("#enable_show_advanced_options"),
          2000,
          "The advanced user was not enabled after clicking",
        );
      }
      await driver.navigate().refresh();
    };

    await initOptionsGeneralTab(getOptionsHandle());
    await enableAdvancedUser();

    // Serve a small body for the filter list source page. Chromium 151+ takes
    // minutes to render the real multi-MB text file, which blocks WebDriver
    // commands on that tab until the page finishes loading.
    await mockServer.forGet(aaUrl).thenReply(200, "[Adblock Plus 2.0]\n! Mocked filter list\n");

    try {
      await initOptionsFiltersTab(getOptionsHandle());
      await clickOnDisplayedElement("#btnShowLinks");
      await clickOnDisplayedElement('[name="acceptable_ads"] > label a.filter-list-link');
      await findUrl(aaUrl);
    } finally {
      await resetMockServer();
    }
  });

  for (const name of ["anticircumvent", "easylist"]) {
    it(`disables and reenables the ${name} filter list`, async function () {
      const { checkboxSelector } = defaultFilterLists.find((fl) => fl.name === name);

      const flEnabled = await isCheckboxPropertyEnabled(checkboxSelector);
      expect(flEnabled).toEqual(true);

      await clickFilterlist(name, checkboxSelector, false);
      await checkSubscriptionsState([{ name, enabled: false, checkboxSelector }], {
        regexp: /Unsubscribed/,
      });

      if (name === "easylist") {
        const mainInfo = await getDisplayedElement("#easylist_info > b");
        expect(await mainInfo.getText()).toEqual(
          "AdBlock uses EasyList to block ads on most websites.",
        );
        const otherInfo = await getDisplayedElement("#easylist_info > span");
        expect(await otherInfo.getText()).toEqual(
          'We recommend keeping it on. If you unsubscribed by accident, please select "EasyList" now to block more ads.',
        );
      }

      await driver.sleep(1000); // Clicking right after unsubscribed may be ineffective
      await clickFilterlist(name, checkboxSelector, true);
      await checkSubscriptionsState([{ name, enabled: true, checkboxSelector }], {
        regexp: /updated|Subscribed/,
      });
    });
  }

  it("shows the AI search summaries filter list first under Other Filter Lists", async function () {
    const { name, text, checkboxSelector } = aiSummariesFilterList;

    // New filter lists are pinned to the top of the section
    const firstRow = await getDisplayedElement("#other_filter_lists [name]");
    expect(await firstRow.getAttribute("name")).toEqual(name);

    const titleElem = await getDisplayedElement(`[name="${name}"] > label h1`);
    expect(await titleElem.getText()).toEqual(text);

    // The explanation keeps its casing ("AI"), unlike the other explanations
    const explanationElem = await getDisplayedElement(`[name="${name}"] .extra-info`);
    expect(await explanationElem.getText()).toEqual(
      "removes AI-generated summaries at the top of search results",
    );

    const flEnabled = await isCheckboxPropertyEnabled(checkboxSelector);
    expect(flEnabled).toEqual(false);
  });

  it("enables and disables the AI search summaries filter list", async function () {
    const { name, checkboxSelector } = aiSummariesFilterList;

    await clickFilterlist(name, checkboxSelector, true);
    await checkSubscriptionsState([{ name, enabled: true, checkboxSelector }], {
      timeout: 5000,
      regexp: /updated|Subscribed|Fetching/,
    });

    await driver.sleep(1000); // Clicking right after subscribed may be ineffective
    await clickFilterlist(name, checkboxSelector, false);
    await checkSubscriptionsState([{ name, enabled: false, checkboxSelector }], {
      regexp: /Unsubscribed/,
    });
  });

  it("adds and removes a language filter list", async function () {
    // ABPVN List
    const name = "03648752-31EE-4FD0-85C1-20B07C5551C3";
    const { checkboxSelector } = languageOnlyFilterLists.find((fl) => fl.name === name);
    const easylist = defaultFilterLists.find((fl) => fl.name === "easylist");

    await clickOnDisplayedElement(`#language_select > option[value="${name}"]`);
    await checkSubscriptionsState([{ name, enabled: true, checkboxSelector }], {
      regexp: /updated|Subscribed|Fetching/,
    });
    // EasyList, which it requires, was already there and stays subscribed
    expect(await isCheckboxPropertyEnabled(easylist.checkboxSelector)).toEqual(true);

    await driver.sleep(1500); // Clicking right after subscribed may be ineffective
    await clickFilterlist(name);
    await waitForNotDisplayed(`[name="${name}"]`);
  });

  it("adds EasyList back with a language filter list that requires it", async function () {
    // ABPVN List
    const name = "03648752-31EE-4FD0-85C1-20B07C5551C3";
    const { checkboxSelector } = languageOnlyFilterLists.find((fl) => fl.name === name);
    const easylist = defaultFilterLists.find((fl) => fl.name === "easylist");

    await clickFilterlist(easylist.name, easylist.checkboxSelector, false);
    await getDisplayedElement("#easylist_info");

    await driver.sleep(1000); // Selecting right after unsubscribed may be ineffective
    await clickOnDisplayedElement(`#language_select > option[value="${name}"]`);
    await checkSubscriptionsState(
      [
        { name, enabled: true, checkboxSelector },
        { name: easylist.name, enabled: true, checkboxSelector: easylist.checkboxSelector },
      ],
      { timeout: 5000, regexp: /updated|Subscribed|Fetching/ },
    );
    await waitForNotDisplayed("#easylist_info");

    // Cleanup
    await driver.sleep(1500); // Clicking right after subscribed may be ineffective
    await clickFilterlist(name);
    await waitForNotDisplayed(`[name="${name}"]`);
  });

  it("adds and removes a filter list via URL", async function () {
    const name = `url:${subscriptionUrl}`;
    const checkboxSelector = "#customFilterList_1";

    await setFilterListUrl(subscriptionUrl);
    await checkSubscriptionsState([{ name, enabled: true, checkboxSelector }], {
      regexp: /updated|Subscribed|Fetching/,
    });

    await clickFilterlist(name, checkboxSelector, false);
    await clickOnDisplayedElement(`[name="${name}"] a.remove_filterList`);
    await waitForNotDisplayed(`[name="${name}"]`);
  });

  // Checks that EasyList Polish and EasyList were added in place of the
  // combined list, without a row for it, and removes EasyList Polish again
  async function checkCombinedListReplaced(combinedUrl) {
    // EasyList Polish+EasyList
    const combinedName = "3D2C09D0-DF1C-4C8E-9947-A23DCEAF8F8B";
    // EasyList Polish
    const name = "9F743FCD-801B-41D0-830F-5A4EA995216E";
    const { checkboxSelector } = languageOnlyFilterLists.find((fl) => fl.name === name);
    const easylist = defaultFilterLists.find((fl) => fl.name === "easylist");

    await checkSubscriptionsState(
      [
        { name, enabled: true, checkboxSelector },
        { name: easylist.name, enabled: true, checkboxSelector: easylist.checkboxSelector },
      ],
      { timeout: 5000, regexp: /updated|Subscribed|Fetching/ },
    );
    await waitForNotDisplayed(`[name="${combinedName}"]`);
    await waitForNotDisplayed(`[name="url:${combinedUrl}"]`);

    // Cleanup
    await driver.sleep(1500); // Clicking right after subscribed may be ineffective
    await clickFilterlist(name);
    await waitForNotDisplayed(`[name="${name}"]`);
  }

  it("adds the filter lists a combined language filter list includes via URL", async function () {
    await setFilterListUrl(combinedPolishUrl);
    await checkCombinedListReplaced(combinedPolishUrl);
  });

  it("adds the filter lists a combined language filter list includes via a subscribe link", async function () {
    // Like a subscribe link on a website, which asks for confirmation first
    await driver.executeScript(
      (url) =>
        browser.runtime.sendMessage({
          type: "subscriptions.add",
          url,
          title: "EasyList Polish+EasyList",
          confirm: true,
        }),
      combinedPolishUrl,
    );
    await driver.wait(until.alertIsPresent(), 5000);
    await (await driver.switchTo().alert()).accept();

    await checkCombinedListReplaced(combinedPolishUrl);
  });

  it("displays an error for invalid filter list via URL", async function () {
    const invalidSubscriptionUrl = "invalid.txt";
    const name = `url:${invalidSubscriptionUrl}`;

    await setFilterListUrl(invalidSubscriptionUrl);

    const alert = await driver.switchTo().alert();
    expect(await alert.getText()).toEqual("Failed to fetch this filter!");
    await alert.accept();
    await waitForNotDisplayed(`[name="${name}"]`);
  });
};
