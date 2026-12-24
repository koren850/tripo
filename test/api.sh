#!/bin/sh
# The tests of the one Worker (test/api/*.mjs) against `wrangler dev` on this computer: free, nothing real is touched.
#   test/api.sh                 every test
#   test/api.sh isolation       just these, by file name
# Each test gets its own server with nothing in it. It is given:
#   BASE          the site                 SETUP_SECRET   opens /setup (test/api/helpers.mjs signs in and makes trips)
#   STATE         the folder with the server's databases
# Settings: test/server.sh.
cd "$(dirname "$0")/.." || exit 1
. test/server.sh
FAILED=""
[ $# -gt 0 ] || set -- $(node test/list.mjs api)   # every file in test/api/ that is a test
for t in "$@"; do
  # These two also look inside the store, which a running Worker doesn't let them: first on node:sqlite.
  case $t in data|mcp)
    echo "── $t, on node:sqlite"
    (unset BASE; node "test/api/$t.mjs") || FAILED="$FAILED $t(node:sqlite)"
  esac
  # data.mjs then starts a small Worker of its own, with a real Durable Object.
  if [ "$t" = data ]; then
    echo "── $t, in a Durable Object"
    (unset BASE; PORT=$PORT node test/api/data.mjs) || FAILED="$FAILED $t"
    continue
  fi
  start "$t"
  echo "── $t"
  if ! node "test/api/$t.mjs"; then
    FAILED="$FAILED $t"
    tail -40 "$LOG"
    [ -z "$TEST_RESULTS" ] || { mkdir -p "$TEST_RESULTS" && cp "$LOG" "$TEST_RESULTS/server-$t.log"; }
  fi
  stop
done
if [ -n "$FAILED" ]; then echo "FAILED:$FAILED"; exit 1; fi
echo "ALL API TESTS PASSED"
