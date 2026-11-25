#!/bin/sh
# Deploy one trip: scripts/deploy.sh <trip> [branch]
#   <trip>  a file in trips/ (trips/<trip>.toml: its Cloudflare Pages project, database and address)
#   branch  "main" = the live site (default: a preview on branch "v2", which uses the trip's test database)
# Builds the working tree. For the live site, prefer pushing main: the pre-push hook builds the exact commit for every trip.
set -e
cd "$(dirname "$0")/.."
TRIP=${1:?usage: scripts/deploy.sh <trip> [branch]}; BRANCH=${2:-v2}
CFG="trips/$TRIP.toml"; [ -f "$CFG" ] || { echo "no $CFG"; exit 1; }
cp "$CFG" wrangler.toml
PROJECT=$(sed -n 's/^name = "\([^"]*\)".*/\1/p' "$CFG" | head -1)
# The live-updates worker all trips share: deploy it once per Cloudflare account (the push hook redeploys it when live/ changes).
if ! npx wrangler deployments list --name trip-map-live >/dev/null 2>&1; then
  echo "deploying the shared live-updates worker (trip-map-live) for this account"
  (cd live && npx wrangler deploy)
fi
npx vite build --logLevel warn
npx wrangler pages deploy dist --project-name "$PROJECT" --branch "$BRANCH"
