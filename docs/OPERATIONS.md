# Operations

## People, links and devices
Everything is in the app, in **Admin** (the cog button, only admins see it):
- **People**: add people, links, roles.
- **Devices**: every signed-in device, and who is online now.
- **History**: every change and sign-in. Filter by kind (🔒 Access, Places, Deleted, Settings), search, export as CSV;
  anything can be brought back.
- **Stats**: places, who is active and how much they changed, the last 14 days, database size.
- **Categories**: start from a template, and edit categories, sub-categories, icons, colours, place fields, quick
  filters and search ideas ([BUILD-A-MAP.md](BUILD-A-MAP.md)).
- **Languages**: translate the interface, add a language.
- **Settings**: name, city, dates, time zone, distances (walk, drive or hike), km/mi, street or topographic map,
  sign-out after N unused days, and all settings as checked JSON.
- **Alerts:** a refused sign-in puts a red number on the cog (and a message if the app is open); it opens the Access history.
- **Admins:** any person can be made an admin (role menu on their row). The trip's creator (first owner) can't be changed
  by other admins, and there is always at least one admin. **Rename** someone (where they stay follows); **Bring back**
  someone removed (Removed people), with a new link.
- **Lock everything** (bottom of People): signs out every device but yours and gives everyone a new link (optionally yours
  and the Claude connector's too); the new links are shown once to send.
- **Unused devices** are signed out only if the owner sets a number of days (Settings; 0 = never, the default).
- **Add someone:** type a name, choose "Can only view" (the default) or "Can edit", tap **Make their link**, then **Share…** (WhatsApp) or **Copy**.
  The link is shown once; you can always make a new one.
- **New link:** the old link stops working; opening it says "This link has expired, ask <owner> for a new link".
  Devices already signed in stay signed in, unless you tick **Also sign out their devices** (a signed-out phone says who to ask).
- **Devices per link:** each person's link works on at most 2 devices at once by default (choose 1–5 when adding them, or
  later with **max n** on their row; the owner starts with 3 so scripts and smoke tests can sign in). A link already in use
  on that many devices refuses a new sign-in ("ask <owner> to sign out an old device or allow one more"), and the attempt
  shows in History as 🔒 with the device and city. Devices already signed in are never cut off by a lower limit: sign them out.
- **Meet here** (📍 button, everyone, viewers too): drop a pin for all, from GPS ("Where I am now") or a point on the
  map, with a note, for 1–12 hours. One per person; others get a toast, a banner on the list and a pin on the map.
  Removed by its owner or an admin, or by itself when it expires. Docs `meet/<personId>`, API `/api/meet`.
- **Delete a place** (owner only): the bin button on its page. Bring it back from History.
- **Sign out** a single device, or **Sign out all** of someone's devices; **Remove** takes away all access at once.
- **Stays at:** choose where each person sleeps; their distances and home button use it. Add a new stay with +, category "Stay".
- **Language:** each person's language (set when adding them, changeable later); everyone can change their own in Trip info (the briefcase button) → Language.
- Every one of these actions is in Activity.

A new trip's first owner (and Claude) are created by `scripts/new-trip.mjs`; their links go to `.links-<trip>` (hashes only in the database).

## Claude connector
In claude.ai → Settings → Connectors → Add custom connector, URL `<trip site>/mcp/<the Claude person's link token>` (each trip has its own connector)
(make a new address any time: People → Claude → New link, then paste it into the connector). Tools: `get_instructions`, `get_trip_brief`, `update_trip_brief`,
`get_trip_config`, `update_trip_config` (trip settings, checked by `checkTripConfig` in lib/shared.js), `list_languages`,
`get_ui_strings`, `set_ui_strings` (the trip's languages), `list_places`, `search_places`, `get_place`, `create_place`,
`update_place`, `delete_place`, `set_place_photo`, `get_activity`, `get_history`, `restore_version`, `apply_template` (start the
categories, fields, filters, ideas, map style and distances from a template). The connector tells Claude to use these tools only when
the conversation is about that trip. Any other MCP client works with the same URL (Streamable HTTP, JSON-RPC `tools/list` and
`tools/call`); without MCP, `scripts/mcp.mjs` calls the same tools from the command line.

## History and restoring
- In the app: clock button → Activity (filter by person), or a place → History. "Restore this version" / "Bring it back".
- SQL: `npx wrangler d1 execute <trip database> --remote --command "SELECT id, datetime(at/1000,'unixepoch'), who, action, doc_id, changes FROM activity ORDER BY id DESC LIMIT 50"`

## Backups
```sh
npx wrangler d1 export <trip database> --remote --output backups/<trip>-$(date +%F).sql
```
D1 also keeps 30 days of point-in-time recovery: `npx wrangler d1 time-travel info <trip database>`.

## Photos and map tiles
Photos: Claude sets them with `set_place_photo` (it downloads the picture into the trip), people upload them in the app;
both are stored in the trip's database (table `blobs`, up to 240 MB of photos per trip; each ≤ 1.8 MB). Map tiles (table
`tiles`, up to 2,500 kept) are drawn by Esri World Street Map (or World Topo Map, `mapStyle: "topo"`) the first time they
are looked at inside the trip's area, then kept. Photos and tiles from files on this
computer: `node scripts/import-media.mjs <site> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <folder>`.

## Changing the database
1. Add the change to `schema.sql` (what a new trip gets) and as `migrations/migrations-v<N>-<what>.sql` (for existing trips),
   written so it can run twice (`CREATE TABLE IF NOT EXISTS …`).
2. `scripts/migrate.sh migrations/<file>.sql` applies it to every trip's test copy; test on a preview.
3. `scripts/migrate.sh migrations/<file>.sql --live` applies it to every live database. Only then deploy the code that needs
   it, to every trip: `scripts/deploy.sh <trip> main` (nothing checks this order for you).

Migrations so far (each is in `schema.sql` too, so a new trip needs none of them):
- `v2-baseline`, `v2-alter`: the database version of the app (docs, activity, seq).
- `v3-people`: people and device sessions.
- `v4-lang`: each person's language.
- `v5-media`: photos and tiles in the database.
- `v6-retired-links`: expired-link messages and the devices-per-link limit.

## Free-plan limits
Per Cloudflare **account** (all trips and their previews together):
- **Workers / Pages Functions: 100,000 requests a day.** Every page load, photo, tile and API call of every trip counts
  (the app's code files and the update check don't: `static/_routes.json`). A new phone saves the whole trip for offline use
  in packs (about 100 requests for ~90 MB); after that, opening the app costs about one request, and coming back to it while
  the live connection is up costs none. Over the limit, sites pause until 00:00 UTC; nothing is ever charged on the free plan.
  Heavy testing is what reaches it: prefer `test/local.sh`, and the preview tests block the offline download.
- **D1: 5 GB in total, 5 million reads a day.** A trip with ~250 places, their photos and ~400 tiles is about 70 MB.
- **Durable Objects: 100,000 requests a day** (live updates). **Pages: 500 deploys a month** (each `scripts/deploy.sh` is one per trip).
A few people on a trip use a small fraction of each.

## Translations
After adding or changing places in English, ask Claude (on the phone or here): "translate the new places". It uses
`list_places {untranslated:"<code>"}` etc. and writes `tr` through the connector, logged as Claude.
Bulk jobs from this computer: `node scripts/mcp.mjs <base> .mcp_token-<trip> --batch jobs.json` (each job `{tool, args}`).
Ready-made interface translations (Russian, Ukrainian, Slovak) are in `translations/`; load one with `set_ui_strings`.
To add an interface text: write it in English inside `t("…")` (or `tk("…")` when it is shown later through a variable).
The build lists it; each trip then asks Claude to translate what is missing (`get_ui_strings {lang, missing:true}`).
Untranslated texts show in English.

## Upgrading a trip from the first (file-based) version
The first version kept trip details in the code (photos and tiles in `static/`, translations in `web/src/i18n/*.json`,
the city and map area in the code). To move such a trip:
1. Put its files in an upgrade folder outside git (see `scripts/upgrade-trip.mjs` for the layout: `config.json`,
   `i18n/<code>.json`, `media/`, optional `renames.json` and `brief-append.md`).
2. Apply `migrations/migrations-v5-media.sql` to its databases, and deploy the new version (`scripts/deploy.sh <trip> main`).
3. Right away: `node scripts/upgrade-trip.mjs <site> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <folder>`. It is safe to run again.
4. Sign out the device the script used (People screen). Phones pick up the new version by themselves and keep their offline
   copy and unsent edits (`moveOldCopy` in `web/src/data/sync.ts`).

## Moving an old trip into the new Worker
For the one-Worker version (docs/CONTRACTS.md): [MIGRATE.md](MIGRATE.md), step by step. The scripts are `legacy-backup.mjs`
(the old database into a folder; `--check`: has it changed since?), `legacy-export.mjs` (the folder into an archive),
`import-token.console.js` (the import token, made in the owner's browser) and `import-trip.mjs` (the archive into an empty trip).

## Tests that cost no Cloudflare requests
`test/api.sh` tests the server (`worker/`) with `wrangler dev`: trips kept apart, invitations, passkeys, sockets, the data
routes, an import with the two scripts, the connector, the `/setup` page and the app's data layer in a browser.
`test/local.sh` tests the app's screens in real browsers on the same Worker. For both, `<name> …` runs some of the tests,
`TEST_PORT` changes the port (8788; the inspector is that + 1000) and `SKIP_BUILD=1` uses `dist/` as it is. They keep their
databases in a temporary folder, so your `.wrangler` state and secrets stay as they are, and they stop only the servers they
started. A new file in `test/` or `test/api/` is a test from the moment it exists (`test/list.mjs`). `TEST_RESULTS=<folder>`
keeps a picture and a log of every open page when a check fails. `TEST_JOBS=3 test/local.sh` runs three tests at a time; what fails is run once more on its own, because `drawer`
makes gestures that have a speed, and can fail on a busy computer. After deploying, run the light smoke test `test/trip-config.mjs`
against the site (README → Development).

**On GitHub** (`.github/workflows/ci.yml`): every push to `main` or a `ci/` branch, and every pull request. The tests run in three
parts side by side, divided by `test/list.mjs`; WebKit is one of them. When something fails, its pictures and logs are under
Artifacts on the run's page for a week (`failed-1` to `failed-3`). A failed test is not tried again by itself: a check that
passes only sometimes has found something, in the app or in the test. Usual causes in a test are looking once instead of until
it is so (`until`, `d.has`, `d.says`), and looking for a message that has gone again (`d.toasted` remembers them).

**On a deployed Worker** (one of its own, under another name and with its own `SETUP_SECRET`, never one with a real trip):
`BASE=https://… SETUP_SECRET=… node test/cloud/<name>.mjs`. Each run ends the host's older passkeys there and leaves its trips.
`browsers` has passkeys in Chromium and cookies in WebKit over https; `live` has sockets after a long silence, many phones joining
at once and a passkey check that gets old; `import` times the import of an archive (`big-trip.mjs` makes an invented one of 80 MB:
about 60 requests and 7,000 rows written). `test/api/isolation.mjs` runs there too, once: it skips what looks into the databases.

| Test | Checks |
|---|---|
| `new-trip` | An empty trip set up only through the connector: settings, a language, a place. Then the nature template, place fields, a dated stay and the topo map. |
| `pins` | The first look: every pin on the free part of the map (small city, road trip, one place; phones and a laptop), and a message never over a form. |
| `address`, `passkeys` | Readable addresses and what a stranger sees; owners' passkeys with a virtual authenticator. |
| `two-trips`, `offline-map` | Two trips on one phone stay apart; the map saved for offline. |
| `webkit` | The main flows in WebKit, the engine of Safari, over https. Not part of `test/local.sh` without names: `TEST_BROWSER=webkit test/local.sh webkit`. |
| `trip-config` | Smoke test for any trip, local or deployed: name, map area, media, nothing public. |
| `e2e` | Two phones editing live, offline, history and restore, search. |
| `slow` | What goes wrong only on a slow phone or with quick fingers, made slow on purpose: Back twice, a screen still loading, a better position while the map moves, two messages at once. |
| `requests` | The free-plan request budget per phone. |
| `pinch`, `drawer` | Map gestures (the map stays under the fingers at every step; how smooth it is without the drawn map) and the drawer on a slow phone. |
| `categories`, `action-cat`, `ratings` | Categories, sub-categories, quick filters, ratings and crowds. |
| `locate`, `stays-lang` | "Where am I", stays and homes, languages. |
| `people`, `admin` | Access, links, devices, roles, every Admin tab. |
| `photo-blob`, `meet` | Photos are served as images; "Meet here". |
| `templates` | Templates, the category editor, place fields and field filters, dated stays, the topo switch. |
| `edit` | Two phones edit one place: a save sends only what was changed in the form. |
| `sync` | Failed catch-ups retried, refused edits listed under "Not saved", unsent edits across tabs, sign-out and another person. |

`perf`, `latency` and `shots` are measurements, run only by name: `test/local.sh shots` writes pictures of every screen to
`test/shots/`.

**Run a trip locally** (to look around, or to try a change by hand):
```sh
cp .dev.vars.example .dev.vars       # choose a setup secret
npm run dev:worker                   # then open http://localhost:8787/setup
```
