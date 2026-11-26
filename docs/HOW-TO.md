# How to add and change things

Precise recipes for a trip that already exists (to start one, see [NEW-TRIP.md](NEW-TRIP.md)). Three ways to make any
data change, all logged in the trip's history and undoable from **Activity**:

| Way | When | How |
|---|---|---|
| **The app** | everyday edits by the travellers | open the trip on a phone or computer |
| **Claude in claude.ai** | research, bulk work, translations | a chat with the trip's connector on; Claude calls the tools below |
| **The command line** | scripted or bulk edits from this repo | `node scripts/mcp.mjs <site> .mcp_token-<trip> <tool> '<json>'`, or `--batch jobs.json` (a list of `{tool, args}`) |

`<site>` is the trip's address (`https://<project>.pages.dev`, or `https://v2.<project>.pages.dev` for its test copy with
`.mcp_token-<trip>-preview`). The command line goes through the same connector as Claude, so changes show as "Claude".
Raw SQL (`npx wrangler d1 execute`) is only for maintenance: it skips the history.

## Places
| Task | In the app | Connector tool (args) |
|---|---|---|
| Add a place | **+** → fill in → Save (tap the map or paste a Google Maps link for the pin) | `create_place {id, place: {name, cat, lat, lng, …}}` |
| Change fields | open it → **Edit** | `update_place {id, fields: {about: "…", hours: "…"}}` (`null` removes a field) |
| Wishlist / done / booked | the buttons on the place | `update_place {id, fields: {must: true}}` / `{done: true}` / `{booked: true}` |
| Photo | Edit → **Upload photo** (resized on the phone to 1600 px WebP) | `set_place_photo {id, url: "https://…jpg"}` (the server downloads and stores it as it is; ≤ 1.8 MB) |
| Gallery (up to 6 more photos: inside, a dish, the view) | Edit → **More photos** → Add photos | `set_place_photo {id, url, add: true}` (one per photo); reorder or remove: `update_place {id, fields: {imgs: [...]}}` |
| Delete | Edit → Delete | `delete_place {id}` |
| Undo anything | **Activity** or the place's **History** → Restore | `get_history {id}` → `restore_version {entry}` |
| Find | search | `list_places`, `search_places {query}`, `get_place {id}` |

The place fields (category, sub-category, tags, confidence, booking, vegetarian, rating, crowd…) and the research rules
are in Claude's guide, `lib/instructions.js` (what `get_instructions` returns). The categories and sub-categories are the
keys in `CATEGORIES`, `lib/shared.js`.

## Photos: phone-sized
Photos Claude adds come as they are on the web (often large JPEGs). `node scripts/optimize-media.mjs <trip>` (add
`--preview` for the test copy, `--dry` to only see the saving) turns every photo larger than needed into a 1600 px WebP
(quality 82: no visible difference on a phone, usually a third of the size) and adds the small version the list uses
where one is missing. Ids stay the same, so nothing else changes. Run it after Claude has added photos.

## Stays and who sleeps where
A stay is a place with `cat: "stay"`, `stayType` (apartment, hotel, house, airbnb, hostel, camping) and `guests` (names of the people
sleeping there). In the app: **Trip info → People → Stays at** for each person, or add a place with category "Stay".
By connector: `create_place {id: "our-flat", place: {name, cat: "stay", stayType: "apartment", guests: ["Anna","Ben"], lat, lng, address}}`.
Each person's distances and home button use their own stay.

## People and access (owner only, in the app)
**Admin (gear button) → People**: add someone (name, "Can only view" (default) or "Can edit", language) → **Make their link** → Share.
Also: new link (the old one then says "expired, ask <owner>"; optionally signs their devices out), sign out one device or all,
change role or language, remove. Devices, history and trip settings are the other Admin tabs. Details:
[OPERATIONS.md](OPERATIONS.md#people-links-and-devices). The connector can't manage people, on purpose.
From a script, with the owner's signed-in cookie (`signIn` in `scripts/lib/connector.mjs`): `POST /api/people
{name, role: "editor"|"viewer", lang}` returns `{link}` (shown once); `POST /api/people/<id> {action: "link"|"signout"|
"revoke"|"role"|"lang", …}` (see `functions/api/people/[id].js`).

**Each person's language:** the owner sets it when adding them; anyone changes their own in **Trip info** (the
briefcase button) → **Language**. All their devices follow.

## Trip settings
`get_trip_config`, then `update_trip_config` with only what changes (others stay; `null` removes one):
```json
{ "title": "Lisbon trip", "city": "Lisbon", "start": "2027-04-10", "end": "2027-04-15", "tz": "Europe/Lisbon",
  "center": { "lat": 38.711, "lng": -9.139 }, "bounds": [[38.65, -9.25], [38.80, -9.05]],
  "offline": { "bounds": [[38.700, -9.160], [38.725, -9.125]], "minZoom": 12, "maxZoom": 16 },
  "local": { "pt": { "title": "Viagem a Lisboa", "city": "Lisboa" } } }
```
Also `travel` (`"walk"`, the default, or `"drive"` for road trips: distances and directions by car), `units`
(`"km"` or `"mi"`), `categories` and `filters` (below). The server checks every value (`checkTripConfig`, `lib/shared.js`) and the reply says how many offline tiles and MB the
offline area means. Note: `local`, `categories` and `filters` are replaced as a whole, so send all of each.

### Categories and quick filters, per trip
In the app: **Admin → Categories** (start from a template, then edit names, order, icons, colours, sub-categories,
quick filters and search ideas). It saves `base: "none"` plus the whole list, so the trip uses only its own categories.
Templates: `lib/presets.js` (city, nature, road, beach, ski; Claude: `apply_template`). Or, in the settings directly,
a trip can keep the built-in city categories (`CATEGORIES` in `lib/shared.js`) and change some of them:
```json
{ "categories": {
    "market": { "subs": [["xmas", "Christmas markets", "out"]] },
    "action": { "hidden": true },
    "surf": { "name": "Surfing", "icon": "beach", "color": "#1c7ed6", "indoor": false,
              "subs": [["lessons", "Lessons"], ["spots", "Spots", "out"]], "tr": { "pt": { "name": "Surf", "subs": { "spots": "Praias" } } } } },
  "filters": [{ "key": "xmas", "emoji": "🎄", "label": "Christmas", "tags": ["christmas"], "subs": ["xmas"], "tr": { "pt": "Natal" } }] }
```
- On a default category: `name`, `about` (a hint for Claude), `icon`, `color`, `indoor`, `subs` (added, or replacing one
  with the same key), `hideSubs`, `hidden`. A new key is a new category (it needs `name`). Icons: `ICON_NAMES` in `lib/shared.js`.
- A sub's third value says whether its places are indoors (`"in"`) or outdoors (`"out"`), for the ☔ Indoor filter.
- Names in other languages: `tr`, or translate the English name with `set_ui_strings` like any interface text.
- `filters` add quick filters after the built-in ones (vegetarian, indoor, free, not crowded); a place matches by tag or
  sub-category. A filter only shows when some place matches. Claude's guide lists the trip's categories, subs and tags.

## The map
- **Where it comes from:** [Esri World Street Map](https://www.arcgis.com/home/item.html?id=3b93337983e9436f8db950e38a8629af)
  (data from Esri, HERE, Garmin, OpenStreetMap). Nothing to download or set up: the first time anyone looks at a tile
  inside the trip's `bounds`, the server asks Esri to draw it (1024 px, sharp on phones), stores it in the trip's
  database (table `tiles`) and serves it from there forever after (`functions/tiles/[z]/[x]/[y].js`). Outside `bounds`
  only far-out zooms (≤ 5) are drawn, so nobody can fill the database with the rest of the world.
- **The area** is `bounds` in the trip settings: `[[south, west], [north, east]]` in degrees. To find it, open
  [openstreetmap.org](https://www.openstreetmap.org), frame the city plus day trips, then **Export** shows the four edges
  (left = west, bottom = south, right = east, top = north). Or ask Claude for "a box around <city> and <day trips>".
- **Offline:** `offline` is a smaller box plus zoom levels (12 = whole city, 16 = street detail) that every phone keeps.
  Aim for ≤ 1000 tiles (~90 MB); the hard limit is 1500. Phones download it by themselves on Wi-Fi.
- **Language of the street names:** Esri shows local names (Portuguese in Lisbon, Japanese in Tokyo); it can't change per person.
- **Terms:** Esri's basemaps are meant to be used with attribution (the map shows it) under Esri's terms of use. For a
  private trip with a few people the use is tiny, but check [Esri's terms](https://www.esri.com/en-us/legal/terms/full-master-agreement)
  if you plan anything bigger. Another provider is a change to the `fetch` line in `functions/tiles/[z]/[x]/[y].js`.
- **Preload tiles from files** (optional): `node scripts/import-media.mjs <site> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <dir>`
  with `<dir>/tiles/<z>/<x>/<y>.jpg`. It uploads only what the trip doesn't have.

## Trip brief (flights, stays, to-dos)
In the app: **Trip info**. By connector: `get_trip_brief`, then `update_trip_brief {text}` with the full new text
(Markdown: `**bold**`, `## heading`, `- list`, `[link](https://…)`). Translations: `update_trip_brief {tr: {he: {text}}}`.
Changing the English text without `tr` drops its old translations.

## Languages
- **Add a language:** `get_ui_strings {lang: "he", missing: true}` returns the English texts still missing (about 400
  the first time); translate them (Claude does it) → `set_ui_strings {lang: "he", name: "עברית", strings: {…}}`
  (the name in that language). It appears in every phone's language picker at once; no deploy. Ready-made packs:
  `translations/<code>.json` (send it as is: `set_ui_strings {lang, name, strings}`).
- **The trip's name in it:** `update_trip_config {local: {…, he: {title, city}}}`.
- **Places:** `list_places {untranslated: "he"}` lists what's missing; then `update_place {id, fields: {tr: {he: {name, about, tips, …}}}}`
  (the translatable fields are `TR_FIELDS` in `lib/shared.js`).
- **Brief:** `update_trip_brief {tr: {he: {text}}}`.
- **Plurals:** a text like `{n} device|{n} devices` takes the language's forms in the order one|few|many|other
  (only those the language has, e.g. Hebrew `מכשיר אחד|{n} מכשירים`).
- **Remove a language** (rare; there is no tool for it): `npx wrangler d1 execute <database> --remote --command
  "UPDATE docs SET deleted = 1 WHERE col = 'i18n' AND id = '<code>'"`. People using it fall back to English.
- English is always there and is each new person's default.

## Changing the code (shared by every trip)
| Change | Where | Then |
|---|---|---|
| A new interface text | write it in English as `t("…")` (or `tk("…")` when shown later through a variable) | the build lists it; ask Claude per trip to translate what's missing |
| Built-in (city) categories / templates | `CATEGORIES` in `lib/shared.js` (with colours); templates in `lib/presets.js`; icon drawings `ICONS` (`web/src/lib/places.ts`, names in `ICON_NAMES`) | for one trip, use Admin → Categories instead; don't rename a key in use |
| Logo / app icon (browser tab, home screen) | `design/logo.mjs` (SVG), then `node design/logo.mjs` writes every size to `static/` | the same for every trip; phones that already added the app keep the old icon until it's added again |
| Built-in quick filters | `BUILT_IN` in `web/src/lib/places.ts` | a trip's own: its `filters` setting |
| A database table or column | `schema.sql` + `migrations/migrations-v<N>-<what>.sql` | `scripts/migrate.sh <file>` (test copies), then `--live` |
| Claude's rules | `lib/instructions.js` | |

Every code change: `npm run typecheck`, `test/local.sh`, `scripts/deploy.sh <trip>` (a preview on the test copy) and the smoke
test, then push `main` (the hook deploys every trip in `trips/`).

## The test copy (previews)
`node scripts/copy-to-preview.mjs <trip>` makes the test copy match the live trip (settings, languages, brief, places,
history, photos, tiles), keeping the test copy's own people and links.

## Backups and undo
- One change: **Activity** → Restore (or `restore_version`).
- Everything: `npx wrangler d1 export <database> --remote --output backups/<trip>-$(date +%F).sql`; D1 also keeps 30 days
  of point-in-time recovery (`npx wrangler d1 time-travel info <database>`).
