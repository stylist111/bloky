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

import browser from "./browser.js";
import {recommendations} from "#adblockpluscore/lib/recommendations.js";
import {Prefs} from "./prefs.js";
import {MV2_BASE, MV3_BASE} from "./remote-config/filter-list-urls.js";

const EASYLIST_ID = "8C13E995-8F06-4927-BEA7-6C845FB7EEBF";
const LISTE_FR_ID = "8D421590-1A68-4B68-BE50-04E17C09460E";

/**
 * The filter lists that combine a language one with EasyList, by the name of
 * their file, and the IDs of the bundled lists each one includes.
 *
 * This is kept on purpose after the combined lists are no longer bundled
 * (https://eyeo.atlassian.net/browse/LOVEAB-78), and must not be removed with
 * them: admin policies may still name a combined list
 * (https://eyeo.atlassian.net/browse/LOVEAB-135), as may subscribe links or a
 * URL entered on an options page, and those keep getting the lists it
 * includes. That's only on installations that use language-only lists: new
 * ones since `addDefaults()` picks them, existing ones once they're migrated.
 * Where `language_only_filter_lists` isn't set yet, the combined list itself
 * is added.
 */
const INCLUDED_IDS_BY_FILE_NAME = new Map([
  ["abpindo+easylist", [EASYLIST_ID, "A4A32212-E6BD-45F6-AD0F-E0FD18E8537B"]],
  ["abpvn+easylist", [EASYLIST_ID, "03648752-31EE-4FD0-85C1-20B07C5551C3"]],
  ["bulgarian_list+easylist",
   [EASYLIST_ID, "1638B159-F64A-4307-84E7-16AB08ED409E"]],
  ["dandelion_sprouts_nordic_filters+easylist",
   [EASYLIST_ID, "6D489E8D-E61C-444C-BBC5-44741773ADC2"]],
  ["easylistchina+easylist",
   [EASYLIST_ID, "1D7F590C-B752-4BA0-9473-6A26DE1326B1"]],
  ["easylistczechslovak+easylist",
   [EASYLIST_ID, "2D8C4D88-34A0-4259-9098-30D28BA674BC"]],
  ["easylistdutch+easylist",
   [EASYLIST_ID, "CB94E27D-6CD1-4DB9-83D9-6B7F1A3555F6"]],
  ["easylistgermany+easylist",
   [EASYLIST_ID, "4337FB2B-A95C-44D5-B78D-11AD40F7711B"]],
  ["easylistitaly+easylist",
   [EASYLIST_ID, "2F0A4F0D-DF16-40D0-B0E0-5EB6791EC119"]],
  ["easylistlithuania+easylist",
   [EASYLIST_ID, "E89B3C08-2DED-40EA-8EE1-339B90D7B451"]],
  ["easylistpolish+easylist",
   [EASYLIST_ID, "9F743FCD-801B-41D0-830F-5A4EA995216E"]],
  ["easylistportuguese+easylist",
   [EASYLIST_ID, "A41441EE-BF7C-4A48-9A43-42CCEA2B2A1D"]],
  ["easylistspanish+easylist",
   [EASYLIST_ID, "C8C1AA76-15B4-4CA3-8A9C-AD38D6AFCAEC"]],
  ["global-filters+easylist",
   [EASYLIST_ID, "02F537E7-0B47-4DBA-BFFA-AE4182E4C31C"]],
  ["hufilter+easylist", [EASYLIST_ID, "EFA20F90-0490-46A4-B105-BD173F7950AA"]],
  ["indianlist+easylist",
   [EASYLIST_ID, "9FAA2906-CD5C-4520-BDC4-4E098B7EA228"]],
  ["israellist+easylist",
   [EASYLIST_ID, "AE0D9320-665E-407D-B692-1A85AE481F34"]],
  ["japanese-filters+easylist",
   [EASYLIST_ID, "7FCD16F0-6505-4A59-90CD-B49849481B0B"]],
  ["koreanlist+easylist",
   [EASYLIST_ID, "BCE2062F-0D99-4861-A1F7-E3DFEA6DAB69"]],
  ["latvianlist+easylist",
   [EASYLIST_ID, "51893C6C-F39E-43C5-A2EF-9545E388A2CE"]],
  ["liste_ar+liste_fr+easylist",
   [EASYLIST_ID, LISTE_FR_ID, "3D60E303-1141-4775-B800-834177922876"]],
  ["liste_fr+easylist", [EASYLIST_ID, LISTE_FR_ID]],
  ["rolist+easylist", [EASYLIST_ID, "99166908-5FDA-4F9E-8C4C-70BB4DEEFC08"]],
  ["ruadlist+easylist", [EASYLIST_ID, "879ECB9D-8935-4506-939E-5BBB7DD09402"]],
  ["turkish-filters+easylist",
   [EASYLIST_ID, "C5238877-8B59-4CC5-AE7F-F8714A5452D1"]]
]);

const FILE_EXTENSION = ".txt";

/**
 * Finds the IDs of the lists that a combined list includes.
 * @param {string} url The URL of the combined list, on either manifest
 *   version.
 * @returns {Array<string>} The IDs. Empty for other URLs.
 */
function getIncludedIds(url) {
  if (typeof url != "string") {
    return [];
  }

  // The MV3 base starts with the MV2 one, so it's checked first
  for (const base of [MV3_BASE, MV2_BASE]) {
    if (url.startsWith(base) && url.endsWith(FILE_EXTENSION)) {
      const fileName = url.slice(base.length, -FILE_EXTENSION.length);
      return INCLUDED_IDS_BY_FILE_NAME.get(fileName) || [];
    }
  }
  return [];
}

/**
 * Finds the bundled lists that `subscriptions.add()` adds in place of a list
 * that combines them, once the installation uses language-only lists. Kept
 * for admin policies after the combined lists are no longer bundled, see
 * `INCLUDED_IDS_BY_FILE_NAME`.
 * @param {string} url The URL of the combined list, on either manifest
 *   version.
 * @returns {Array<string>} The URLs of the lists it includes, for the
 *   manifest version in use. Empty for other lists, while the installation
 *   doesn't use language-only lists yet, or if one of them isn't bundled.
 */
export function getIncludedSubscriptionURLs(url) {
  if (!Prefs.language_only_filter_lists) {
    return [];
  }

  const recommendationsById = new Map(
    Array.from(recommendations(), each => [each.id, each]));
  const included = getIncludedIds(url).map(id => recommendationsById.get(id));
  if (!included.every(each => each)) {
    return [];
  }

  return included.map(each =>
    (browser.declarativeNetRequest ? each.url : each.mv2URL));
}
