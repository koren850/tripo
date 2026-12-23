<h1 align="center">Tripopotamus</h1>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/tripo-3d-still.png">
    <img src="docs/brand/tripo-3d.gif" width="480" alt="Tripo, a bored-looking yellow hippo toy with red headphones, one raised eyebrow and two square teeth">
  </picture>
</p>

<p align="center">A friendly shared map for group trips.</p>

A private map for planning a trip together with the people you travel with. Everyone gets the same map on their phone:
the places you want to see, eat at and visit, where each person is staying, and what's done. It updates live, keeps
working with no signal, and runs entirely on Cloudflare's free plan.

One copy of this code can host any number of trips. Each trip has its own web address and database, and
**everything about a trip lives in its database**: places, photos, map tiles, people, languages, the trip's name, dates
and map area. The code itself is the same for every trip.

## What it does
- **Shared and live.** When someone adds a place, wishlists it, marks it done or edits it, every other phone updates within about a second.
- **Works offline.** The app, the trip's map and every photo are saved on each phone. Edits made offline are sent when the phone is back online.
- **Nothing gets lost.** Every change is stored with who made it and when, and any version can be restored from the Activity screen.
- **Everyone's own stay.** Each person's home (flat, hotel…) is their base for walking distances and the home button.
- **Any languages.** A trip picks its languages; the interface and place texts are translated in its database, and each person chooses theirs. Right-to-left languages work too.
- **Private.** Only people with a personal link can open a trip. The trip's owner adds people, cancels links and signs devices out.
- **Any kind of trip.** City, hiking, road trip, beach, ski… Categories, sub-categories, place fields (distance, difficulty…),
  filters, search ideas, the map style (streets or topographic) and how distances show are the trip's data: start from a
  template and change anything in the app. No code change for a new kind of trip ([docs/BUILD-A-MAP.md](docs/BUILD-A-MAP.md)).
- **Works with Claude.** Each trip has a connector (MCP) so Claude can research places, add them with photos, translate, and answer questions about the trip.
- **Free.** Cloudflare Pages, D1 and Durable Objects on the free plan, no card needed. A limit can pause a site until the next day; nothing is ever charged.

## Start a trip
The full guide is [docs/NEW-TRIP.md](docs/NEW-TRIP.md) (about 20 minutes of commands). In short:
```sh
npm install && npx wrangler login
npx wrangler d1 create lisbon && npx wrangler d1 create lisbon-dev           # the trip's database and its test copy
npx wrangler pages project create lisbon-trip --production-branch main       # its web address
mkdir -p trips && cp docs/trip-template.toml trips/lisbon.toml              # fill in the names, ids and address
node scripts/new-trip.mjs lisbon --owner "Anna" --template city              # tables, you as owner, Claude; city|nature|road|beach|ski
scripts/deploy.sh lisbon main
```
Then open your link (in `.links-lisbon`) on your phone, add the trip's connector in claude.ai, and ask Claude to set the
trip up: dates, map area, languages, your stay and the places you'd love.

## Documentation
| Read | For |
|---|---|
| [docs/NEW-TRIP.md](docs/NEW-TRIP.md) | Starting a trip step by step: Cloudflare, setup, Claude, inviting people, before, during and after the trip, troubleshooting |
| [docs/BUILD-A-MAP.md](docs/BUILD-A-MAP.md) | Building a great map for any kind of trip (for people and AI assistants): templates, categories, place fields, filters, stays, map and offline sizing, languages, a checklist and a worked hiking example |
| [docs/HOW-TO.md](docs/HOW-TO.md) | Adding and changing anything: places, photos, stays, people, settings, the map, languages, the brief, categories, code |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Running a trip: people and links, the Claude connector, history and backups, translations, free-plan limits |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works: data, writes and history, live sync, offline, stays, the trip's shape, the HTTP API, languages |
| [docs/SECURITY.md](docs/SECURITY.md) | Who can get in, and the protections |
| [CLAUDE.md](CLAUDE.md) | Rules for Claude Code sessions working on this repo |

## How it fits together
| Per trip | Shared by every trip |
|---|---|
| `trips/<trip>.toml` on your computer (not in git): its Cloudflare Pages project, database ids, address and live room | The app, the server functions and the Claude connector (this repo) |
| Its D1 database: settings (`trip/config`), the brief, places, photos, map tiles, people and devices, languages, history | One live-updates worker per Cloudflare account (`live/`), with a separate room per trip |

Trip settings (`trip/config`, set through Claude or the connector; checked by `checkTripConfig` in `lib/shared.js`):

| Setting | What | Example |
|---|---|---|
| `title`, `city` | names in the app, page title and home-screen icon | `"Lisbon trip"`, `"Lisbon"` |
| `start`, `end` | trip dates | `"2027-04-10"` |
| `tz` | time zone | `"Europe/Lisbon"` |
| `center` | where the map starts | `{ "lat": 38.711, "lng": -9.139 }` |
| `bounds` | how far the map pans; "where am I" and new map tiles only work inside | `[[38.65, -9.25], [38.80, -9.05]]` |
| `offline` | map area saved on phones (aim for ≤ 1000 tiles ≈ 90 MB) | `{ "bounds": …, "minZoom": 12, "maxZoom": 16 }` |
| `local` | title and city in other languages | `{ "pt": { "title": "Viagem a Lisboa", "city": "Lisboa" } }` |
| `travel`, `units` | distances as walking times, driving times or just the distance (`"hike"`), in km or miles | `"drive"`, `"mi"` |
| `idleDays` | devices unused this many days are signed out (default 0: never) | `14` |
| `categories` | the trip's categories (with `base: "none"`: only these, in order; without: changes to the built-in city ones): name, icon (a drawing or an emoji), colour, sub-categories | `{ "surf": { "name": "Surfing", "icon": "🏄", "subs": [["lessons", "Lessons"]] } }` |
| `base`, `preset` | `"none"`: only the trip's own categories, in order (set by a template or Admin → Categories); `"city"` or unset: the built-in ones plus changes. `preset`: the template it started from (information) | `"none"`, `"nature"` |
| `filters`, `quick` | the trip's own quick filters (by tag or sub-category, up to 12); which built-in ones show (veg, indoor, free, calm) | `[{ "key": "xmas", "emoji": "🎄", "label": "Christmas", "tags": ["christmas"] }]`, `["free"]` |
| `ideas` | search ideas under an empty search box | `[["🥾", "hike"], ["💧", "water"]]` |
| `fields` | the trip's own place fields (up to 12; places keep values in `extra`); a filter can use one (`field: {key, eq}` or `{key, min, max}`) | `[{ "key": "km", "label": "Distance", "type": "number", "unit": "km", "cats": ["trail"] }]` |
| `mapStyle` | `"topo"`: the topographic map (contours, trails) instead of streets; changing it clears the stored tiles | `"topo"` |

## Development
React 19, TypeScript, Vite, Zustand and Leaflet, with IndexedDB for the offline copy and a hand-written service worker.
Server: Cloudflare Pages Functions, D1 (SQLite) and a Durable Object for live updates. Node.js 22.19 or newer.

```sh
npm run typecheck && npm run typecheck:server
npm test                          # unit tests
test/local.sh                     # every test, on this computer (free: no Cloudflare requests)
test/local.sh e2e drawer          # just some of them
TEST_JOBS=3 test/local.sh         # three tests at the same time
test/api.sh                       # the tests of the server (worker/)
scripts/deploy.sh <trip>          # a preview on the trip's test database (https://v2.<address>)
scripts/deploy.sh <trip> main     # the live site (pushing to git deploys nothing)
```

**Tests.** `test/local.sh` builds the app, starts the Worker with `wrangler dev` and checks it in real browsers. Each test
makes a trip of its own from a fictional "Sample trip" (`test/fixtures/sample.mjs`: Lisbon, Anna, Ben and Mia, about 120
made-up places): two phones editing live, offline, history and restore, passkeys, invitations, languages, location. Map and
search services are never asked (`test/stubs.mjs`). Needs `npx playwright install chromium webkit` once. The databases are
in a temporary folder, so your own are left alone. Settings: `TEST_PORT` (8788), `SKIP_BUILD=1`. For a deployed trip there is
a light smoke test: `BASE=https://<site> CODE_FILE=<file> node test/trip-config.mjs`, where the file holds a code from
**People → Add a phone** (it lasts 10 minutes and works once).

**Deploying.** Only by hand: nothing deploys when you push. Run `npm run typecheck`, then `scripts/deploy.sh <trip> main`
for each trip in your `trips/` folder (it builds your working copy, so commit first), and open each site to check it
answers. After a change in `live/`, also run `npm run deploy:live`. For a database change, first apply it to every trip with
`scripts/migrate.sh` (see [docs/OPERATIONS.md](docs/OPERATIONS.md#changing-the-database)).

| Path | What |
|---|---|
| `web/src/` | The app: `data/sync.ts` (sync engine), `data/store.ts` (state), `lib/trip.ts` (trip settings), `map/`, `ui/`, `i18n/` |
| `web/sw.template.js` | Service worker (what to keep offline comes from `/api/media`) |
| `functions/` | Sign-in and security headers (`_middleware.js`), `/api/*`, photos, map tiles, manifest, Claude connector (`mcp/`) |
| `lib/` | Shared by app and server: `shared.js` (languages, categories, fields, filters, settings and place checks), `presets.js` (trip templates), `store.js` (the only write path: change, history, broadcast), `instructions.js` (Claude's guide), `tiles.js` (offline tiles, map styles), `people.js` (links and sessions) |
| `live/` | The live-updates worker |
| `scripts/` | `new-trip.mjs`, `deploy.sh`, `migrate.sh`, `mcp.mjs` (call a connector), `copy-to-preview.mjs` (live → test copy), `import-media.mjs`, `optimize-media.mjs` (photos → phone-sized WebP) |
| `docs/brand/` | The logo, the name with it, the picture for links, and Tripo, the mascot. The app's own icons are in `static/`; its colours in `web/src/styles/tokens.css` |
| `translations/` | Ready-made interface translations (Russian, Ukrainian, Slovak) a trip can load with `set_ui_strings` |
| `test/` | `local.sh` and the Playwright tests (`requests.mjs`: the request budget per phone) |
