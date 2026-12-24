#!/bin/sh
# The app in real browsers against the one Worker, on this computer (`wrangler dev`): free, nothing real is touched, and
# no map or search service is ever asked (test/stubs.mjs answers for them).
#   test/local.sh                   every test, one after another
#   test/local.sh sync drawer       just these, by file name
#   TEST_JOBS=3 test/local.sh       three at a time. What fails is run once more, alone, and both results are shown:
#                                   drawer makes real gestures and can fail on a busy computer
#   TEST_BROWSER=webkit test/local.sh webkit    the main flows in the engine of Safari
#   TEST_RESULTS=<folder> test/local.sh   pictures and logs of what fails go there (test/evidence.mjs)
# One server for all. Every test makes a trip of its own (test/helpers.mjs), so they need no order and no cleaning up.
# Settings: test/server.sh. PLAYWRIGHT_BROWSERS_PATH may point to the browsers.
cd "$(dirname "$0")/.." || exit 1
[ $# -gt 0 ] || set -- $(node test/list.mjs app)   # every file in test/ that is a test
for t in "$@"; do [ -f "test/$t.mjs" ] || { echo "no test/$t.mjs"; exit 1; }; done
. test/server.sh
start site
node test/host.mjs || exit 1   # the host of this install, whose sign-in the tests share: $STATE/host.json

JOBS=${TEST_JOBS:-1}
: > "$TEMP/failed"   # the names of the tests that failed, one a line
one() {
  echo "── $1"
  node "test/$1.mjs" || echo "$1" >> "$TEMP/failed"
}
# The same for several at a time: the output of each comes in one piece, when it is done. $1: the test, $2: $TEMP
BESIDE_OTHERS='
  node "test/$1.mjs" > "$2/$1.out" 2>&1 || echo "$1" >> "$2/failed"
  { echo "── $1"; cat "$2/$1.out"; }
'
if [ "$JOBS" -eq 1 ]; then
  for t in "$@"; do one "$t"; done
else
  printf '%s\n' "$@" | xargs -P "$JOBS" -I{} sh -c "$BESIDE_OTHERS" _ {} "$TEMP"
  AGAIN=$(cat "$TEMP/failed")
  if [ -n "$AGAIN" ]; then
    echo "════ failed next to the others:" $AGAIN "- again, alone"
    : > "$TEMP/failed"
    for t in $AGAIN; do one "$t"; done
  fi
fi

FAILED=$(echo $(cat "$TEMP/failed"))   # on one line
if [ -z "$FAILED" ]; then echo "ALL TESTS PASSED"; exit 0; fi
echo "════ the end of the server's log"
grep -v '^\[wrangler:info\]' "$LOG" | grep -iE -A8 'error|uncaught|exception' | tail -40
[ -z "$TEST_RESULTS" ] || { mkdir -p "$TEST_RESULTS" && cp "$LOG" "$TEST_RESULTS/server-$$.log"; }
echo "FAILED: $FAILED"
exit 1
