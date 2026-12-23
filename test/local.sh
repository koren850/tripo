#!/bin/sh
# All tests, on this computer (wrangler pages dev + the live worker locally): no Cloudflare requests, nothing real touched.
#   test/local.sh                        everything, one test after another
#   test/local.sh e2e drawer             just these (phase 2 tests, by file name)
#   TEST_SHARDS=3 test/local.sh [...]    the same tests split into 3 groups that run at the same time
# Each shard has its own copy of the repo (with its own databases, wrangler.toml and token files), its own trip and its
# own servers, so your .wrangler state, links and tokens are never touched. Optional settings:
#   TEST_PORT (8788), TEST_LIVE_PORT (8790)   shard n adds 10*(n-1) to each; inspector ports are these + 1000
#   TEST_STATE   a folder outside the repo for the copies and logs, kept afterwards (default: a temporary one, removed)
#   TEST_SHARDS  how many groups (default 1)
# Some tests measure timing and can fail on a busy computer. With several shards, whatever failed is run once more
# afterwards, on its own, and counts as failed only if it fails again (both results are shown).
# Phase 1, a brand-new empty trip: Claude sets it up from scratch (new-trip), an old-version phone upgrades
#          (upgrade-phone), and the smoke test any trip can run (trip-config).
# Phase 2, the fictional "Sample trip" (test/fixtures/seed-sample.mjs: Lisbon, Anna and Ben, ~120 made-up places):
#          every app test (two phones live, offline, history, drawer, filters, languages, people, location…).
# In shards, phase 1 is one unit and every group of phase 2 tests gets a freshly seeded sample trip, in the serial order.
set -e
cd "$(dirname "$0")/.."
ROOT=$(pwd -P)
ALL="e2e requests pinch drawer categories ratings action-cat locate stays-lang people photo-blob meet templates edit sync admin"
PORT0=${TEST_PORT:-8788}
LIVE0=${TEST_LIVE_PORT:-8790}
SHARDS=${TEST_SHARDS:-1}
export npm_config_update_notifier=false
die() { echo "$*" >&2; exit 1; }
for n in "$PORT0" "$LIVE0" "$SHARDS"; do case $n in ''|*[!0-9]*|0*) die "TEST_PORT, TEST_LIVE_PORT and TEST_SHARDS must be positive numbers";; esac; done

# ── Which tests go in which shard: longest first, each into the group with the least work, then back into serial order.
if [ $# -eq 0 ]; then UNITS="new $ALL"; else UNITS="$*"; fi
COUNT=$(echo $UNITS | wc -w | tr -d ' ')
[ "$SHARDS" -le "$COUNT" ] || SHARDS=$COUNT
weight() { case $1 in   # rough seconds, only to balance the shards
  admin) echo 130;; new) echo 90;; drawer|sync) echo 60;; requests|templates) echo 30;; e2e|pinch) echo 27;; locate|people) echo 22;; *) echo 15;; esac; }
PLAN=$(o=0; for u in $UNITS; do o=$((o+1)); echo "$u $(weight "$u") $o"; done | sort -k2,2nr -k3,3n \
  | awk -v n="$SHARDS" '{ best = 1; for (i = 2; i <= n; i++) if (load[i] + 0 < load[best] + 0) best = i; load[best] += $2; print best, $3, $1 }' | sort -k1,1n -k2,2n)
shard_units() { echo "$PLAN" | awk -v s="$1" '$1 == s { printf "%s ", $3 }'; }

# ── Ports: all different, and free now (a server that is already there is left alone, and nothing is run).
PORTS=""; i=0
while [ $i -lt "$SHARDS" ]; do
  p=$((PORT0 + 10 * i)); l=$((LIVE0 + 10 * i)); PORTS="$PORTS $p $l $((p + 1000)) $((l + 1000))"; i=$((i+1))
done
[ -z "$(printf '%s\n' $PORTS | sort | uniq -d)" ] || die "ports overlap between shards: choose other TEST_PORT / TEST_LIVE_PORT"
listening() { rc=0; curl -s -o /dev/null --max-time 2 "http://localhost:$1/" || rc=$?; [ $rc -ne 7 ]; }
for p in $PORTS; do ! listening "$p" || die "port $p is in use: stop what runs there, or set TEST_PORT / TEST_LIVE_PORT"; done

# ── The state folder, and stopping only what this run started (its own child processes, by id).
tree() { for c in $(pgrep -P "$1" 2>/dev/null); do tree "$c"; done; echo "$1"; }
TEMP=""
cleanup() {
  trap '' INT TERM
  for c in $(pgrep -P $$ 2>/dev/null); do kill $(tree "$c") 2>/dev/null || true; done
  [ -z "$TEMP" ] || rm -rf "$TEMP"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM HUP
case "${TEST_STATE:-}" in "$ROOT"|"$ROOT"/*) die "TEST_STATE must be outside the repo";; esac
if [ -n "$TEST_STATE" ]; then mkdir -p "$TEST_STATE"; STATE=$(cd "$TEST_STATE" && pwd -P)
else TEMP=$(mktemp -d); STATE=$(cd "$TEMP" && pwd -P); fi
case "$STATE/" in "$ROOT"/*) die "TEST_STATE must be outside the repo";; esac
# Only folders made by an earlier run of this script are replaced.
fresh() { [ ! -e "$1" ] || [ -f "$1/.test-copy" ] || die "$1 exists and is not a test copy: not touching it"; rm -rf "$1"; }

# ── A copy of the working tree (tracked and new files, never ignored ones such as trips/ or token files), built once.
BASE_COPY="$STATE/base"; fresh "$BASE_COPY"; mkdir -p "$BASE_COPY"; : > "$BASE_COPY/.test-copy"
git ls-files -z -co --exclude-standard | xargs -0 sh -c 'for f; do if [ -e "$f" ]; then printf "%s\0" "$f"; fi; done' _ \
  | tar --null -T - -cf - | tar -xf - -C "$BASE_COPY"
rm -f "$BASE_COPY/wrangler.jsonc"   # the new Worker's: these tests run the old site, whose settings are in wrangler.toml
ln -s "$ROOT/node_modules" "$BASE_COPY/node_modules"
(cd "$BASE_COPY" && npx vite build --logLevel error)

# ── One shard (runs in its own subshell, inside its own copy).
SERVERS=""
stop() {
  [ -n "$SERVERS" ] || return 0
  pids=""; for s in $SERVERS; do pids="$pids $(tree "$s")"; done
  kill $pids 2>/dev/null || true
  i=0; while listening "$PORT" || listening "$LIVE_PORT"; do
    i=$((i+1)); [ $i -eq 20 ] && kill -9 $pids 2>/dev/null; [ $i -gt 40 ] && die "local server didn't stop"; sleep 0.5
  done
  SERVERS=""
}
start() {   # a fresh, empty trip: owner $1
  stop
  rm -rf .wrangler/state/v3/d1 .links-new-trip* .tokens-new-trip*.json .mcp_token-new-trip* .tokens-sample.json
  node scripts/new-trip.mjs test/fixtures/new-trip.toml --owner "$1" --local >/dev/null   # also writes wrangler.toml
  (cd live && exec ../node_modules/.bin/wrangler dev --port "$LIVE_PORT" --inspector-port "$((LIVE_PORT + 1000))") > live.log 2>&1 &
  LIVE_PID=$!
  node_modules/.bin/wrangler pages dev dist --port "$PORT" --inspector-port "$((PORT + 1000))" > pages.log 2>&1 &
  PAGES_PID=$!
  SERVERS="$LIVE_PID $PAGES_PID"
  i=0; until [ "$(curl -s -o /dev/null -w '%{http_code}' $BASE/)" = 401 ] && listening "$LIVE_PORT"; do
    i=$((i+1))
    if [ $i -gt 180 ] || ! kill -0 $LIVE_PID 2>/dev/null || ! kill -0 $PAGES_PID 2>/dev/null; then
      echo "local server didn't start"; cat pages.log live.log; exit 1
    fi
    sleep 1
  done
}
# The tests open each test person's link in many fresh browsers: lift the device limit (default 2) for the people that
# exist now (test/admin.mjs checks the limit itself on a person it adds).
unlimit() { npx wrangler d1 execute local-test-trip --local --yes --command "UPDATE people SET max_devices = 99" >/dev/null 2>&1 || { echo "couldn't lift the device limit"; exit 1; }; }
UNIT=""   # "new" while phase 1 runs: its tests can only be run again together
run() { echo "── $1"; node "test/$1.mjs" || { echo "$1" >> failed; echo "${UNIT:-$1}" >> retry; }; }

shard() {   # $1 = its folder in STATE, $2 = which ports (1, 2, …), then its units
  DIR="$STATE/$1"; n=$2; shift 2
  cd "$DIR"
  PORT=$((PORT0 + 10 * (n - 1))); LIVE_PORT=$((LIVE0 + 10 * (n - 1)))
  export BASE="http://localhost:$PORT"
  export WRANGLER_REGISTRY_PATH="$DIR/registry"   # or one shard's site could find another shard's live worker
  # A few tests and the local test trip name the default address: point this copy at this shard's port.
  if [ "$PORT" != 8788 ]; then
    for f in test/*.mjs test/fixtures/new-trip.toml scripts/new-trip.mjs; do
      sed "s/localhost:8788/localhost:$PORT/g" "$f" > port.tmp; cat port.tmp > "$f"; rm port.tmp
    done
  fi
  trap stop EXIT
  : > failed
  : > retry
  rest=""
  for u in "$@"; do
    if [ "$u" != new ]; then rest="$rest $u"; continue; fi
    UNIT=new
    start Dana
    unlimit
    run new-trip
    run upgrade-phone
    export TOKENS_FILE=.tokens-new-trip.json
    run trip-config
    UNIT=""
  done
  if [ -n "$rest" ]; then
    start Anna
    node -e 'const s=require("fs").readFileSync(".links-new-trip-local","utf8").split("Test copy")[0]; const fs=require("fs");
      fs.writeFileSync("owner.token", /\/join\/([\w-]+)/.exec(s)[1]); fs.writeFileSync("mcp.token", /\/mcp\/([\w-]+)/.exec(s)[1]);'
    node test/fixtures/seed-sample.mjs $BASE owner.token mcp.token
    unlimit
    export TOKENS_FILE=.tokens-sample.json
    for t in $rest; do run "$t"; done
  fi
  : > finished
  exit 0   # explicit: without it bash 3.2 (macOS sh) skips the EXIT trap above, leaving the servers running
}

# Start the shards, each in a fresh copy, all at once. With one shard its output goes straight to the screen.
copy() { fresh "$STATE/$1"; cp -R "$BASE_COPY" "$STATE/$1"; }   # node_modules stays a link
crashed() { { [ "$2" -eq 0 ] && [ -f "$STATE/$1/finished" ]; } || echo "$1-did-not-finish"; }
collect() {   # screenshots back into the repo
  if [ -d "$STATE/$1/test/shots" ]; then mkdir -p "$ROOT/test/shots"; cp -R "$STATE/$1/test/shots/." "$ROOT/test/shots/"; fi
}

i=1; PIDS=""
while [ $i -le "$SHARDS" ]; do
  copy "shard-$i"
  if [ "$SHARDS" -eq 1 ]; then shard shard-1 1 $(shard_units 1) &
  else echo "shard $i: $(shard_units $i)"; shard "shard-$i" $i $(shard_units $i) > "$STATE/shard-$i.log" 2>&1 &
  fi
  PIDS="$PIDS $!"; i=$((i+1))
done
i=1; FAILED=""; CRASHED=""; RETRY=""
for pid in $PIDS; do
  rc=0; wait "$pid" || rc=$?
  [ "$SHARDS" -eq 1 ] || { echo "════ shard $i"; cat "$STATE/shard-$i.log"; }
  CRASHED="$CRASHED $(crashed "shard-$i" $rc)"
  if [ -f "$STATE/shard-$i/failed" ]; then
    FAILED="$FAILED $(cat "$STATE/shard-$i/failed")"; RETRY="$RETRY $(cat "$STATE/shard-$i/retry")"
  fi
  collect "shard-$i"
  i=$((i+1))
done

# Several shards: run what failed once more, alone, in the serial order.
AGAIN=$(for u in $UNITS; do case " $(echo $RETRY) " in (*" $u "*) echo "$u";; esac; done)
if [ "$SHARDS" -gt 1 ] && [ -n "$AGAIN" ]; then
  echo "════ failed next to the other shards: $(echo $FAILED). Running again, alone:" $AGAIN
  copy again
  shard again 1 $AGAIN &
  rc=0; wait $! || rc=$?
  collect again
  FIRST=$(echo $FAILED); FAILED=""
  [ ! -f "$STATE/again/failed" ] || FAILED=$(cat "$STATE/again/failed")
  CRASHED="$CRASHED $(crashed again $rc)"
  echo "first run failed: $FIRST"
  echo "failed again when run alone: ${FAILED:-nothing}"
fi

for p in $PORTS; do ! listening "$p" || CRASHED="$CRASHED server-left-on-port-$p"; done
FAILED=$(echo $FAILED $CRASHED)
[ -z "$FAILED" ] && echo "ALL TESTS PASSED" || { echo "FAILED: $FAILED"; exit 1; }
