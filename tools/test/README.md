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

Lighthouse and service worker checks of the SDK's test extension and of the
host extensions against a baseline. Only the MV3 builds are tested.

There are two tests, run one after the other:

- The lighthouse tests load live websites and check their lighthouse metrics.
- The [metrics tests](#metrics-tests) load pages served locally, without
  lighthouse, and check what they cost the extension's service worker. They
  also run when the lighthouse tests have failed.

The extensions have to be built first (`npm run build` in the repository
root).

```sh
npm run -w @eyeo/test-utils test:performance -- {chromium|chrome|edge} [version] [--extension={performance|slow-performance|adblock|adblockplus}] [--pages={all|live|local}] [--forceHeadful] [--saveBaseline]
```

Positionals:

- `{chromium|chrome|edge}`: the browser to run. Firefox is not supported.
- `version`: a full browser version or a channel, for example `beta`. The
  default is `latest`.

Options:

- `--extension`: the extension to test.

  - `performance` (default): the SDK's own test extension.
  - `slow-performance`: a copy of the SDK's test extension whose content
    scripts are made slower on purpose. It is checked against the baseline of
    `performance`, and the checks are expected to fail with it.
  - `adblock` and `adblockplus`: the development builds of the host
    extensions.

  With every extension, the hostnames of the telemetry and CDP servers, in
  production and on stage, and those of the host extensions' websites do not
  resolve in the test browser, so that nothing is sent to them even by a build
  that has telemetry endpoints. The extensions still contact their other
  servers, except for the diff updates of their filter lists, see
  [metrics tests](#metrics-tests).

  More extensions can be added in `performance/extensions.js`. They have to
  expose the SDK as `EWE` or `ewe` in their service worker.

- `--pages`: the tests to run, by the pages they load. `live` runs the
  lighthouse tests, `local` the metrics tests, and `all` (default) both.
- `--forceHeadful`: shows the browser window. The browser runs headless by
  default.
- `--saveBaseline`: runs the selected tests several times and writes the
  baseline file of the extension, instead of running the checks. There is one
  file per extension, in `core/sdk/test/performance/` for `performance` and in
  `host/<extension>/test/performance/` for a host extension. It is
  `baseline_docker.json` in the test Docker image and `baseline_local.json`
  elsewhere. Pages that are not part of the run keep the baseline they have.

Both tests check an extension against its own baseline file. How the limits
of the lighthouse tests are computed from the baseline is described in
[Lighthouse limits](#lighthouse-limits).

Only `baseline_docker.json` is committed, as the values depend on the machine.
To run the tests outside Docker, save a baseline on your machine first, for
example before making a change, and then run the tests without
`--saveBaseline`:

```shell
npm run -w @eyeo/test-utils test:performance -- chrome --extension=adblock --saveBaseline
npm run -w @eyeo/test-utils test:performance -- chrome --extension=adblock
```

Each test ends by printing, for every page, the value of each metric next to
its baseline, how far it is from it and the highest value it may have.

On the CI each extension is checked in its own pipeline, and the jobs start
automatically:

| Extension     | Job               | Pipeline      |
| ------------- | ----------------- | ------------- |
| `performance` | `perf:v3:chrome`  | `sdk`         |
| `adblock`     | `perf:MV3:chrome` | `adblock`     |
| `adblockplus` | `perf:MV3:chrome` | `adblockplus` |

A change in the SDK or in the test utils starts all three pipelines, a change
in a host extension only the pipeline of that host.

Setting the `SAVE_BASELINE` pipeline variable to `true` starts the
`perf:save-baseline:v3:chrome` job of the SDK pipeline and the
`perf:save-baseline:MV3:chrome` jobs of the host pipelines.

### Lighthouse limits

Each value is checked against the baseline file, which contains the median and
the maximum of each metric of each URL. The highest value allowed depends on
the type of the metric:

- Factor metrics: `maximum_allowed_value = baseline_median * factor`. Each URL
  has its own hardcoded factor, depending on the nature of the URL.
- Scaling metrics: `maximum_allowed_value = scaling(baseline_median)`. Those
  metrics tend to need a higher allowance, therefore a scaling function with
  [exponential decay](https://en.wikipedia.org/wiki/Exponential_decay) is used.

A URL that Lighthouse has no values for, because it failed to load, fails the
tests.

A URL or a metric that the baseline file does not have fails the tests. Save
the baseline again after changing the pages or the metrics.

### Metrics tests

Both tests run with the mock server of the E2E tests started on the port of
the test server, so the test server must not be running. The metrics tests
load these pages of it, on hostnames mapped to the local machine:

- `filter-matches.html` with requests matched by filters, which must all be
  blocked.
- `filter-matches.html` with the same requests repeated several times.
- `filter-matches.html` with a request for every one of the fixture filters.
- `filter-matches.html` on an allowlisted hostname, where the matched requests
  must all reach the server.

The test fails when a page does not block exactly what it must. The filters
for these pages are generated in `performance/fixture.js`. In both tests, the
browser maps `easylist-downloads.adblockplus.org` to the mock server, which
answers the diff update of EasyList with these filters and the diff updates of
the other filter lists with no filters. The extension keeps the filter lists
of its build, and the fixture filters become dynamic rules of EasyList, so
their hits are reported as hits of a filter list the extension has built in.
Other requests for that host reach the real server. Without the fixture
filters, the page loaded before the measured ones already fails.

Before these pages, the same kind of page is loaded once on another hostname
and not measured, so that what the service worker does only once is not
counted as part of the first page. Its CPU profile is taken as well, because
the first profile of a service worker adds to its heap. Every page is then
loaded once to be measured. The metrics are taken over the DevTools protocol:

- `sw-cpu`: milliseconds the service worker was not idle while the page was
  loaded, taken from its CPU profile.
- `sw-heap-growth`: bytes of JavaScript heap the page added to the service
  worker, read after a forced garbage collection before and after the page.
- `sw-storage-growth`: bytes the page added to `storage.local`.
- `sw-storage-writes`, `sw-session-writes`: how many times `storage.local` and
  `storage.session` changed while the page was loaded. Setting the value an
  item already has is not a change.
- `sw-messages`: how many messages the service worker received while the page
  was loaded.
- `sw-calls`: how many times functions of the service worker were called
  while the page was loaded. Counting calls keeps the service worker from
  running optimized code, so the pages are loaded for it in a browser of
  their own, after all else has been measured.

The sizes are what a page adds and not totals, because the totals change
whenever a filter list is updated. The totals before the first page are
printed for reference.

A checked value may exceed the median of its baseline by the factor of its
metric, set in `performance/metrics.js`. `sw-cpu` and `sw-heap-growth` get the
most room, as they vary with what else the machine is doing, and `sw-calls`
the least, as it barely changes between runs. A count with a small median may
not exceed it at all, as the room its factor gives is less than one.

As in the lighthouse checks, a value is never failed for being below the
highest value seen when the baseline was saved.

Notes:

- The service worker does not go to sleep while it is being measured.
- The pages count which of their requests were blocked; the tests do not
  listen for filter hits. The SDK only matches a blocked request against its
  filters again, to report it as a hit, when the extension listens for hits
  (`onBlockableItem`). The host extensions do, so their measurements include
  that work. The SDK's test extension does not.
- The allowlisted page makes fewer requests because the browser fails
  requests when a page has too many of them under way.
