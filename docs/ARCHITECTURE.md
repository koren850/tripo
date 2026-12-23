# Architecture

```
 phone (React app)                         Cloudflare
 ┌───────────────────────────┐   HTTPS    ┌──────────────────────────────────────────────┐
 │ Zustand store  ◄── sync.ts │ ─────────► │ Pages Functions                              │
 │   ▲   IndexedDB copy       │  /api/*    │   _middleware: login cookie, origin check,   │
 │   │   offline outbox       │            │                security headers             │
 │   │                        │  WebSocket │   api/doc, api/restore, api/upload ──► lib/store.js ──► D1
 │   └── live messages ◄──────│ ◄───────── │   api/live ──► Durable Object "Room" ◄── broadcast
 │ service worker: shell +    │            │   mcp/<token> (Claude connector) ──► lib/store.js
 │ tiles + photos cache       │            └──────────────────────────────────────────────┘
 └───────────────────────────┘
```

## Data
D1 tables (`schema.sql`):
- **docs**: one row per document (`places/<id>`, `trip/brief`): JSON `data`, `version` (per doc), `seq` (global sequence number of its last change), `deleted`.
- **activity**: the history. One row per change: `id` (the global sequence), `at`, `who` (a person's name, Claude or Import), `action`
  (create, update, delete, restore, upload, import), `changes` (field → [before, after]) and `data`, a full snapshot of the doc
  after the change (for a delete: before it). Never edited or deleted, so it is a complete audit trail.
- **blobs**: every photo of the trip (full size and a small `-s` version).
- **tiles**: the trip's map tiles (1024 px JPEGs, up to 2,500). A missing one is drawn once by Esri World Street Map (or
  World Topo Map: `mapStyle`, names ending in `t`) and saved (`functions/tiles`). Changing the style empties the table.
- Docs `trip/config` (trip settings, incl. the trip's categories, fields and filters: see `checkTripConfig`), `i18n/<code>`
  (a language: name + interface translations) and `meet/<personId>` ("Meet here" pins) live in `docs` like places.
- **retired_links**: hashes of replaced links, so an old link says "expired, ask <owner>" instead of "private".
- **people** / **sessions**: who has access (hashed link tokens, roles) and each signed-in device (hashed cookie token, device,
  rough location, last seen). See [SECURITY.md](SECURITY.md).

## Writes (lib/store.js)
Every write from the app, the API or Claude goes through `writeDoc`: one read (for the history diff), then one atomic D1 batch:
1. apply it (field edits set/remove only the changed fields with SQLite `json_set`/`json_remove`, so two people changing
   *different* fields at the same moment both win; the 200 KB limit is checked on the merged result),
2. insert the history row with a snapshot,
3. stamp the doc with that row's id as its `seq`.

The response goes back right away; the broadcast to every open app (through the Durable Object) finishes after it
(`waitUntil`). A change typically reaches the other phone in about 0.3 s. `restore` re-applies a snapshot as a new change,
so restoring is itself recorded and can be undone.

## Sync (web/src/data/sync.ts)
- **Start:** show the IndexedDB copy immediately and open the live socket. Once the socket is in the room, the server sends a
  `hello` with the trip's latest `seq` and who the device is (role, language); the phone pulls `GET /api/docs?since=<seq>` (only
  what changed) just when it is behind. A phone with no copy yet pulls first. So an app start with nothing new costs one request.
- **Live:** a WebSocket to `/api/live`. Each message carries the doc and its `seq`. `seq` only advances on a message that directly
  follows the last one or after a completed pull; any gap triggers a catch-up pull, so nothing can be skipped. Pings are answered by
  the runtime (the object stays hibernated, and they cost no requests); no pong within 10 s means a dead socket, which is replaced.
  Reconnects back off up to 30 s. Back in the foreground the app pings: a live socket missed nothing (no request), a dead one is
  replaced and its `hello` decides whether to catch up. While the socket is down it polls once a minute. A pull gives up after
  20 s (60 s for a full one) so a request stuck on bad mobile internet never blocks later ones.
- **Edits** are applied on screen at once, queued in an IndexedDB outbox, and sent as field-level PATCHes. Offline edits wait in
  the outbox (a badge says "Offline: will sync"); failed sends retry with backoff. An edit to a place someone else deleted meanwhile
  is dropped with a message instead of bringing the place back empty.
- **Rendering:** unchanged places keep the same object between updates, the visible list is computed once and shared, so a live
  change re-renders only the card that changed.

## Offline and caching (web/sw.template.js)
- **App shell** (HTML, hashed JS/CSS, fonts, icons): saved at install, served cache-first, so start-up needs no network. Each build
  changes the service worker's version string, so phones pick up a new version in the background and switch on the next open.
- **Tiles and photos**: the app lists the trip's offline map area (`trip/config.offline`) and every place photo from its own
  copy (`mediaUrls` in `lib/tiles.js`; `/api/media` gives the same list to scripts) and hands it to the worker, which downloads
  what it doesn't have in the background, in packs (`POST /api/pack`: up to 40 files or ~1 MB per request, two at a time), so a
  new phone saves a whole trip in about a hundred requests. A file the trip hasn't stored yet (a tile never drawn) is fetched on
  its own; one the server doesn't have is retried a day later. A removed file is deleted. Ids never change, so nothing gets stuck.
- **Free files:** the hashed code, icons, `sw.js` and `precache.json` hold no trip data and are served without a Function
  (`static/_routes.json`, headers in `static/_headers`), so checking for a new version costs nothing. `test/requests.mjs` checks
  the request budget of a new phone, of coming back to the app and of reopening it.
- **Uploaded photos** get a new random id on every upload, so caching them forever is safe.
- **Text** (descriptions, tips, wishlist…) is data, never cached by the service worker: it comes through the sync above.

## Performance on phones
- All pins are drawn on one canvas (sprites rasterised once); only the selected pin is a DOM marker. Pinch-zoom moves one element.
  Where pins would lie on each other, on a stay or on the open place, the less important ones are dots (`web/src/map/declutter.ts`:
  wishlist, booked, planned, wanted, rating; done ones last). It works in pixels per zoom, so only zooming changes it, and a tap is
  matched with what is drawn.
- The focus follows the screens (`web/src/lib/focus.ts`): to the heading of one that opens, back to what opened it. Escape goes back,
  unless the screen holds something unsaved (a form says so with `useUnsaved`, `web/src/lib/unsaved.ts`).
- Pinch-zoom stops where the fingers leave it (`zoomSnap: 0`), so the spot under them doesn't slide; map fits use half
  zoom levels. Only one ring of tiles is kept around the screen (each 1024 px tile is ~4 MB decoded) and tiles decode off
  the main thread. A screen-size change keeps the map where it is. `test/pinch.mjs` measures frame times, long tasks and
  jumps during pinch and drag on a 4x slower CPU.
- The list uses small thumbnails (`/_blob/<id>-s`, 256 px WebP), a small fraction of the full photos' size.
- Photos are WebP, at most 1600 px: the app resizes uploads on the phone; `scripts/optimize-media.mjs` converts what
  Claude added from the web.
- A place's gallery (`imgs`): phones keep the small versions offline, and each full photo once someone has looked at it
  (all of them up front would be ~100 MB more per phone).
- Cards use `content-visibility: auto`, so off-screen cards cost nothing to lay out.
- The form and activity screens are separate chunks, loaded on first use. Fonts are self-hosted (latin subset only).
- Measured with a 4× slower CPU and slow 4G (`test/perf.mjs`): warm start about 0.35 s with nothing downloaded, and no
  long tasks while zooming.

## Stays
A stay is a place with `cat: "stay"` (older data: `"trip"`), `guests` (names of the people sleeping there), `stayType`
(apartment, hotel, house, airbnb, hostel, camping, hut) and optionally `from` / `to` (check-in and check-out day). Each
viewer's own stay (`homeOf` in `web/src/lib/places.ts`: among the stays listing them (else all), the dated one they're in
today in the trip's time zone, else an undated one, else the next coming up, else the last; re-checked when the app comes
back and hourly) is the big house on the map, the target of the home button, and the point all distances are measured from.
Other stays show as smaller houses named after their guests ("Anna and Ben’s Airbnb"). Stays are not in the list or filters.
The owner sets who stays where in People (it edits `guests`, so it's synced and in the history).

## Trip shape: categories, fields, filters (data, not code)
`tripCategories(config)` (`lib/shared.js`) gives a trip's categories: the built-in city ones (`CATEGORIES`) with the trip's
changes, or with `base: "none"` only the trip's own list (what templates, `lib/presets.js`, and Admin → Categories write).
`tripFields` and `tripFilters` give its place fields and own filters. The server checks them (`checkTripConfig`) and the
places against them (`checkPlace`, with the trip's categories and fields, in `writeDoc`). The app rebuilds its tables
from them on every settings change (`setCategories` in `web/src/lib/places.ts`: CATS, SUBS, QUICK, FIELDS, TRIP_IDEAS),
and `lib/instructions.js` writes them into Claude's guide. Designing them: [BUILD-A-MAP.md](BUILD-A-MAP.md).

## HTTP API (functions/)
Every path except `/join/<token>` needs a signed-in device (`_middleware.js`: session cookie, same-origin check for
writes, role checks); each file starts with a comment describing it.

| Path | What |
|---|---|
| `GET /join/<token>` | sign a device in with a person's link (device limit, expired links) |
| `GET /api/docs?since=<seq>&lang=` | everything changed after `seq` (the sync) |
| `GET /api/live` | WebSocket to the trip's live room (Durable Object `live/`) |
| `PUT/PATCH/DELETE /api/doc/<col>/<id>` | write a place or `trip/brief`; `trip/config` and DELETE are owner-only |
| `POST /api/restore {entry}` | put a doc back to a version from the history |
| `GET /api/activity?kind=&q=&who=&doc=&before=` | the history |
| `POST /api/upload` | a photo (full + small) → `{id}`, served at `/_blob/<id>[-s]` |
| `GET /api/media`, `POST /api/pack {urls}` | the offline list; many photos and tiles in one response |
| `GET /tiles/<z>/<x>/<y>[t].jpg` | a map tile (drawn once, then stored) |
| `POST/DELETE /api/me` | change your language; sign this device out |
| `POST/DELETE /api/meet` | share or remove a "Meet here" pin |
| `GET/POST /api/people`, `POST /api/people/<id> {action}` | people, links, roles, devices (owner) |
| `/api/admin/stats`, `/api/admin/strings`, `/api/admin/lockdown`, `/api/admin/import` | owner screens: stats, languages, lock everything, media import |
| `POST /mcp/<Claude token>` | the Claude connector (MCP, JSON-RPC): the tools in `functions/mcp/[token].js` |

## Languages
English is built in; every other language belongs to the trip and lives in its database.
- **Which languages:** English plus one doc `i18n/<code>` per language (`{ name: "Русский", strings: {…} }`). Codes are
  like `de` or `pt-BR`. Adding a language = Claude translates the interface with `set_ui_strings` (it gets the list of
  texts from `get_ui_strings {missing:true}`), then the places and the brief. The picker in Trip info lists them; an
  English-only trip shows no picker.
- **Interface:** English text is the key: `t("Mark done")`, `tn(n, "{n} device", "{n} devices")`. Text shown later through a
  variable (category names, roles…) is marked `tk("…")`. The build collects every such text into `dist/i18n-keys.json`
  (vite.config.ts), so nothing has to be listed by hand. Plural translations list the language's forms one|few|many|other
  separated by `|`. A phone downloads only its own language's dictionary (and keeps a copy for an instant start).
  Dates and numbers use `Intl`. Right-to-left languages turn the layout around; headings switch to the body font for
  scripts the display font lacks. Inter's Latin, Cyrillic and Greek subsets are bundled (each downloaded only when used);
  other scripts use the phone's fonts.
- **Each person's language** is stored in `people.lang`: the owner picks it when adding someone, and anyone can change
  their own in Trip info. All their devices follow. A language the trip no longer has falls back to English.
- **Content:** place and brief text is written in English with translations in `tr: { <code>: {about, …} }` (the fields are
  `TR_FIELDS` in lib/shared.js). The app shows the translation and falls back to the original. Search looks through every language.
- **Keeping translations honest:** the server merges `tr` per language and field. When the original text of a field changes and
  the same write brings no new translation of it, that field's old translations are dropped, so nobody reads an outdated version.
  Editing a place while using another language saves a translation and leaves the original alone.
- **New or changed text** is translated by Claude through the connector (`list_places {untranslated:"<code>"}` finds gaps); ask Claude
  "translate the new places". The private "sign in" page uses the visitor's browser language.
