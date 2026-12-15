#! /bin/bash

set -xeu

npm ci --omit=dev
cd core/sdk/test/scripts/test-extension
npm install
npm exec subs-init
npm exec subs-merge
npm exec subs-fetch
npm exec subs-convert -- -r
npm exec subs-generate