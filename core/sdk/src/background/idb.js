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

const DB_NAME = "EWE";
const DB_VERSION = 1;
const DATA_LOSS_STORAGE_KEY = "ewe:idb_data_loss";

/**
 * Records in `storage.local` that the browser reset the database because it
 * was corrupt, so the data loss can be reported later. `storage.local` is a
 * separate database, so the record survives the reset.
 * @param {IDBVersionChangeEvent} event The `upgradeneeded` event reporting
 *   the data loss. `dataLoss` and `dataLossMessage` are only set by Chromium.
 * @returns {Promise} Resolves once the record is saved. Never rejects.
 */
async function recordDataLoss(event) {
  console.warn("IndexedDB data loss detected, the database was reset", {
    oldVersion: event.oldVersion,
    newVersion: event.newVersion,
    dataLoss: event.dataLoss,
    dataLossMessage: event.dataLossMessage
  });

  try {
    let stored = await browser.storage.local.get(DATA_LOSS_STORAGE_KEY);
    let previous = stored[DATA_LOSS_STORAGE_KEY];
    await browser.storage.local.set({
      [DATA_LOSS_STORAGE_KEY]: {
        count: (previous ? previous.count : 0) + 1,
        ts: Date.now(),
        dataLoss: event.dataLoss,
        dataLossMessage: event.dataLossMessage,
        oldVersion: event.oldVersion
      }
    });
  }
  catch (e) {
    console.warn("Failed to record IndexedDB data loss", e);
  }
}

/**
 * Returns the data loss recorded by `recordDataLoss()`, if any.
 * @returns {Promise<?{count: number, ts: number, dataLoss: string,
 *   dataLossMessage: string, oldVersion: number}>}
 */
export async function getDataLoss() {
  let stored = await browser.storage.local.get(DATA_LOSS_STORAGE_KEY);
  return stored[DATA_LOSS_STORAGE_KEY] || null;
}

export function openDatabase() {
  return new Promise((resolve, reject) => {
    let request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = event => {
      if (event.dataLoss && event.dataLoss !== "none") {
        void recordDataLoss(event);
      }
      let db = event.target.result;
      db.createObjectStore("file-entries");
      db.createObjectStore("file-contents", {autoIncrement: true});
    };

    request.onsuccess = event => resolve(event.target.result);
    request.onerror = event => reject(event.target.error);
  });
}
