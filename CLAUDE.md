# Notes for Claude sessions

- This repo is a trip map for **any** trip. Each trip has its own Cloudflare project and database (`trips/<trip>.toml`);
  everything about a trip (places, photos, tiles, people, languages, translations, settings) lives in its database, never in the code.
  The trips this computer deploys are the files in `trips/` (git-ignored). Read README.md and docs/ before changing anything.
  A new trip: follow docs/NEW-TRIP.md (template: docs/trip-template.toml; setup: scripts/new-trip.mjs).
  Adding or changing anything in a trip: docs/HOW-TO.md.
- **Data changes** (places, the brief, trip settings, translations): use that trip's Claude connector (MCP) so every change is
  logged as Claude, or `scripts/mcp.mjs <site> <token-file> …`. Raw `wrangler d1 execute` only for maintenance.
- Follow the place schema and research protocol from the connector's `get_instructions` tool.
- **App changes:** work on a branch, `scripts/deploy.sh <trip>` (preview + test database), run the tests against the preview,
  then merge to main and `git push` (the hook deploys every trip). Keep `npm run typecheck` clean. New interface texts go
  through `t("…")` (or `tk("…")` when shown later through a variable); the build lists them for translation.
- Before shipping, run `test/local.sh` (free: every test on this computer, on a fictional sample trip), then the smoke test
  `test/trip-config.mjs` against the preview. Test data is always invented: never put real people or trips in the repo.
- **Free-plan limit:** 100,000 Function requests a day for the whole Cloudflare account. Keep tests light (service worker blocked).
- People/access are managed by each trip's owner in the app. Don't add or remove people unless the owner asks.
- Never commit `trips/*.toml`, `.links*`, `.tokens*.json`, `.mcp_token*`, `.dev.vars`, `wrangler.toml` (generated). Never print tokens in chat.
