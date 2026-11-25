#!/bin/sh
# Apply a database change to every trip (each trip's live database and its test copy):
#   scripts/migrate.sh migrations/<file>.sql            test copies only (try it there first)
#   scripts/migrate.sh migrations/<file>.sql --live      then the live databases too
# Write migrations so they can run twice (CREATE TABLE IF NOT EXISTS …). New trips get schema.sql, which is complete.
set -e
cd "$(dirname "$0")/.."
FILE=${1:?usage: scripts/migrate.sh <file.sql> [--live]}; LIVE=$2
for CFG in trips/*.toml; do
  cp "$CFG" wrangler.toml
  set -- $(sed -n 's/^database_name = "\([^"]*\)".*/\1/p' "$CFG")   # $1 live database, $2 test copy
  echo "$(basename "$CFG" .toml): test copy $2"
  npx wrangler d1 execute "$2" --env preview --remote --yes --file "$FILE" | grep -E "Executed|ERROR"
  if [ "$LIVE" = "--live" ]; then
    echo "$(basename "$CFG" .toml): live $1"
    npx wrangler d1 execute "$1" --remote --yes --file "$FILE" | grep -E "Executed|ERROR"
  fi
done
