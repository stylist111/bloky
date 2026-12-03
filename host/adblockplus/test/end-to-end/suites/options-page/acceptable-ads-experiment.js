/*
 * This file is part of Adblock Plus <https://adblockplus.org/>,
 * Copyright (C) 2006-present eyeo GmbH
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

import { isCheckboxPropertyEnabled, wait } from "@eyeo/test-utils/driver";
import {
  getOptionsHandle,
  sendExtMessage,
  setRemoteConfigExperiments,
  setRemoteConfigUrl,
  syncRemoteConfig
} from "@eyeo/test-utils/extension";

import {
  clickAAAndCheck,
  initOptionsGeneralTab,
  setAADefaultState
} from "../../utils/page.js";

const noAcceptableAdsExperiment = {
  experimentId: "acceptable-ads-experiment",
  variants: [
    {
      variantId: "no-aa",
      mods: [0, 1000],
      flags: { "bt-atf-exp-no-aa": true }
    }
  ]
};

async function setInArm(inArm) {
  await setRemoteConfigExperiments(
    getOptionsHandle,
    inArm ? [noAcceptableAdsExperiment] : []
  );
  await syncRemoteConfig(initOptionsGeneralTab);
}

async function waitForAcceptableAds(enabled) {
  await wait(
    async () => {
      await initOptionsGeneralTab(getOptionsHandle());
      return (
        (await isCheckboxPropertyEnabled("#acceptable-ads-allow")) === enabled
      );
    },
    10000,
    `Acceptable Ads was not ${enabled ? "enabled" : "disabled"}`
  );
}

export default () => {
  before(async function () {
    await setAADefaultState();
    await setRemoteConfigUrl(initOptionsGeneralTab);
  });

  after(async function () {
    await setInArm(false);
    await setAADefaultState();
  });

  it("turns off Acceptable Ads for users in the no Acceptable Ads arm", async function () {
    await setInArm(true);
    await waitForAcceptableAds(false);
  });

  it("turns Acceptable Ads back on when the user leaves the arm", async function () {
    await setInArm(false);
    await waitForAcceptableAds(true);
  });

  it("respects the user turning Acceptable Ads back on", async function () {
    await setInArm(true);
    await waitForAcceptableAds(false);

    await clickAAAndCheck({ enable: true });
    await wait(
      async () =>
        (await sendExtMessage(initOptionsGeneralTab, {
          type: "prefs.get",
          key: "aa_experiment_user_restored"
        })) === true,
      5000,
      "Turning Acceptable Ads back on was not recorded as the user's choice"
    );

    await initOptionsGeneralTab(getOptionsHandle());
    expect(await isCheckboxPropertyEnabled("#acceptable-ads-allow")).toBe(true);
  });
};
