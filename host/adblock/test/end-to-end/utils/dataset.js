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
// The lists that combine a language list with EasyList, which installs from
// before EasyList plus language-only lists are offered, in the order of the
// filter list index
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

// The language-only lists that new installs are offered, in the order of the
// filter list index
export const languageOnlyFilterLists = [
  {
    // Liste AR
    name: "3D60E303-1141-4775-B800-834177922876",
    text: "العربية",
  },
  {
    // IndianList
    name: "9FAA2906-CD5C-4520-BDC4-4E098B7EA228",
    text: "অসমীয়া, বাংলা (ভারত), ગુજરાતી (ભારત), भारतीय, ಕನ್ನಡ, മലയാളം, मराठी, नेपाली, ଓଡ଼ିଆ, ਪੰਜਾਬੀ (ਭਾਰਤ), සිංහල, தமிழ், తెలుగు",
  },
  {
    // Bulgarian list
    name: "1638B159-F64A-4307-84E7-16AB08ED409E",
    text: "български",
  },
  {
    // Global Filters
    name: "02F537E7-0B47-4DBA-BFFA-AE4182E4C31C",
    text: "bosanski, ελληνικά, Filipino, Hrvatski, slovenščina, српски, ภาษาไทย",
  },
  {
    // EasyList Czech and Slovak
    name: "2D8C4D88-34A0-4259-9098-30D28BA674BC",
    text: "čeština, slovenčina",
  },
  {
    // Dandelion Sprout's Nordic Filters
    name: "6D489E8D-E61C-444C-BBC5-44741773ADC2",
    text: "norsk, dansk, íslenska, føroyskt, kalaallisut, svenska, suomi",
  },
  {
    // EasyList Germany
    name: "4337FB2B-A95C-44D5-B78D-11AD40F7711B",
    text: "Deutsch",
  },
  {
    // EasyList Spanish
    name: "C8C1AA76-15B4-4CA3-8A9C-AD38D6AFCAEC",
    text: "español",
  },
  {
    // Liste FR
    name: "8D421590-1A68-4B68-BE50-04E17C09460E",
    text: "français",
  },
  {
    // EasyList Hebrew
    name: "AE0D9320-665E-407D-B692-1A85AE481F34",
    text: "עברית",
  },
  {
    // Hufilter Basic
    name: "EFA20F90-0490-46A4-B105-BD173F7950AA",
    text: "magyar",
  },
  {
    // ABPindo
    name: "A4A32212-E6BD-45F6-AD0F-E0FD18E8537B",
    text: "Bahasa Indonesia, Melayu",
  },
  {
    // EasyList Italy
    name: "2F0A4F0D-DF16-40D0-B0E0-5EB6791EC119",
    text: "italiano",
  },
  {
    // Japanese Filters
    name: "7FCD16F0-6505-4A59-90CD-B49849481B0B",
    text: "日本語",
  },
  {
    // KoreanList
    name: "BCE2062F-0D99-4861-A1F7-E3DFEA6DAB69",
    text: "한국어",
  },
  {
    // EasyList Lithuania
    name: "E89B3C08-2DED-40EA-8EE1-339B90D7B451",
    text: "lietuvių kalba",
  },
  {
    // Latvian List
    name: "51893C6C-F39E-43C5-A2EF-9545E388A2CE",
    text: "latviešu valoda",
  },
  {
    // EasyList Dutch
    name: "CB94E27D-6CD1-4DB9-83D9-6B7F1A3555F6",
    text: "Nederlands",
  },
  {
    // EasyList Polish
    name: "9F743FCD-801B-41D0-830F-5A4EA995216E",
    text: "polski",
  },
  {
    // EasyList Portuguese
    name: "A41441EE-BF7C-4A48-9A43-42CCEA2B2A1D",
    text: "português",
  },
  {
    // ROList
    name: "99166908-5FDA-4F9E-8C4C-70BB4DEEFC08",
    text: "română",
  },
  {
    // RU, UA, UZ, KZ
    name: "879ECB9D-8935-4506-939E-5BBB7DD09402",
    text: "Русский, українська, o’zbek, Қазақ тілі",
  },
  {
    // Turkish Filters
    name: "C5238877-8B59-4CC5-AE7F-F8714A5452D1",
    text: "Türkçe",
  },
  {
    // ABPVN List
    name: "03648752-31EE-4FD0-85C1-20B07C5551C3",
    text: "Tiếng Việt",
  },
  {
    // EasyList China
    name: "1D7F590C-B752-4BA0-9473-6A26DE1326B1",
    text: "中文",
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
