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

const addTestId = (el) => ({ ...el, testId: `filters_${el.name}` });
const addTestIdAndCheckboxSelector = (el) => ({
  ...el,
  testId: `filters_${el.name}`,
  checkboxSelector: `[data-testid="filters_${el.name}"]`,
});
// In the order of the filter list index
export const languageFilterLists = [
  {
    // Liste AR+Liste FR+EasyList
    name: "684A25C6-6B5D-458A-8A2B-BAC0A12B0B15",
    text: "العربية + EasyList",
  },
  {
    // IndianList+EasyList
    name: "25A31255-AB36-48A4-9086-06192DE71119",
    text: "অসমীয়া, বাংলা (ভারত), ગુજરાતી (ભારત), भारतीय, ಕನ್ನಡ, മലയാളം, मराठी, नेपाली, ଓଡ଼ିଆ, ਪੰਜਾਬੀ (ਭਾਰਤ), සිංහල, தமிழ், తెలుగు + EasyList",
  },
  {
    // Bulgarian list+EasyList
    name: "E22C3B40-DC90-49D7-8BF5-E60904AB159A",
    text: "български + EasyList",
  },
  {
    // Global Filters+EasyList
    name: "EF6F4884-47DB-46A5-AAF8-8EB819D8D4D8",
    text: "bosanski, ελληνικά, Filipino, Hrvatski, slovenščina, српски, ภาษาไทย + EasyList",
  },
  {
    // EasyList Czech and Slovak+EasyList
    name: "4B6CE485-30AB-4213-AD17-504B3F2D2825",
    text: "čeština, slovenčina + EasyList",
  },
  {
    // Dandelion Sprout's Nordic Filters+EasyList
    name: "96932CD9-6DDF-4D97-B92F-FDF747B6FAA2",
    text: "norsk, dansk, íslenska, føroyskt, kalaallisut, svenska, suomi + EasyList",
  },
  {
    // EasyList Germany+EasyList
    name: "0CD3D105-D3B3-4652-8489-94163DE9A08F",
    text: "Deutsch + EasyList",
  },
  {
    // EasyList Spanish+EasyList
    name: "C3D13A19-3E8D-41F5-AD64-0F3B36DDE128",
    text: "español + EasyList",
  },
  {
    // Liste FR+EasyList
    name: "2CEA1481-C29C-44F1-A084-A2A019533797",
    text: "français + EasyList",
  },
  {
    // EasyList Hebrew+EasyList
    name: "07549D8B-F06F-4D9D-A567-929AA59E9D1D",
    text: "עברית + EasyList",
  },
  {
    // Hufilter Basic+EasyList
    name: "88D3F7EA-D99E-43C6-92E0-D89C8A0E7EA9",
    text: "magyar + EasyList",
  },
  {
    // ABPindo+EasyList
    name: "B7D76369-DD19-4602-80E8-2E32DDB490AC",
    text: "Bahasa Indonesia, Melayu + EasyList",
  },
  {
    // EasyList Italy+EasyList
    name: "BBC07C05-66F1-42EC-BD4D-7AD495FAC84B",
    text: "italiano + EasyList",
  },
  {
    // Japanese Filters+EasyList
    name: "361001BD-8F57-4736-97B1-F332C3D79E5D",
    text: "日本語 + EasyList",
  },
  {
    // KoreanList+EasyList
    name: "2708BCB7-2E45-41BC-B517-1730CF532F89",
    text: "한국어 + EasyList",
  },
  {
    // EasyList Lithuania+EasyList
    name: "CBE50FA2-DE3F-480C-B1D7-04289391C033",
    text: "lietuvių kalba + EasyList",
  },
  {
    // Latvian List+EasyList
    name: "950C88EA-2DD1-42E3-B2A2-2DF2ED15563A",
    text: "latviešu valoda + EasyList",
  },
  {
    // EasyList Dutch+EasyList
    name: "A4B88FB6-E5E5-417F-8A49-20B8244995FD",
    text: "Nederlands + EasyList",
  },
  {
    // EasyList Polish+EasyList
    name: "3D2C09D0-DF1C-4C8E-9947-A23DCEAF8F8B",
    text: "polski + EasyList",
  },
  {
    // EasyList Portuguese+EasyList
    name: "14DF7BE6-9675-4E07-987A-D8A1000F9FEF",
    text: "português + EasyList",
  },
  {
    // ROList+EasyList
    name: "EEEF75EC-B2B4-49F4-BC49-17B08266F334",
    text: "română + EasyList",
  },
  {
    // RU, UA, UZ, KZ+EasyList
    name: "1B5F78CA-8B30-4BDF-B0A3-451CB2202984",
    text: "Русский, українська, o’zbek, Қазақ тілі + EasyList",
  },
  {
    // Turkish Filters+EasyList
    name: "D99D3350-7F11-43E1-87CB-FDE0C78E8CD6",
    text: "Türkçe + EasyList",
  },
  {
    // ABPVN List+EasyList
    name: "1C571EC7-6E52-47CC-B04A-4B3008D0AEBE",
    text: "Tiếng Việt + EasyList",
  },
  {
    // EasyList China+EasyList
    name: "9BD3EA2F-889D-4CC3-B680-CF484F2BD1B9",
    text: "中文 + EasyList",
  },
].map(addTestIdAndCheckboxSelector);

export const defaultFilterLists = [
  {
    name: "acceptable_ads",
    text: "Acceptable Ads",
    enabled: true,
  },
  {
    name: "acceptable_ads_privacy",
    text: "Only allow ads without third-party tracking",
    enabled: false,
  },
  {
    name: "anticircumvent",
    text: "Anti-Circumvention filters",
    enabled: true,
  },
  {
    name: "easylist",
    checkboxSelector: "#adblockFilterList_3",
    text: "EasyList",
    enabled: true,
  },
  {
    name: "free_distraction_control",
    text: "Basic Distraction Control",
    enabled: false,
  },
  {
    name: "warning_removal",
    text: "Adblock Warning Removal list",
    enabled: false,
  },
  {
    name: "antisocial",
    text: "Antisocial filter list",
    enabled: false,
  },
  {
    name: "bitcoin_mining_protection",
    text: "Cryptocurrency (Bitcoin) Mining Protection List",
    enabled: false,
  },
  {
    name: "easyprivacy",
    text: "EasyPrivacy (privacy protection)",
    enabled: false,
  },
  {
    name: "annoyances",
    text: "Fanboy's Annoyances",
    enabled: false,
  },
  {
    name: "fb_notifications",
    text: "Fanboy's Notifications (blocks in-page pop-ups, social media and related widgets, and other annoyances)",
    enabled: false,
  },
].map(addTestIdAndCheckboxSelector);

export const premiumFilterLists = [
  { checkboxSelector: "#distraction-control", text: "Distraction Control" },
  { checkboxSelector: "#cookies-premium", text: "Cookie Consent Cutter" },
].map(addTestId);

export const premiumPopupToggleItems = [
  { name: "cookies-premium", action: "confirmCookie" },
  { name: "distraction-control", action: "confirmDistractions" },
].map(addTestId);

/**
 * The free "Hide AI search summaries" filter list and its popup toggle
 * section, shown once the list is a recommended subscription and the option
 * is rolled out to the user.
 */
export const aiSummariesFilterList = {
  // Not part of defaultFilterLists: the row is hidden outside the rollout
  ...addTestIdAndCheckboxSelector({
    name: "ai_summaries",
    text: "Hide AI search summaries",
    enabled: false,
  }),
  // Popup toggle section (free, with a confirmation page like the premium ones)
  popupSectionSelector: '[data-name="aiSummaries"]',
  popupTitle: "Hide AI Summaries",
  popupSubtitle: "Hide AI-generated summaries in search results",
  popupToggleSelector: '[data-name="ai_summaries"]',
  popupConfirmActionSelector: '[data-action="confirmAiSummaries"] > button',
};
