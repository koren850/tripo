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
| Add a place | **+** → fill in → Save (tap the map or paste a Google Maps link for the pin) | `create_place {id, place: {name, cat, lat, lng, …}}`; several at once, new or changed: `upsert_places {places: [{id, name, …}]}` (up to 25) |
| Change fields | open it → **Edit** | `update_place {id, fields: {about: "…", hours: "…"}}` (`null` removes a field) |
| Wishlist / done / booked | the buttons on the place | `update_place {id, fields: {must: true}}` / `{done: true}` / `{booked: true}` |
| Photo | Edit → **Upload photo** (resized on the phone to 1600 px WebP) | `set_place_photo {id, url: "https://commons.wikimedia.org/wiki/File:…"}` (a file of Wikimedia Commons, by its page or address; the server stores it with its author and licence; ≤ 1.8 MB. Other sites: [OPERATIONS.md](OPERATIONS.md#photos-and-map-tiles)) |
| Gallery (up to 6 more photos: inside, a dish, the view) | Edit → **More photos** → Add photos | `set_place_photo {id, url, add: true}` (one per photo); reorder or remove: `update_place {id, fields: {imgs: [...]}}` |
| Delete | Edit → Delete | `delete_place {id}` |
| Undo anything | **Activity** or the place's **History** → Restore | `get_history {id}` → `restore_version {entry}` |
| Find | search | `list_places`, `search_places {query}`, `get_place {id}` |

The place fields (category, sub-category, tags, confidence, booking, vegetarian, rating, crowd, the trip's own `extra`
fields…) and the research rules are in Claude's guide, `lib/instructions.js` (what `get_instructions` returns, filled in
with **this trip's** categories, sub-categories, tags and fields). The categories are the trip's (`tripCategories(config)`
in `lib/shared.js`): the built-in city ones (`CATEGORIES`) unless the trip has its own (`base: "none"`). `cat: "trip"` is an
old name for `"stay"`; don't use it. `list_places` returns the main fields (incl. `short`, `extra`, `from`, `to`); `get_place` all of them.
Designing categories, fields and filters for a kind of trip: [BUILD-A-MAP.md](BUILD-A-MAP.md).

## Photos: phone-sized
Photos Claude adds come as they are on the web (often large JPEGs). `node scripts/optimize-media.mjs <trip>` (add
`--preview` for the test copy, `--dry` to only see the saving) turns every photo larger than needed into a 1600 px WebP
(quality 82: no visible difference on a phone, usually a third of the size) and adds the small version the list uses
where one is missing. Ids stay the same, so nothing else changes. Run it after Claude has added photos.

## Stays and who sleeps where
A stay is a place with `cat: "stay"`, `stayType` (apartment, hotel, house, airbnb, hostel, camping, hut), `guests` (names of
the people sleeping there, exactly as in the app) and, when the trip has several stays, `from` / `to` (check-in and check-out
day, `YYYY-MM-DD`). In the app: **Admin → People → Stays at** for each person, or add a place with category "Stay" (the form
has the dates). By connector: `create_place {id: "our-flat", place: {name, cat: "stay", stayType: "apartment", guests:
["Anna","Ben"], from: "2027-04-10", to: "2027-04-13", lat, lng, address}}`. Each person's distances and home button use
their own stay: the dated one they're in today (it moves on check-in day), else an undated one, else the next coming up
(`homeOf` in `web/src/lib/places.ts`).

## People and access (owner only, in the app)
**Admin (cog button) → People**: add someone (name, "Can only view" (default) or "Can edit", language) → **Make their link** → Share.
Also: new link (the old one then says "expired, ask <owner>"; optionally signs their devices out), sign out one device or all,
change role (several people can be admins) or language, remove. Devices, History, Stats, Categories, Languages and Settings are the other Admin tabs. Details:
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
Also:
- `travel`: `"walk"` (the default), `"drive"` for road trips (distances and directions by car), or `"hike"` (only the
  distance, for nature trips).
- `units`: `"km"` or `"mi"`.
- `mapStyle`: `"streets"` or `"topo"` (see The map).
- `idleDays`: devices unused this many days are signed out (default 0: never).
- `base`, `categories`, `filters`, `quick`, `ideas` and `fields` (below).
- `preset`: the template it started from (information only).

The full list, with every check, is the comment above `checkTripConfig` in `lib/shared.js`. The server checks every
value, and the reply says how many offline tiles and MB the offline area means. Note: `local`, `categories`, `filters`,
`quick`, `ideas` and `fields` are replaced as a whole, so send all of each (`get_trip_config` first).

### Categories and quick filters, per trip
In the app: **Admin → Categories** (start from a template, then edit names, order, icons, colours, sub-categories,
place fields, quick filters and search ideas). It saves `base: "none"` plus the whole list, so the trip uses only its own
categories, in that order. Templates: `lib/presets.js` (city, nature, road, beach, ski; Claude: `apply_template {name}`,
which replaces categories, filters, quick, ideas and fields and sets the map style and distances; places stay).
With `base: "none"`, send the whole ordered list each time (every entry needs `name`); see
[BUILD-A-MAP.md](BUILD-A-MAP.md) for examples and design rules. Without it (`base` unset or `"city"`), a trip keeps the
built-in city categories (`CATEGORIES` in `lib/shared.js`) and changes some of them:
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
- `filters` (up to 12) add quick filters after the built-in ones (`quick` chooses which of vegetarian, indoor, free,
  not crowded show). A place matches if it has ANY of the filter's `tags`, OR any of its `subs`, OR passes its `field`
  rule (`{key, eq}` for a choice or yes/no, `{key, min, max}` for a number). A filter only shows when some place
  matches, so after adding a tag filter, tag the places. Claude's guide lists the trip's categories, subs, tags and fields.
- `ideas`: up to 16 `[emoji, word]` search suggestions (shown when they find something).
- Never rename a key that places use (change `name` instead). Removing a category moves its places under the first one.

### Place fields (distance, difficulty, EV charging…)
`fields` (up to 12): `{key, label, type: "number"|"text"|"choice"|"yesno", unit, options: [[key, label]], cats: [category
keys], tr: {<lang>: {label, options: {<key>: label}}}}`. Places keep values in `extra` (`update_place {id, fields:
{extra: {km: 9.5, level: "moderate"}}}`; send the whole object; the server refuses unknown keys and wrong types). They
show on cards and place pages, can be edited in the place form, and filters can use them. In the app: Admin → Categories →
Place fields.

### The trip's own names in other languages
Categories: `tr: {<code>: {name, subs: {<key>: name}}}`. Fields: `tr: {<code>: {label, options}}`. Filters: `tr: {<code>:
"label"}`. Template names and search-idea words are interface texts (`get_ui_strings {missing:true}` lists them).

## The map
- **Where it comes from:** [Esri World Street Map](https://www.arcgis.com/home/item.html?id=3b93337983e9436f8db950e38a8629af)
  (data from Esri, HERE, Garmin, OpenStreetMap), or with `mapStyle: "topo"` Esri World Topo Map (contours, trails, peaks:
  for hiking and ski trips; Admin → Settings → Map). A topo tile's name ends in `t` (`/tiles/14/8848/5552t.jpg`), so
  phones never mix the two. The database keeps one style: changing it deletes the stored tiles (they're drawn again as
  needed) and phones download the map again. Nothing to download or set up: the first time anyone looks at a tile
  inside the trip's `bounds`, the server asks Esri to draw it (1024 px, sharp on phones), stores it in the trip's
  database (table `tiles`) and serves it from there forever after (`functions/tiles/[z]/[x]/[y].js`). Outside `bounds`
  only far-out zooms (≤ 5) are drawn, so nobody can fill the database with the rest of the world.
- **The area** is `bounds` in the trip settings: `[[south, west], [north, east]]` in degrees. To find it, open
  [openstreetmap.org](https://www.openstreetmap.org), frame the city plus day trips, then **Export** shows the four edges
  (left = west, bottom = south, right = east, top = north). Or ask Claude for "a box around <city> and <day trips>".
- **Offline:** `offline` is a smaller box plus zoom levels (12 = whole city, 16 = street detail) that every phone keeps.
  Aim for ≤ 1000 tiles (~90 MB); the hard limit is 1500 (above it the closest zooms are dropped). Mountains: a big box at
  maxZoom 14 (25 × 25 km = ~380 tiles) rather than 16 (~5,000). Set `bounds` first (`offline` must lie inside it).
  Phones download it by themselves on Wi-Fi. A trip's database keeps at most 2,500 tiles (past that, tiles show but aren't kept).
- **Language of the street names:** Esri shows local names (Portuguese in Lisbon, Japanese in Tokyo); it can't change per person.
- **Terms:** Esri's basemaps are meant to be used with attribution (the map shows it) under Esri's terms of use. For a
  private trip with a few people the use is tiny, but check [Esri's terms](https://www.esri.com/en-us/legal/terms/full-master-agreement)
  if you plan anything bigger. Another provider is a change to the `fetch` line in `functions/tiles/[z]/[x]/[y].js`.
- **Preload tiles from files** (optional): `node scripts/import-media.mjs <site> <owner-token-file (.tokens-<trip>.json)> <connector-token-file> <dir>`
  with `<dir>/tiles/<z>/<x>/<y>.jpg`. It uploads only what the trip doesn't have.

## Trip brief (flights, stays, to-dos)
In the app: **Trip info**. By connector: `get_trip_brief`, then `update_trip_brief {append}` for one more line, or `{text}` with the full new text
(Markdown: `**bold**`, `## heading`, `- list`, `[link](https://…)`). Translations: `update_trip_brief {tr: {he: {text}}}`.
Replacing the English text without `tr` drops its old translations; `append` keeps them (the added line comes in English where `tr` doesn't bring it).

## Languages
- **Add a language:** `get_ui_strings {lang: "he", missing: true}` returns the English texts still missing (about 740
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
| A database table or column | `schema.sql` + `migrations/migrations-v<N>-<what>.sql` | `scripts/migrate.sh <file>` (test copies), then `--live`, then deploy every trip |
| A new template | `PRESETS` in `lib/presets.js` (+ its names are translated like interface texts) | `test/templates.mjs` checks every template passes the settings check |
| A new setting | `allowed` + its check in `checkTripConfig` (`lib/shared.js`, and the comment above it), `readCfg` in `web/src/lib/trip.ts`, the `update_trip_config` schema in `functions/mcp/[token].js`, docs | the app drops settings `readCfg` doesn't know |
| Claude's rules | `lib/instructions.js` | |

Every code change: `npm run typecheck`, `test/local.sh`, `scripts/deploy.sh <trip>` (a preview on the test copy) and the smoke
test, then `scripts/deploy.sh <trip> main` for every trip (pushing to git deploys nothing; after a change in `live/`, also
`npm run deploy:live`).

## The test copy (previews)
`node scripts/copy-to-preview.mjs <trip>` makes the test copy match the live trip (settings, languages, brief, places,
history, photos, tiles), keeping the test copy's own people and links.

## Backups and undo
- One change: **Activity** → Restore (or `restore_version`).
- Everything: `npx wrangler d1 export <database> --remote --output backups/<trip>-$(date +%F).sql`; D1 also keeps 30 days
  of point-in-time recovery (`npx wrangler d1 time-travel info <database>`).
