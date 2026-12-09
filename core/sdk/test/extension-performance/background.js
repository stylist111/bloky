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

"use strict";

importScripts("ewe-api.js", "custom-mv3-subscriptions.js");

let startupInfo = {
  heavyDependenciesPath: "/ewe-heavy-dependencies.js",
  bundledSubscriptionsPath: "subscriptions",
  // eslint-disable-next-line no-undef
  bundledSubscriptions: customMV3Subscriptions
};

EWE.start(startupInfo).then(async firstRun => {
  EWE.testing.enableDebugOutput(true);
  if (firstRun.warnings.length > 0) {
    console.warn("EWE startup warnings: ", firstRun.warnings);
  }

  const subscriptions = [
    "https://easylist-downloads.adblockplus.org/v3/full/easylist.txt",
    "https://easylist-downloads.adblockplus.org/v3/full/abp-filters-anti-cv.txt",
    "https://easylist-downloads.adblockplus.org/v3/full/exceptionrules.txt",
    "https://easylist-downloads.adblockplus.org/v3/full/cookie-filter-list.txt"
  ];
  for (let url of subscriptions) {
    await EWE.subscriptions.add(url);
  }
});
