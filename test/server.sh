# Sourced by test/api.sh and test/local.sh: the built app and `wrangler dev` on this computer. Every server keeps its
# databases in a folder of its own under $TEMP, removed at the end, so your .wrangler state and secrets stay out of it.
#   TEST_PORT (8788; the inspector is that + 1000) · SKIP_BUILD=1 uses dist/ as it is
#   TEST_BROWSER=webkit (test/local.sh only): the engine of Safari instead of Chromium
PORT=${TEST_PORT:-8788}
export npm_config_update_notifier=false WRANGLER_SEND_METRICS=false
SCHEME=http
# Safari keeps the sign-in cookies (Secure) only over https, on localhost too: a certificate made by wrangler, for these tests.
[ "$TEST_BROWSER" != webkit ] || { SCHEME=https; export NODE_TLS_REJECT_UNAUTHORIZED=0 NODE_NO_WARNINGS=1; }
export BASE="$SCHEME://localhost:$PORT" SETUP_SECRET="only-for-tests-$(node -p 'crypto.randomUUID()')"
if curl -sk -o /dev/null --max-time 2 "$BASE/"; then echo "port $PORT is in use: stop what runs there, or set TEST_PORT" >&2; exit 1; fi
[ -n "$SKIP_BUILD" ] && [ -f dist/index.html ] || npx vite build --logLevel error || exit 1

# The Worker asks for places here, never at the real service. Nobody answers unless a test does (test/api/assistants.mjs).
export PHOTON_URL="http://127.0.0.1:$((PORT + 2000))/api/"

TEMP=$(mktemp -d); PID=""
tree() { for c in $(pgrep -P "$1" 2>/dev/null); do tree "$c"; done; echo "$1"; }
stop() {   # only what this run started
  [ -z "$PID" ] || { kill $(tree "$PID") 2>/dev/null; wait "$PID" 2>/dev/null; }
  PID=""
}
trap 'stop; rm -rf "$TEMP"' EXIT
trap 'exit 130' INT TERM HUP

start() {   # $1: a name for its folder and log. STATE: where the tests find its databases
  export STATE="$TEMP/$1"; LOG="$TEMP/$1.log"
  node_modules/.bin/wrangler dev -c wrangler.jsonc --port "$PORT" --local-protocol "$SCHEME" \
    --inspector-port "$((PORT + 1000))" --persist-to "$STATE" --var "SETUP_SECRET:$SETUP_SECRET" --var "PHOTON_URL:$PHOTON_URL" > "$LOG" 2>&1 &
  PID=$!
  i=0
  until curl -sk -o /dev/null --max-time 2 "$BASE/setup"; do
    i=$((i+1))
    if [ $i -gt 240 ] || ! kill -0 $PID 2>/dev/null; then
      echo "the Worker didn't start"
      cat "$LOG"
      exit 1
    fi
    sleep 0.5
  done
}
