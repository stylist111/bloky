/*
 * This file is part of AdBlock  <https://getadblock.com/>,
 * Copyright (C) 2013-present  Adblock, Inc.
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

const typeAds = [
  // ar
  "684A25C6-6B5D-458A-8A2B-BAC0A12B0B15",
  // as, bn, gu, hi, kn, ml, mr, ne, or, pa, si, te
  "25A31255-AB36-48A4-9086-06192DE71119",
  // bg
  "E22C3B40-DC90-49D7-8BF5-E60904AB159A",
  // bs, el, hr, sl, sr, th
  "EF6F4884-47DB-46A5-AAF8-8EB819D8D4D8",
  // cs, sk
  "4B6CE485-30AB-4213-AD17-504B3F2D2825",
  // da, fi, fo, is, kl, nb, nn, no, sv
  "96932CD9-6DDF-4D97-B92F-FDF747B6FAA2",
  // de
  "0CD3D105-D3B3-4652-8489-94163DE9A08F",
  // en
  "8C13E995-8F06-4927-BEA7-6C845FB7EEBF",
  // es
  "C3D13A19-3E8D-41F5-AD64-0F3B36DDE128",
  // fr
  "2CEA1481-C29C-44F1-A084-A2A019533797",
  // he
  "07549D8B-F06F-4D9D-A567-929AA59E9D1D",
  // hu
  "88D3F7EA-D99E-43C6-92E0-D89C8A0E7EA9",
  // id, ms
  "B7D76369-DD19-4602-80E8-2E32DDB490AC",
  // it
  "BBC07C05-66F1-42EC-BD4D-7AD495FAC84B",
  // ja
  "361001BD-8F57-4736-97B1-F332C3D79E5D",
  // ko
  "2708BCB7-2E45-41BC-B517-1730CF532F89",
  // lt
  "CBE50FA2-DE3F-480C-B1D7-04289391C033",
  // lv
  "950C88EA-2DD1-42E3-B2A2-2DF2ED15563A",
  // nl
  "A4B88FB6-E5E5-417F-8A49-20B8244995FD",
  // pl
  "3D2C09D0-DF1C-4C8E-9947-A23DCEAF8F8B",
  // pt
  "14DF7BE6-9675-4E07-987A-D8A1000F9FEF",
  // ro
  "EEEF75EC-B2B4-49F4-BC49-17B08266F334",
  // ru, uk
  "1B5F78CA-8B30-4BDF-B0A3-451CB2202984",
  // tr
  "D99D3350-7F11-43E1-87CB-FDE0C78E8CD6",
  // vi
  "1C571EC7-6E52-47CC-B04A-4B3008D0AEBE",
  // zh
  "9BD3EA2F-889D-4CC3-B680-CF484F2BD1B9",
];

// The language parts of the "+EasyList" lists above, without EasyList
const typeAdsLanguageOnly = [
  // Liste AR (ar)
  "3D60E303-1141-4775-B800-834177922876",
  // IndianList (as, bn, gu, hi, kn, ml, mr, ne, or, pa, si, te)
  "9FAA2906-CD5C-4520-BDC4-4E098B7EA228",
  // Bulgarian list (bg)
  "1638B159-F64A-4307-84E7-16AB08ED409E",
  // Global Filters (bs, el, hr, sl, sr, th)
  "02F537E7-0B47-4DBA-BFFA-AE4182E4C31C",
  // EasyList Czech and Slovak (cs, sk)
  "2D8C4D88-34A0-4259-9098-30D28BA674BC",
  // Dandelion Sprout's Nordic Filters (da, fi, fo, is, kl, nb, nn, no, sv)
  "6D489E8D-E61C-444C-BBC5-44741773ADC2",
  // EasyList Germany (de)
  "4337FB2B-A95C-44D5-B78D-11AD40F7711B",
  // EasyList Spanish (es)
  "C8C1AA76-15B4-4CA3-8A9C-AD38D6AFCAEC",
  // Liste FR (fr)
  "8D421590-1A68-4B68-BE50-04E17C09460E",
  // EasyList Hebrew (he)
  "AE0D9320-665E-407D-B692-1A85AE481F34",
  // Hufilter Basic (hu)
  "EFA20F90-0490-46A4-B105-BD173F7950AA",
  // ABPindo (id, ms)
  "A4A32212-E6BD-45F6-AD0F-E0FD18E8537B",
  // EasyList Italy (it)
  "2F0A4F0D-DF16-40D0-B0E0-5EB6791EC119",
  // Japanese Filters (ja)
  "7FCD16F0-6505-4A59-90CD-B49849481B0B",
  // KoreanList (ko)
  "BCE2062F-0D99-4861-A1F7-E3DFEA6DAB69",
  // EasyList Lithuania (lt)
  "E89B3C08-2DED-40EA-8EE1-339B90D7B451",
  // Latvian List (lv)
  "51893C6C-F39E-43C5-A2EF-9545E388A2CE",
  // EasyList Dutch (nl)
  "CB94E27D-6CD1-4DB9-83D9-6B7F1A3555F6",
  // EasyList Polish (pl)
  "9F743FCD-801B-41D0-830F-5A4EA995216E",
  // EasyList Portuguese (pt)
  "A41441EE-BF7C-4A48-9A43-42CCEA2B2A1D",
  // ROList (ro)
  "99166908-5FDA-4F9E-8C4C-70BB4DEEFC08",
  // RU, UA, UZ, KZ (ru, uk)
  "879ECB9D-8935-4506-939E-5BBB7DD09402",
  // Turkish Filters (tr)
  "C5238877-8B59-4CC5-AE7F-F8714A5452D1",
  // ABPVN List (vi)
  "03648752-31EE-4FD0-85C1-20B07C5551C3",
  // EasyList China (zh)
  "1D7F590C-B752-4BA0-9473-6A26DE1326B1",
];

const typeAllowing = [
  // full
  "0798B6A2-94A4-4ADF-89ED-BEC112FC4C7F",
  // privacy
  "F12E0801-A00B-49DE-B1E3-52C9C4F90C8C",
];

const typePremium = [
  // annoyances (Premium - Distraction Control)
  "CDAD4CF5-2706-42CB-B404-F5B9B61B8CAA",
  // cookies-premium
  "588470E8-E163-4CD9-A909-521B2A3BE73F",
];

export const recommended = [
  ...typeAds,
  ...typeAdsLanguageOnly,
  ...typeAllowing,
  ...typePremium,
  // ai-summaries
  "19EE0193-A63B-48AF-B216-5671DF4FCD2D",
  // circumvention
  "D4028CDD-3D39-4624-ACC7-8140F4EC3238",
  // notifications
  "5BD2BB73-459D-4A74-AF9D-A10157268350",
  // privacy
  "D72B6F06-52B2-4FED-96A2-1BF59CDD7AEC",
  // social
  "0A679439-445F-4DE7-84B9-88341F6DA520",
  // videos
  "294D21F0-B3DC-11EF-9B01-F73C7F3A4DB5",
  // annoyances (Fanboy's Annoyance List)
  "0B0296EB-1CC5-49CD-AD38-8AF27420B7E4",
  // cryptomining
  "9CC3AF4D-EB89-4100-97C6-4EEE4F8A2E82",
];

export const privileged = [
  // Acceptable Ads
  "0798B6A2-94A4-4ADF-89ED-BEC112FC4C7F",
  // ai-summaries
  "19EE0193-A63B-48AF-B216-5671DF4FCD2D",
  // annoyances (Premium - Distraction Control)
  "CDAD4CF5-2706-42CB-B404-F5B9B61B8CAA",
  // cookies-premium
  "588470E8-E163-4CD9-A909-521B2A3BE73F",
  // videos
  "294D21F0-B3DC-11EF-9B01-F73C7F3A4DB5",
];

// These lists will be enabled by default to prevent blocking gap during initialization
export const defaultEnabled = [
  "8C13E995-8F06-4927-BEA7-6C845FB7EEBF", // EasyList
  "D4028CDD-3D39-4624-ACC7-8140F4EC3238", // ABP Anti-CV
  // Bloky: Acceptable Ads is opt-in only, never enabled by default.
];
