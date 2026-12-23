#!/bin/sh
# The tests of the one Worker (test/api/*.mjs) against `wrangler dev` on this computer: free, nothing real is touched.
#   test/api.sh                 every test
#   test/api.sh isolation       just these, by file name
# Each test gets its own server with nothing in it. It is given:
#   BASE          the site                 SETUP_SECRET   opens /setup (test/api/helpers.mjs signs in and makes trips)
#   STATE         the folder with the server's databases
# TEST_PORT (8788; the inspector is that + 1000). SKIP_BUILD=1 uses dist/ as it is.
cd "$(dirname "$0")/.." || exit 1
PORT=${TEST_PORT:-8788}
export npm_config_update_notifier=false WRANGLER_SEND_METRICS=false
if curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/"; then echo "port $PORT is in use: stop what runs there, or set TEST_PORT" >&2; exit 1; fi
[ -n "$SKIP_BUILD" ] && [ -f dist/index.html ] || npx vite build --logLevel error || exit 1

TEMP=$(mktemp -d); PID=""
tree() { for c in $(pgrep -P "$1" 2>/dev/null); do tree "$c"; done; echo "$1"; }
stop() {
  [ -z "$PID" ] || { kill $(tree "$PID") 2>/dev/null; wait "$PID" 2>/dev/null; }
  PID=""
}
trap 'stop; rm -rf "$TEMP"' EXIT
trap 'exit 130' INT TERM HUP

export BASE="http://localhost:$PORT" SETUP_SECRET="only-for-tests-$(node -p 'crypto.randomUUID()')"
FAILED=""
[ $# -gt 0 ] || set -- $(ls test/api/*.mjs | sed 's/.*\///; s/\.mjs$//' | grep -vE '^helpers$|-harness$')
for t in "$@"; do
  # These two also look inside the store, which a running Worker doesn't let them: first on node:sqlite. data.mjs then
  # starts a small Worker of its own, with a real Durable Object.
  case $t in data|mcp) echo "── $t, on node:sqlite"; (unset BASE; node "test/api/$t.mjs") || FAILED="$FAILED $t(node:sqlite)";; esac
  if [ "$t" = data ]; then echo "── $t, in a Durable Object"; (unset BASE; PORT=$PORT node test/api/data.mjs) || FAILED="$FAILED $t"; continue; fi
  export STATE="$TEMP/$t"
  node_modules/.bin/wrangler dev -c wrangler.jsonc --port "$PORT" --inspector-port "$((PORT + 1000))" --persist-to "$STATE" --var "SETUP_SECRET:$SETUP_SECRET" > "$TEMP/$t.log" 2>&1 &
  PID=$!
  i=0; until curl -s -o /dev/null --max-time 2 "$BASE/setup"; do
    i=$((i+1)); if [ $i -gt 120 ] || ! kill -0 $PID 2>/dev/null; then echo "the Worker didn't start"; cat "$TEMP/$t.log"; exit 1; fi
    sleep 0.5
  done
  echo "── $t"
  node "test/api/$t.mjs" || { FAILED="$FAILED $t"; tail -40 "$TEMP/$t.log"; }
  stop
done
[ -z "$FAILED" ] && echo "ALL API TESTS PASSED" || { echo "FAILED:$FAILED"; exit 1; }
