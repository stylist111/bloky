# @eyeo/test-utils

Tools used for testing and running the tests. See `index.js` and `package.json`
for exports details.

## Test server

The test server offers two independent groups of endpoints.

SDK:

```
SDK pages server listening at http://localhost:3000
SDK Admin commands server listening at http://localhost:3003
SDK Web Socket Server listening at ws://localhost:3001
```

Host:

```
Host pages server listening at http://localhost:3005
Host license server listening at http://localhost:3006
Host IPM server listening at http://localhost:3007
```

Those endpoins can run either programmatically or from the command line:

```sh
# SDK test server
npm run -w @eyeo/test-utils start-sdk-server
# Host test server
npm run -w @eyeo/test-utils start-host-server
```

## Mock HTTP/HTTPS proxy/server

`mock-http-server` offers utilities to instanciate an instace of a mock
HTTP/HTTPS server capabale of intercepting requests to any urls and mocking
their responses.

In order to intercept HTTPS traffic the server needs certificates which can
be found in the `/certificates` folder. Certificates should be valid until 2035.

To generate new certificates valid for 10 years you can run:

```sh
openssl req -x509 -newkey rsa:2048 -sha256 -days 3650 -nodes \
  -keyout testCA.key -out testCA.pem \
  -subj "/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"
```

## Helper extension

Used to open the options page of a host extension.

## E2E runner

Used to run E2E tests in hosts and fragments.

## SDK runner

Used to run functional tests in the SDK. Also used by the performance tests
and the extension benchmark tool.

## Extension benchmark

Tool that benchmarks the performance of different extensions by gathering
selected lighthouse and other metrics over a set of URLs.

### Setup

1. Copy unpacked extensions as separate folders into `tools/test/extension-benchmark/extensions/`
1. Copy `tools/test/extension-benchmark/urls.txt.tmpl` to `tools/test/extension-benchmark/urls.txt`, then edit the file with the desired list of URLs

### Running the benchmark tool

```sh
npm run -w @eyeo/test-utils extension-benchmark -- {chromium|chrome|edge} [version] [--forceHeadful] [--runsPerURL=5] [--restartBrowser] [--sleepPostInstall=10]

# Positionals:
#   browser                                 [choices: "chromium", "chrome", "edge"]
#   version                                           [string] [default: "latest"]
#
# Options:
#   --help              Show help                                        [boolean]
#   --forceHeadful      Run the tests in non headless mode
#   --runsPerURL        How many times the same URL will be measured
#                                                            [number] [default: 2]
#   --restartBrowser    Use a new browser instance after each URL run
#   --sleepPostInstall  Amount of seconds to sleep after the post install page
#                                                            [number] [default: 0]
```

Results get stored in `tools/test/extension-benchmark/results/`.

## Performance tests

Lighthouse checks of the SDK's test extension and of the host extensions
against a baseline. Only the MV3 builds are tested.

The extensions have to be built first (`npm run build` in the repository
root).

```sh
npm run -w @eyeo/test-utils test:performance -- {chromium|chrome|edge} [version] [--extension={performance|adblock|adblockplus}] [--forceHeadful] [--slow] [--saveBaseline]
```

Positionals:

- `{chromium|chrome|edge}`: the browser to run. Firefox is not supported.
- `version`: a full browser version or a channel, for example `beta`. The
  default is `latest`.

Options:

- `--extension`: the extension to test.

  - `performance` (default): the SDK's own test extension.
  - `adblock` and `adblockplus`: the development builds of the host
    extensions. The hostnames of the telemetry and CDP servers, in production
    and on stage, and those of the extensions' welcome pages do not resolve in
    the test browser, so that nothing is sent to them even by a build that has
    telemetry endpoints. The extensions still contact their own servers, for
    example to update their filter lists.

  More extensions can be added in `performance/extensions.js`. They have to
  expose the SDK as `EWE` or `ewe` in their service worker.

- `--forceHeadful`: shows the browser window. The browser runs headless by
  default.
- `--slow` (`performance` only): uses a copy of the SDK's test
  extension whose content scripts are made slower on purpose. The checks are
  expected to fail with it.
- `--saveBaseline` (`performance` only): runs lighthouse 20 times per URL and
  writes the baseline file in `core/sdk/test/performance/`, instead of running
  the checks. The file is `baseline_docker.json` in the test Docker image and
  `baseline_local.json` elsewhere.

Every extension is checked against the baseline of the `performance`
extension, so that the result shows what a host extension adds to the SDK. How
the limits are computed from the baseline is described in the
[SDK testing docs](../../core/sdk/docs/TESTING.md#lighthouse-checks-math).

The tests end by printing, for every URL, the value of each metric next to its
baseline, how far it is from it and the highest value it may have.

On the CI each extension is checked in its own pipeline, so the jobs follow
the changes of a branch:

| Extension     | Job               | Pipeline      | Starts                                |
| ------------- | ----------------- | ------------- | ------------------------------------- |
| `performance` | `perf:v3:chrome`  | `sdk`         | automatically                         |
| `adblock`     | `perf:MV3:chrome` | `adblock`     | manually, and in the nightly pipeline |
| `adblockplus` | `perf:MV3:chrome` | `adblockplus` | manually, and in the nightly pipeline |

A change in the SDK or in the test utils starts all three pipelines, a change
in a host extension only the pipeline of that host.
