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
import { attachToServiceWorker } from "./service-worker.js";

import { extensions, prepareExtension } from "./extensions.js";
import { baselineExtensionName, baselineRunsPerUrl, lighthouseTests } from "./lighthouse-tests.js";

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
  parser.option("slow", {
    description: "Run the tests using the slow performance extension.",
  });
  parser.option("saveBaseline", {
    description: `Run lighthouse ${baselineRunsPerUrl} times per URL and save the baseline file. Performance tests are skipped when this option is used.`,
  });
  parser.option("extension", {
    description: "The extension to run the tests against.",
    choices: Object.keys(extensions),
    default: "performance",
  });

  const params = parser.argv;
  if (params.slow && params.extension !== "performance") {
    throw new Error("The slow option is only supported by the performance extension");
  }

  if (params.saveBaseline && params.extension !== baselineExtensionName) {
    throw new Error(`The baseline can only be saved with the ${baselineExtensionName} extension`);
  }

  return params;
}

export async function run() {
  const params = parseArguments();
  const { browser, version } = params;
  const headless = !params.forceHeadful;
  const extension = extensions[params.extension];
  const extensionPaths = [extension.getPath({ slow: params.slow })];
  const extraArgs = [`--remote-debugging-port=${remoteDebuggingPort}`, "--window-size=1920,1080"];
  if (extension.blockedHosts.length > 0) {
    const hostRules = extension.blockedHosts.map((hostname) => `MAP ${hostname} ^NOTFOUND`);
    extraArgs.push(`--host-resolver-rules=${hostRules.join(", ")}`);
  }

  console.log(
    `Getting ready to run ${browser} ${version} with the ${params.extension} extension ...`,
  );
  if (params.slow) {
    console.warn("WARNING: The slow performance extension is being used");
  }

  // Starts a browser with the extension and resolves once it is ready.
  // Lighthouse measures the pages with nothing attached to the service
  // worker.
  async function startSession() {
    const driver = await getNewDriver(browser, version, { extensionPaths, extraArgs, headless });
    const worker = await attachToServiceWorker({ shortName: extension.shortName, timeout: 30000 });

    console.log(`Waiting for ${params.extension} extension ...`);
    try {
      console.log("Extension is ready:", await prepareExtension({ driver, worker }));
    } finally {
      await worker.detach();
    }
  }

  try {
    await lighthouseTests({
      isBaselineRun: params.saveBaseline,
      startSession,
    });
  } finally {
    await quitDriver();
  }
}

run().catch((err) => {
  console.error(err instanceof Error ? err.stack : `Error: ${err}`);
  process.exit(1);
});
