#!/bin/sh
# All tests, on this computer (wrangler pages dev + the live worker locally): no Cloudflare requests, nothing real touched.
#   test/local.sh            everything
#   test/local.sh e2e drawer just these (phase 2 tests, by file name)
# Phase 1, a brand-new empty trip: Claude sets it up from scratch (new-trip), an old-version phone upgrades
#          (upgrade-phone), and the smoke test any trip can run (trip-config).
# Phase 2, the fictional "Sample trip" (test/fixtures/seed-sample.mjs: Lisbon, Anna and Ben, ~120 made-up places):
#          every app test (two phones live, offline, history, drawer, filters, languages, people, location…).
set -e
cd "$(dirname "$0")/.."
LOG=$(mktemp -d)
BASE=http://localhost:8788
stop() { pkill -f "wrangler pages dev dist --port 8788" 2>/dev/null || true; pkill -f "wrangler dev --port 8790" 2>/dev/null || true; sleep 1; }
start() {   # a fresh, empty trip: owner $1
  stop
  rm -rf .wrangler/state/v3/d1 .links-new-trip* .tokens-new-trip*.json .mcp_token-new-trip* .tokens-sample.json
  node scripts/new-trip.mjs test/fixtures/new-trip.toml --owner "$1" --local >/dev/null   # also writes wrangler.toml
  (cd live && npx wrangler dev --port 8790 > "$LOG/live.log" 2>&1 &)
  npx wrangler pages dev dist --port 8788 > "$LOG/pages.log" 2>&1 &
  i=0; until [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/)" = 401 ]; do
    i=$((i+1)); [ $i -gt 60 ] && { echo "local server didn't start"; cat "$LOG/pages.log"; exit 1; }; sleep 1
  done
}
# The tests open each test person's link in many fresh browsers: lift the device limit (default 2) for the people that
# exist now (test/admin.mjs checks the limit itself on a person it adds).
unlimit() { npx wrangler d1 execute local-test-trip --local --yes --command "UPDATE people SET max_devices = 99" >/dev/null 2>&1 || { echo "couldn't lift the device limit"; exit 1; }; }
trap 'stop; rm -rf "$LOG"' EXIT
FAILED=""
run() { echo "── $1"; node "test/$1.mjs" || FAILED="$FAILED $1"; }

npx vite build --logLevel error
if [ $# -eq 0 ]; then
  start Dana
  unlimit
  run new-trip
  run upgrade-phone
  BASE=$BASE TOKENS_FILE=.tokens-new-trip.json run trip-config
fi

start Anna
node -e 'const s=require("fs").readFileSync(".links-new-trip-local","utf8").split("Test copy")[0]; const fs=require("fs");
  fs.writeFileSync(process.argv[1], /\/join\/([\w-]+)/.exec(s)[1]); fs.writeFileSync(process.argv[2], /\/mcp\/([\w-]+)/.exec(s)[1]);' "$LOG/owner" "$LOG/mcp"
node test/fixtures/seed-sample.mjs $BASE "$LOG/owner" "$LOG/mcp"
unlimit
export BASE TOKENS_FILE=.tokens-sample.json
for t in ${*:-e2e requests pinch drawer categories ratings action-cat locate stays-lang people photo-blob meet templates admin}; do run "$t"; done

[ -z "$FAILED" ] && echo "ALL TESTS PASSED" || { echo "FAILED:$FAILED"; exit 1; }
