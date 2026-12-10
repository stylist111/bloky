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

// Configure the environment as test environment.
// Warning: must be the first line in the tests!
import env from "./environment.js";
import {mock} from "./mock/mock.js";
import expect from "expect";

const DEVICE_ID_KEY = "ewe:activeDeviceId";
const PREFIX = "activeDevice:";
const MILLIS_IN_DAY = 24 * 60 * 60 * 1000;

function daysAgo(days) {
  return new Date(Date.now() - days * MILLIS_IN_DAY)
    .toISOString().slice(0, 10);
}

describe("Active devices", function() {
  let api;

  async function getSync() {
    return await env.browser.storage.sync.get(null);
  }

  async function getDeviceId() {
    const result = await env.browser.storage.local.get(DEVICE_ID_KEY);
    return result[DEVICE_ID_KEY];
  }

  function deviceKeys(stored) {
    return Object.keys(stored).filter(key => key.startsWith(PREFIX));
  }

  async function addOtherDevices(ages) {
    const devices = {};
    ages.forEach((age, i) => {
      devices[`${PREFIX}other-${i}`] = daysAgo(age);
    });
    await env.browser.storage.sync.set(devices);
  }

  beforeEach(async function() {
    env.configure();
    global.__activeDeviceCountFlag = null;
    global.reportedErrors = [];
    api = await mock("active-devices.js", null, ["./experiments.js"]);
  });

  afterEach(function() {
    delete global.__activeDeviceCountFlag;
    delete global.reportedErrors;
  });

  describe("with the flag off", function() {
    it("writes nothing and returns no count", async function() {
      expect(await api.recordAndCountActiveDevices()).toBeUndefined();
      expect(await getSync()).toEqual({});
      expect(await getDeviceId()).toBeUndefined();
    });

    it("treats values other than true as off", async function() {
      global.__activeDeviceCountFlag = "true";
      expect(await api.recordAndCountActiveDevices()).toBeUndefined();
      expect(await getSync()).toEqual({});
    });

    it("removes this device's data after leaving the experiment",
      async function() {
        global.__activeDeviceCountFlag = true;
        await addOtherDevices([1]);
        await api.recordAndCountActiveDevices();

        global.__activeDeviceCountFlag = false;
        expect(await api.recordAndCountActiveDevices()).toBeUndefined();

        expect(await getDeviceId()).toBeUndefined();
        expect(deviceKeys(await getSync())).toEqual([`${PREFIX}other-0`]);
      });
  });

  describe("with the flag on", function() {
    beforeEach(function() {
      global.__activeDeviceCountFlag = true;
    });

    it("records this device as seen today", async function() {
      expect(await api.recordAndCountActiveDevices()).toBe("1");

      const deviceId = await getDeviceId();
      expect(typeof deviceId).toBe("string");
      expect(await getSync()).toEqual({[PREFIX + deviceId]: daysAgo(0)});
    });

    it("keeps the same device ID across runs", async function() {
      await api.recordAndCountActiveDevices();
      const deviceId = await getDeviceId();

      expect(await api.recordAndCountActiveDevices()).toBe("1");
      expect(await getDeviceId()).toBe(deviceId);
      expect(deviceKeys(await getSync())).toEqual([PREFIX + deviceId]);
    });

    it("creates one device ID when called concurrently", async function() {
      expect(await Promise.all([
        api.recordAndCountActiveDevices(),
        api.recordAndCountActiveDevices()
      ])).toEqual(["1", "1"]);

      const deviceId = await getDeviceId();
      expect(deviceKeys(await getSync())).toEqual([PREFIX + deviceId]);
    });

    it("updates this device's date", async function() {
      await api.recordAndCountActiveDevices();
      const ownKey = PREFIX + await getDeviceId();
      await env.browser.storage.sync.set({[ownKey]: daysAgo(3)});

      await api.recordAndCountActiveDevices();
      expect((await getSync())[ownKey]).toBe(daysAgo(0));
    });

    it("counts devices seen in the last 28 days", async function() {
      await addOtherDevices([0, 27]);
      expect(await api.recordAndCountActiveDevices()).toBe("3");
    });

    it("prunes devices not seen for 28 days or more", async function() {
      await addOtherDevices([27, 28, 100]);
      expect(await api.recordAndCountActiveDevices()).toBe("2");

      const keys = deviceKeys(await getSync());
      expect(keys).toContain(`${PREFIX}other-0`);
      expect(keys).not.toContain(`${PREFIX}other-1`);
      expect(keys).not.toContain(`${PREFIX}other-2`);
    });

    it("prunes devices dated more than a day ahead", async function() {
      await addOtherDevices([-1, -2, -7]);
      expect(await api.recordAndCountActiveDevices()).toBe("2");

      const keys = deviceKeys(await getSync());
      expect(keys).toContain(`${PREFIX}other-0`);
      expect(keys).not.toContain(`${PREFIX}other-1`);
      expect(keys).not.toContain(`${PREFIX}other-2`);
    });

    it("prunes devices with unreadable dates", async function() {
      await env.browser.storage.sync.set({
        [`${PREFIX}number`]: 5,
        [`${PREFIX}garbage`]: "not a date"
      });
      expect(await api.recordAndCountActiveDevices()).toBe("1");
      expect(deviceKeys(await getSync())).toHaveLength(1);
    });

    it("keeps at most 10 devices, dropping the oldest", async function() {
      await addOtherDevices([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
      expect(await api.recordAndCountActiveDevices()).toBe("10+");

      const keys = deviceKeys(await getSync());
      expect(keys).toHaveLength(10);
      expect(keys).toContain(PREFIX + await getDeviceId());
      expect(keys).not.toContain(`${PREFIX}other-9`);
      expect(keys).not.toContain(`${PREFIX}other-10`);
      expect(keys).not.toContain(`${PREFIX}other-11`);
    });

    it("buckets the count", async function() {
      await addOtherDevices([1, 2, 3]);
      expect(await api.recordAndCountActiveDevices()).toBe("4");

      await addOtherDevices([1, 2, 3, 4]);
      expect(await api.recordAndCountActiveDevices()).toBe("5-9");
    });

    it("leaves other synced data alone", async function() {
      await env.browser.storage.sync.set({pingIdMintCount: 2});
      await api.recordAndCountActiveDevices();
      expect((await getSync()).pingIdMintCount).toBe(2);
    });

    it("reports storage.sync errors and returns no count", async function() {
      env.browser.storage.sync.get = () =>
        Promise.reject(new Error("quota"));

      expect(await api.recordAndCountActiveDevices()).toBeUndefined();
      expect(global.reportedErrors).toHaveLength(1);
      expect(global.reportedErrors[0].message).toBe("storage.sync: quota");
    });

    it("keeps working after a run fails", async function() {
      const {get} = env.browser.storage.sync;
      // A frozen error makes the catch block itself throw.
      env.browser.storage.sync.get = () =>
        Promise.reject(Object.freeze(new Error("quota")));
      await expect(api.recordAndCountActiveDevices()).rejects.toThrow();

      env.browser.storage.sync.get = get;
      expect(await api.recordAndCountActiveDevices()).toBe("1");
    });
  });
});
