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
- **tiles**: the trip's map tiles (1024 px JPEGs). A missing one is drawn once by Esri World Street Map and saved (`functions/tiles`).
- Docs `trip/config` (trip settings) and `i18n/<code>` (a language: name + interface translations) live in `docs` like places.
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
- **Start:** show the IndexedDB copy immediately, then `GET /api/docs?since=<seq>` returns only what changed since.
- **Live:** a WebSocket to `/api/live`. Each message carries the doc and its `seq`. `seq` only advances on a message that directly
  follows the last one or after a completed pull; any gap triggers a catch-up pull, so nothing can be skipped. Pings are answered by
  the runtime (the object stays hibernated); no pong within 10 s means a dead socket, which is replaced. Reconnects back off up to 30 s,
  the app always catches up when it returns to the foreground, and polls every 20 s while the socket is down.
- **Edits** are applied on screen at once, queued in an IndexedDB outbox, and sent as field-level PATCHes. Offline edits wait in
  the outbox (a badge says "Offline: will sync"); failed sends retry with backoff. An edit to a place someone else deleted meanwhile
  is dropped with a message instead of bringing the place back empty.
- **Rendering:** unchanged places keep the same object between updates, the visible list is computed once and shared, so a live
  change re-renders only the card that changed.

## Offline and caching (web/sw.template.js)
- **App shell** (HTML, hashed JS/CSS, fonts, icons): saved at install, served cache-first, so start-up needs no network. Each build
  changes the service worker's version string, so phones pick up a new version in the background and switch on the next open.
- **Tiles and photos**: `/api/media` lists the trip's offline map area (from `trip/config.offline`) and every place photo.
  The worker downloads what it doesn't have in the background; a removed file is deleted. Ids never change, so nothing gets stuck.
- **Uploaded photos** get a new random id on every upload, so caching them forever is safe.
- **Text** (descriptions, tips, wishlist…) is data, never cached by the service worker: it comes through the sync above.

## Performance on phones
- All pins are drawn on one canvas (sprites rasterised once); only the selected pin is a DOM marker. Pinch-zoom moves one element.
- The list uses small thumbnails (`/_blob/<id>-s`, about 192 px), a small fraction of the full photos' size.
- Cards use `content-visibility: auto`, so off-screen cards cost nothing to lay out.
- The form and activity screens are separate chunks, loaded on first use. Fonts are self-hosted (latin subset only).
- Measured with a 4× slower CPU and slow 4G (`test/perf.mjs`): warm start about 0.35 s with nothing downloaded, and no
  long tasks while zooming.

## Stays
A stay is a place with `cat: "stay"` (older data: `"trip"`), `guests` (names of the people sleeping there) and `stayType`
(airbnb, apartment, hotel, house). Each viewer's own stay (`homeOf` in `web/src/lib/places.ts`: the stay listing them, else the
Airbnb) is the big house on the map, the target of the home button, and the point all walking distances are measured from.
Other stays show as smaller houses named after their guests ("Anna and Ben’s Airbnb"). Stays are not in the list or filters.
The owner sets who stays where in People (it edits `guests`, so it's synced and in the history).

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
