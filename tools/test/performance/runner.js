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

/* eslint-disable no-console */

import yargs from "yargs";

import { getNewDriver, quitDriver, remoteDebuggingPort } from "../sdk-runner/driver.js";
import { startMockServer, stopMockServer } from "../test-server/mock-http-server/index.js";
import { TEST_PAGES_PORT } from "../test-server/sdk-server/test-server-urls.js";

import { blockedHosts, extensions, prepareExtension } from "./extensions.js";
import { fixtureHostRule, mockFixture } from "./fixture.js";
import { baselineRunsPerUrl, lighthouseTests } from "./lighthouse-tests.js";
import { metricsHostnames, metricsTests } from "./metrics.js";
import { attachToServiceWorker } from "./service-worker.js";

function parseArguments() {
  const parser = yargs(process.argv.slice(2)).exitProcess(false);
  parser.version(false);
  parser.strict();
  parser.command("$0 <browser> [version]", "", (subparser) => {
    subparser.positional("browser", { choices: ["chromium", "chrome", "edge"] });
    subparser.positional("version", { type: "string", default: "latest" });
  });
  parser.option("forceHeadful", {
    description: "Run the tests in non headless mode.",
  });
  parser.option("saveBaseline", {
    description: `Run lighthouse ${baselineRunsPerUrl} times per URL, measure the local pages several times as well, and save the baseline file. Performance tests are skipped when this option is used.`,
  });
  parser.option("extension", {
    description: "The extension to run the tests against.",
    choices: Object.keys(extensions),
    default: "performance",
  });
  parser.option("pages", {
    description:
      "The pages to load: live sites for the lighthouse tests, pages served locally for the metrics tests, or both.",
    choices: ["all", "live", "local"],
    default: "all",
  });

  return parser.argv;
}

export async function run() {
  const params = parseArguments();
  const { browser, version } = params;
  const headless = !params.forceHeadful;
  const extension = extensions[params.extension];
  const extensionPath = extension.path;
  const runsLighthouse = params.pages === "live" || params.pages === "all";
  const runsMetrics = params.pages === "local" || params.pages === "all";

  console.log(
    `Getting ready to run ${browser} ${version} with the ${params.extension} extension ...`,
  );
  if (extension.warning) {
    console.warn(`WARNING: ${extension.warning}`);
  }

  // The hostnames of the metrics pages and of the filter lists lead to the
  // mock server, and those of the blocked hosts nowhere
  const hostRules = [
    ...metricsHostnames.map((hostname) => `MAP ${hostname} 127.0.0.1`),
    fixtureHostRule,
    ...blockedHosts.map((hostname) => `MAP ${hostname} ^NOTFOUND`),
  ];
  const extraArgs = [
    `--remote-debugging-port=${remoteDebuggingPort}`,
    "--window-size=1920,1080",
    `--host-resolver-rules=${hostRules.join(", ")}`,
    // The mock server answers for the filter lists with a test certificate
    "--ignore-certificate-errors",
  ];

  // Starts a browser with the extension. Resolves with the attached service
  // worker once the extension is ready.
  async function startSession() {
    const driver = await getNewDriver(browser, version, {
      extensionPaths: [extensionPath],
      extraArgs,
      headless,
    });
    const worker = await attachToServiceWorker({ shortName: extension.shortName, timeout: 30000 });

    console.log(`Waiting for ${params.extension} extension ...`);
    try {
      console.log("Extension is ready:", await prepareExtension({ driver, worker }));
    } catch (err) {
      await worker.detach();
      throw err;
    }

    return worker;
  }

  await startMockServer(TEST_PAGES_PORT);
  await mockFixture();
  // The metrics tests still run when the lighthouse tests have failed, as
  // their local pages do not depend on what made a live page fail.
  let lighthouseError;
  try {
    if (runsLighthouse) {
      try {
        await lighthouseTests({
          isBaselineRun: params.saveBaseline,
          extensionName: params.extension,
          // Lighthouse measures the pages with nothing attached to the
          // service worker
          startSession: async () => {
            const worker = await startSession();
            await worker.detach();
          },
        });
      } catch (err) {
        lighthouseError = err;
        console.error(err);
      }
    }

    if (runsMetrics) {
      await metricsTests({
        isBaselineRun: params.saveBaseline,
        extensionName: params.extension,
        startSession,
      });
    }
  } finally {
    try {
      await quitDriver();
    } finally {
      await stopMockServer();
    }
  }

  if (lighthouseError) {
    throw new Error("The lighthouse tests failed, see above");
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
