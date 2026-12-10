/*
 * This file is part of Web Extensions Core Utilities (Web Extensions CU),
 * Copyright (C) 2024-present eyeo GmbH
 *
 * Web Extensions CU is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License version 3 as
 * published by the Free Software Foundation.
 *
 * Web Extensions CU is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with Web Extensions CU.  If not, see <http://www.gnu.org/licenses/>.
 */

import CDP from "chrome-remote-interface";

import { getCurrentDriver, remoteDebuggingPort } from "../sdk-runner/driver.js";

const POLL_INTERVAL_MS = 250;

// Sampled time of a CPU profile, as returned by `Profiler.stop`, which was
// not spent idle.
function getActiveMs(profile) {
  const idleIds = new Set(
    profile.nodes
      .filter(({ callFrame }) => callFrame.functionName === "(idle)")
      .map(({ id }) => id),
  );

  let activeMicroseconds = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    if (!idleIds.has(profile.samples[i])) {
      activeMicroseconds += profile.timeDeltas[i];
    }
  }
  return activeMicroseconds / 1000;
}

/**
 * Attaches to the service worker of the loaded extension with the given
 * `short_name` over the DevTools protocol. The worker stays alive while
 * attached.
 * @param {object} options
 * @param {string} options.shortName The `short_name` of the extension, as the
 *   browser shows it in English.
 * @param {number} options.timeout Milliseconds to wait for the worker to show
 *   up, as it does not exist yet right after the browser has started.
 * @returns {Promise<object>} Functions to drive and measure the worker.
 */
export async function attachToServiceWorker({ shortName, timeout }) {
  // The browser itself is the target, as a tab can be closed at any time
  const { webSocketDebuggerUrl } = await CDP.Version({ port: remoteDebuggingPort });
  const client = await CDP({ target: webSocketDebuggerUrl });
  const { Target, Runtime, Profiler, HeapProfiler } = client;

  let sessionId;
  try {
    // Browsers can come with built-in extensions that have a worker as well
    const findWorker = async () => {
      const { targetInfos } = await Target.getTargets();
      for (const target of targetInfos) {
        if (target.type !== "service_worker" || !target.url.startsWith("chrome-extension://")) {
          continue;
        }

        const attached = await Target.attachToTarget({ targetId: target.targetId, flatten: true });
        // A worker that has only just started does not have the extension APIs yet
        const { result } = await Runtime.evaluate(
          {
            expression:
              "typeof chrome === 'object' && 'runtime' in chrome && chrome.runtime.getManifest().short_name",
            returnByValue: true,
          },
          attached.sessionId,
        );
        if (result.value === shortName) {
          return attached.sessionId;
        }
        await Target.detachFromTarget({ sessionId: attached.sessionId });
      }
      return null;
    };
    sessionId = await getCurrentDriver().wait(
      findWorker,
      timeout,
      `No service worker of the "${shortName}" extension found`,
      POLL_INTERVAL_MS,
    );
    await Profiler.enable({}, sessionId);
  } catch (err) {
    await client.close();
    throw err;
  }

  return {
    async evaluate(expression) {
      const { result, exceptionDetails } = await Runtime.evaluate(
        { expression, awaitPromise: true, returnByValue: true },
        sessionId,
      );
      if (exceptionDetails) {
        const description = exceptionDetails.exception?.description ?? exceptionDetails.text;
        throw new Error(`Service worker evaluation failed: ${description}`);
      }
      return result.value;
    },

    async startCpuProfile() {
      await Profiler.start({}, sessionId);
    },

    async stopCpuProfile() {
      const { profile } = await Profiler.stop({}, sessionId);
      return getActiveMs(profile);
    },

    async startCallCount() {
      await Profiler.startPreciseCoverage({ callCount: true, detailed: false }, sessionId);
    },

    // Resolves with how many times functions were called since the start
    async stopCallCount() {
      const { result } = await Profiler.takePreciseCoverage({}, sessionId);
      await Profiler.stopPreciseCoverage({}, sessionId);

      let calls = 0;
      for (const { functions } of result) {
        for (const { ranges } of functions) {
          calls += ranges[0].count;
        }
      }
      return calls;
    },

    async collectGarbage() {
      await HeapProfiler.collectGarbage({}, sessionId);
    },

    async heapUsed() {
      const { usedSize } = await Runtime.getHeapUsage({}, sessionId);
      return usedSize;
    },

    async storageBytes() {
      return await this.evaluate("chrome.storage.local.getBytesInUse(null)");
    },

    // Starts to count the changes of the extension's storage and the
    // messages the worker receives. A change that sets the value an item
    // already has is not counted, as the browser does not report it. The
    // counts live in the worker, so they only hold while it stays attached.
    async startEventCounts() {
      await this.evaluate(`{
        const counts = { storageWrites: 0, sessionWrites: 0, messages: 0 };
        const areas = { local: "storageWrites", session: "sessionWrites" };
        chrome.storage.onChanged.addListener((changes, area) => {
          if (area in areas) {
            counts[areas[area]]++;
          }
        });
        chrome.runtime.onMessage.addListener(() => {
          counts.messages++;
        });
        self.performanceEventCounts = counts;
      }`);
    },

    // Resolves with the counts since the start
    async eventCounts() {
      return await this.evaluate("self.performanceEventCounts");
    },

    async detach() {
      await client.close();
    },
  };
}
