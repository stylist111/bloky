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

describe("addDefaults() trace", function() {
  const STORAGE_KEY = "ewe:debug_add_defaults";
  const originalNow = performance.now;

  let trace;
  let now;

  // A new context of the extension's background, as after the service worker
  // or the browser restarted.
  async function restartContext() {
    trace = await mock("add-defaults-trace.js");
  }

  async function quitBrowser() {
    await env.browser.storage.session.clear();
    await restartContext();
  }

  async function getStored() {
    const stored = await env.browser.storage.local.get(STORAGE_KEY);
    return stored[STORAGE_KEY];
  }

  beforeEach(async function() {
    env.configure();
    now = 1000;
    performance.now = () => now;
    await restartContext();
  });

  afterEach(function() {
    performance.now = originalNow;
  });

  it("returns null if addDefaults() never ran", async function() {
    expect(await trace.getAddDefaultsState()).toBeNull();
  });

  it("records a run in progress", async function() {
    await trace.recordAddDefaultsStart();

    expect(await trace.getAddDefaultsState()).toEqual("running");
  });

  it("records how long a finished run took and how many adds failed",
     async function() {
       await trace.recordAddDefaultsStart();
       now += 2345.6;
       await trace.recordAddDefaultsEnd(2);

       expect(await trace.getAddDefaultsState()).toEqual("completed:2.346:2");
     });

  it("removes the session marker when the run finishes", async function() {
    await trace.recordAddDefaultsStart();
    await trace.recordAddDefaultsEnd(0);

    expect(await env.browser.storage.session.get(STORAGE_KEY)).toEqual({});
  });

  it("doesn't record a run without the session marker", async function() {
    env.browser.storage.session.set = async() => {
      throw new Error("Storage error");
    };
    await trace.recordAddDefaultsStart();

    expect(await getStored()).toBeUndefined();
  });

  it("records a finished run before removing the session marker",
     async function() {
       env.browser.storage.session.remove = async() => {
         throw new Error("Storage error");
       };
       await trace.recordAddDefaultsStart();
       now += 1000;
       await trace.recordAddDefaultsEnd(0);

       expect(await getStored()).toEqual("completed:1:0");
     });

  it("records the latest finished run", async function() {
    await trace.recordAddDefaultsStart();
    now += 3000;
    await trace.recordAddDefaultsEnd(0);
    await trace.recordAddDefaultsStart();
    now += 500;
    await trace.recordAddDefaultsEnd(0);

    expect(await trace.getAddDefaultsState()).toEqual("completed:0.5:0");
  });

  it("doesn't treat the run in this context as interrupted", async function() {
    await trace.recordAddDefaultsStart();
    await trace.detectInterruptedAddDefaults();

    expect(await trace.getAddDefaultsState()).toEqual("running");
  });

  it("records a run interrupted by the browser quitting", async function() {
    await trace.recordAddDefaultsStart();
    await quitBrowser();
    await trace.detectInterruptedAddDefaults();

    expect(await trace.getAddDefaultsState())
      .toEqual("interrupted:browser_restarted");
  });

  it("records a run interrupted by a restart of the background context",
     async function() {
       await trace.recordAddDefaultsStart();
       await restartContext();
       await trace.detectInterruptedAddDefaults();

       expect(await trace.getAddDefaultsState())
         .toEqual("interrupted:same_session");
     });

  it("replaces an interruption with the result of a later run",
     async function() {
       await trace.recordAddDefaultsStart();
       await quitBrowser();
       await trace.detectInterruptedAddDefaults();
       await trace.recordAddDefaultsStart();

       expect(await trace.getAddDefaultsState()).toEqual("running");

       now += 1000;
       await trace.recordAddDefaultsEnd(1);

       expect(await trace.getAddDefaultsState()).toEqual("completed:1:1");
     });

  it("records a later run that is interrupted too", async function() {
    await trace.recordAddDefaultsStart();
    await quitBrowser();
    await trace.detectInterruptedAddDefaults();
    await trace.recordAddDefaultsStart();
    await restartContext();
    await trace.detectInterruptedAddDefaults();

    expect(await trace.getAddDefaultsState())
      .toEqual("interrupted:same_session");
  });

  it("leaves a finished run as it is on restart", async function() {
    await trace.recordAddDefaultsStart();
    now += 1000;
    await trace.recordAddDefaultsEnd(0);
    await quitBrowser();
    await trace.detectInterruptedAddDefaults();

    expect(await getStored()).toEqual("completed:1:0");
  });

  it("does nothing on restart if addDefaults() never ran", async function() {
    await quitBrowser();
    await trace.detectInterruptedAddDefaults();

    expect(await getStored()).toBeUndefined();
  });

  it("records a run that had nothing to add", async function() {
    await trace.recordAddDefaultsSkipped();

    expect(await trace.getAddDefaultsState()).toEqual("skipped");
  });

  it("doesn't replace an earlier result with a skipped run", async function() {
    await trace.recordAddDefaultsStart();
    now += 1000;
    await trace.recordAddDefaultsEnd(0);
    await trace.recordAddDefaultsSkipped();

    expect(await getStored()).toEqual("completed:1:0");
  });

  it("doesn't replace an interruption with a skipped run", async function() {
    await trace.recordAddDefaultsStart();
    await quitBrowser();
    await trace.detectInterruptedAddDefaults();
    await trace.recordAddDefaultsSkipped();

    expect(await getStored()).toEqual("interrupted:browser_restarted");
  });

  it("replaces a skipped run with a later run that adds", async function() {
    await trace.recordAddDefaultsSkipped();
    await trace.recordAddDefaultsStart();
    now += 1000;
    await trace.recordAddDefaultsEnd(0);

    expect(await getStored()).toEqual("completed:1:0");
  });

  it("leaves a skipped run as it is on restart", async function() {
    await trace.recordAddDefaultsSkipped();
    await quitBrowser();
    await trace.detectInterruptedAddDefaults();

    expect(await getStored()).toEqual("skipped");
  });

  for (const [name, call] of [
    ["recordAddDefaultsStart", t => t.recordAddDefaultsStart()],
    ["recordAddDefaultsEnd", t => t.recordAddDefaultsEnd(0)],
    ["recordAddDefaultsSkipped", t => t.recordAddDefaultsSkipped()],
    ["detectInterruptedAddDefaults", t => t.detectInterruptedAddDefaults()]
  ]) {
    it(`doesn't reject from ${name}() if storage fails`, async function() {
      const fail = async() => {
        throw new Error("Storage error");
      };
      env.browser.storage.local.get = fail;
      env.browser.storage.local.set = fail;
      env.browser.storage.session.set = fail;

      await expect(call(trace)).resolves.toBeUndefined();
    });
  }
});
