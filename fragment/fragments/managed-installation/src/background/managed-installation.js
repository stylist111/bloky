/**
 * This file is part of eyeo's managed-installation fragment,
 * Copyright (C) 2026-present eyeo GmbH

 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.

 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.

 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

import browser from "webextension-polyfill";

const adminInstallPageShownKey = "adminInstallPageShown";

/**
 * How long to wait for the browser to deliver the account's synced data
 * after a fresh install, in milliseconds.
 */
export const syncWaitTimeout = 5000;

/**
 * Checks whether the extension was installed by an administrator, e.g. on
 * a managed work, school or lab machine.
 *
 * @returns {Promise<boolean>} whether the extension was installed by an
 *   administrator
 */
export async function isAdminInstall() {
  try {
    const { installType } = await browser.management.getSelf();
    return installType === "admin";
  } catch (ex) {
    // If we cannot determine the install type, we treat the installation
    // like a regular one
    return false;
  }
}

/**
 * Waits for the browser to deliver the flag from the account's synced data.
 * Reading from synced storage doesn't wait for the initial sync, so right
 * after an install the flag may not have arrived yet.
 *
 * @returns {{ arrived: Promise<boolean>, stop: function }} `arrived` resolves
 *   to whether the flag arrived before the timeout, `stop` ends the wait
 */
function waitForSyncedFlag() {
  let stop;
  const arrived = new Promise((resolve) => {
    const onChanged = (changes, areaName) => {
      if (
        areaName === "sync" &&
        changes[adminInstallPageShownKey]?.newValue === true
      ) {
        stop(true);
      }
    };
    const timeout = setTimeout(() => stop(false), syncWaitTimeout);

    stop = (result = false) => {
      clearTimeout(timeout);
      browser.storage.onChanged.removeListener(onChanged);
      resolve(result);
    };

    browser.storage.onChanged.addListener(onChanged);
  });

  return { arrived, stop };
}

/**
 * Checks whether the install page should be opened for an installation that
 * was made by an administrator. It should only be opened the first time for
 * each browser account, which we track with a flag in synced storage.
 *
 * @returns {Promise<boolean>} whether the install page should be opened. If
 *   we cannot tell whether it was shown before, we open it.
 */
export async function shouldOpenAdminInstallPage() {
  let wait;
  try {
    // Listen before reading, so we don't miss the flag if it arrives in
    // between
    wait = waitForSyncedFlag();
    const { [adminInstallPageShownKey]: shown } =
      await browser.storage.sync.get(adminInstallPageShownKey);
    if (shown === true) {
      wait.stop();
      return false;
    }

    return !(await wait.arrived);
  } catch (ex) {
    if (wait) {
      wait.stop();
    }
    return true;
  }
}

/**
 * Remembers that the install page was shown for the current browser account.
 *
 * @returns {Promise<void>}
 */
export async function markAdminInstallPageShown() {
  try {
    await browser.storage.sync.set({ [adminInstallPageShownKey]: true });
  } catch (ex) {
    // Synced storage may be unavailable or over quota. The install page will
    // then open again on the next installation.
  }
}
