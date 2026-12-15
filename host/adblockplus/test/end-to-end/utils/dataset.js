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

import {
  clickOnDisplayedElement,
  waitForNotDisplayed
} from "@eyeo/test-utils/driver";

export function getDefaultFilterLists(manifestVersion) {
  return [
    {
      name: manifestVersion === 3 ? "ABP filters (compliance)" : "ABP filters",
      enabled: true
    },
    { name: "EasyList", enabled: true },
    { name: "Allow nonintrusive advertising", enabled: true }
  ];
}

export function getBuiltinFilterLists(manifestVersion) {
  return [
    `${aiSummariesFilterList.title} (${aiSummariesFilterList.name})`,
    manifestVersion === 3
      ? "ABP filters (compliance) (ABP Anti-Circumvention Filter List)"
      : "ABP filters (ABP Anti-Circumvention Filter List)",
    "Fanboy's Notifications Blocking List (Block push notifications)",
    "EasyPrivacy (Block additional tracking)",
    "Fanboy's Social Blocking List (Block social media icons tracking)",
    "Free - Distraction Control (Basic distraction control)",
    // New installs get EasyList plus language-only lists, so the lists that
    // combine a language list with EasyList are hidden
    "EasyList (English)",
    "Liste AR (العربية)",
    // Some non-ascii characters of the Indian list titles seem to vary on
    // different environments. Simplifying the title as a workaround
    "IndianList",
    "Bulgarian list (български)",
    "Global Filters (bosanski, ελληνικά, Filipino, Hrvatski, slovenščina, српски, ภาษาไทย)",
    "EasyList Czech and Slovak (čeština, slovenčina)",
    "Dandelion Sprout's Nordic Filters (norsk, dansk, íslenska, føroyskt, kalaallisut, svenska, suomi)",
    "EasyList Germany (Deutsch)",
    "EasyList Spanish (español)",
    "Liste FR (français)",
    "EasyList Hebrew (עברית)",
    "Hufilter Basic (magyar)",
    "ABPindo (Bahasa Indonesia, Melayu)",
    "EasyList Italy (italiano)",
    "Japanese Filters (日本語)",
    "KoreanList (한국어)",
    "EasyList Lithuania (lietuvių kalba)",
    "Latvian List (latviešu valoda)",
    "EasyList Dutch (Nederlands)",
    "EasyList Polish (polski)",
    "EasyList Portuguese (português)",
    "ROList (română)",
    "RU, UA, UZ, KZ (Русский, українська, o’zbek, Қазақ тілі)",
    "Turkish Filters (Türkçe)",
    "ABPVN List (Tiếng Việt)",
    "EasyList China (中文)"
  ];
}

export const premiumLinkButtons = [
  { selector: "#premium-upgrade-description > a", text: "Learn more" },
  {
    selector: '.premium-banner-container [data-i18n="options_upgrade_button"]',
    text: "Upgrade"
  },
  {
    selector: '#content-general [data-i18n="options_upgrade_button"]',
    text: "Upgrade"
  }
];

export const premiumToggles = [
  { name: "cookie", selector: "#premium-cookie-toggle svg", enabled: "false" },
  {
    name: "distractions",
    selector: "#premium-distractions-toggle svg",
    enabled: "true"
  }
];

export const premiumFilterLists = [
  {
    name: "Block cookie consent pop-ups",
    enabled: false,
    async stepsAfterClick(enable) {
      if (enable) {
        const btnSelector = "button[data-action='add-subscription']";
        await clickOnDisplayedElement(btnSelector);

        // Wait for the double opt-in dialog and backdrop to disappear before
        // proceeding to the next steps
        await waitForNotDisplayed(btnSelector);
        await waitForNotDisplayed("#dialog-background");
      }
    }
  },
  { name: "Enhanced distraction control", enabled: true }
];

export const freeFilterLists = [
  { name: "Block social media icons tracking", enabled: false }
];

/**
 * The free "Hide AI search summaries" filter list. Its toggle is shown in
 * the General tab and in the popup once the list is a recommended
 * subscription.
 */
export const aiSummariesFilterList = {
  // Row title in the General tab
  name: "Hide AI search summaries",
  // Toggle title in the popup
  popupTitle: "Hide AI summaries",
  // Raw filter list title, as shown in the Advanced tab
  title: "AI Search Summaries Filter List",
  type: "ai-summaries",
  popupContainerSelector: "#page-free-controls",
  popupToggleSelector: "#ai-summaries-toggle svg"
};
