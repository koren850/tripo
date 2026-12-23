# Notes for AI assistants (Claude, or any other LLM or coding agent)

This repo is Tripopotamus: a private, live, offline-capable trip map for **any** trip (city, hiking, road trip, beach, ski…).
Each trip has its own Cloudflare project and database (`trips/<trip>.toml`). Everything about a trip lives in its
database, never in the code: places, photos, tiles, people, languages, translations, settings, and its **shape**
(categories, sub-categories, place fields, filters, search ideas, map style).

## Read first, in this order
1. `README.md`: what it is, the settings table, the repo layout.
2. `docs/BUILD-A-MAP.md`: **building a great map for a kind of trip**. Templates, categories, place fields, filters,
   stays with dates, map style and offline sizing, languages, a checklist, and a worked hiking example.
3. `docs/NEW-TRIP.md`: setting up a new trip on Cloudflare, step by step.
4. `docs/HOW-TO.md`: exact recipes for every change (app, connector tool, or command line).
5. `docs/ARCHITECTURE.md` (data, sync, offline, the HTTP API), `docs/OPERATIONS.md` (people, the connector, tests,
   migrations, limits), `docs/SECURITY.md`.

## Working on a trip's data
- Use the trip's connector (MCP: `<site>/mcp/<token>`; any MCP client), or `node scripts/mcp.mjs <site> <token-file> <tool> '<json>'`,
  so every change is checked and logged. Call `get_instructions` first: it gives the place schema, **this trip's**
  categories, tags and fields, and the research rules. Raw `wrangler d1 execute` is for maintenance only (it skips history).
- The server validates everything (`checkTripConfig`, `checkPlace` in `lib/shared.js`); its error messages say what is
  allowed. `categories`, `filters`, `quick`, `ideas`, `fields` and `local` are replaced as a whole: `get_trip_config` first.
- Research before adding: real, open on the trip dates, the pin on the right spot, honest `confidence`, no invented ratings.

## Working on the code
- Code must stay trip-generic: no trip-specific text, place or person in code. A new kind of trip is data (a template in
  `lib/presets.js` at most).
- Work on a branch, `npm run typecheck`, `test/local.sh` (free: every test on this computer, on a fictional sample trip;
  `test/local.sh <name>` for some). Then `scripts/deploy.sh <trip>` (a preview on the test database) and the smoke test
  `test/trip-config.mjs` against it. Pushing to git deploys nothing: after merging, `scripts/deploy.sh <trip> main` for every trip.
- New interface texts go through `t("…")` (or `tk("…")` when shown later through a variable); the build lists them for translation.
- A new setting: see the "Changing the code" table in `docs/HOW-TO.md` (validation, the app's `readCfg`, the connector schema, docs).
- Database changes: `schema.sql` + `migrations/`, `scripts/migrate.sh` (test copies), then `--live`, then deploy every trip.

## Rules
- **Free-plan limit:** 100,000 Function requests a day for the whole Cloudflare account. Keep tests light (service worker blocked); prefer `test/local.sh`.
- Test data is always invented: never put real people or trips in the repo.
- People and access are managed by each trip's owner in the app. Don't add or remove people unless the owner asks.
- Never commit or print `trips/*.toml`, `.links*`, `.tokens*.json`, `.mcp_token*`, `.dev.vars`, `wrangler.toml` (generated). Never print tokens.
