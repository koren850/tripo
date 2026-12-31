# Recipes for Claude and the terminal

For a trip that exists already ([starting one](NEW-TRIP.md)). How to do things by hand, with pictures: [GUIDE.md](GUIDE.md).
Three ways to change anything, all in the history and all
undoable:

| Way | For | How |
|---|---|---|
| **The app** | everyday changes | [GUIDE.md](GUIDE.md) |
| **Claude**, or another assistant | research, many places, translations | a chat with the trip's connector ([how](OPERATIONS.md#an-assistant-claude)) |
| **A terminal** | bulk changes | `node scripts/mcp.mjs <site> <token file> <tool> '<json>'`: the same tools |

An assistant may change settings and languages, or delete places, only if an owner allowed that under **People** → **What
assistants may also do**.

**A whole new trip** is made by an assistant of the site: `create_trip`, `find_on_map`, `upsert_places`
([how](CONNECTOR.md#the-connector-of-the-site)). There every other tool also gets `trip`, the trip's address.

## Places
| Task | In the app | Connector tool |
|---|---|---|
| Add one | **+**: search, **I’m here**, **Pick on the map**, or paste a map link; name, category, Save | `create_place {id, place: {name, cat, lat, lng, …}}` |
| Add many | Owner: **Settings** → **Import places**; editor: **Trip info** → **Import places from a file** (GeoJSON, KML, KMZ, GPX waypoints, CSV) | `upsert_places {places: [{id, name, …}]}`, new or changed, up to 25 in one call |
| Change | open it → **Edit** | `update_place {id, fields: {about: "…"}}` (`null` removes a field) |
| Recommended, been there, booked | the buttons on the place | `update_place {id, fields: {done: true}}` |
| Plan a day | Edit → **Day**, **Time** and **Booking reference** (under *More details* for a new place). The card shows the day | `update_place {id, fields: {day: "2027-04-13", time: "20:30", bookRef: "…"}}` |
| Photo | **Add a photo** on its page, or Edit → **Upload photo**, or **Replace** when it has one (made smaller on the phone) | `set_place_photo {id, url}` ([which addresses](#photos-by-address)) |
| Up to 6 more photos | **+** on its photos, or Edit → **More photos** | `set_place_photo {id, url, add: true}` |
| Delete | open it → **Delete** (owners; people who can edit, for places they added); **Undo** shows for a moment | `delete_place {id}` |
| Undo anything | the place's **History** → "Put it back to how it was on" a day; a deleted one: **Settings** → **History** (owners) → **Bring it back** | `get_history {id}`, then `restore_version {entry}` |
| Find | search | `search_places {query}`, `list_places` |

### Photos by address
`url` is a file of Wikimedia Commons, by its page (`https://commons.wikimedia.org/wiki/File:…`) or its own address, at
most 1.8 MB. Its author and licence are kept. Photos from [other sites](OPERATIONS.md#photos-from-other-sites) need a
setting.

All fields and the research rules are in what `get_instructions` returns, filled in for the trip.

## Stays, and who sleeps where
In the app: **+**, category *Stay*: address, kind of stay, who sleeps there, and dates when you move during the trip. By
connector:
`create_place {id: "our-flat", place: {name, cat: "stay", stayType: "apartment", guests: ["Anna", "Ben"], from: "2027-04-10", to: "2027-04-13", lat, lng, address}}`,
with names exactly as in the app. Kinds: apartment, hotel, house, airbnb, hostel, camping, hut. Distances and the home
button follow each person's own stay; with dates, it moves on the check-in day. **Everyone on the trip can read a stay's
notes:** leave out door codes.

## People
Inviting, roles, devices: [GUIDE.md](GUIDE.md#for-owners). An assistant can't do any of it, on purpose.

## Trip settings
In the app: **⋯** → **Settings**. By connector: `get_trip_config`, then
`update_trip_config` with only what changes (`null` removes one):
```json
{ "title": "Lisbon trip", "city": "Lisbon", "start": "2027-04-10", "end": "2027-04-15", "tz": "Europe/Lisbon",
  "center": { "lat": 38.711, "lng": -9.139 }, "bounds": [[38.65, -9.25], [38.80, -9.05]],
  "offline": { "bounds": [[38.69, -9.20], [38.74, -9.11]] },
  "local": { "pt": { "title": "Viagem a Lisboa", "city": "Lisboa" } } }
```

| Setting | What |
|---|---|
| `title`, `city`, `start`, `end`, `tz` | names, dates, time zone. `local`: names in other languages |
| `center`, `bounds` | where the map starts, and how far it goes: `[[south, west], [north, east]]` |
| `offline` | `{bounds}`: the part "Save map offline" saves, inside `bounds` |
| `travel`, `units` | `"walk"` (times), `"drive"` (times) or `"hike"` (only the distance); `"km"` or `"mi"` |
| `mapStyle` | `"streets"` or `"topo"` (paths and peaks stand out) |
| `color` | the trip's colour on the page with all trips |
| `idleDays` | in the app under **Settings** → **Devices**: sign out devices unused for this many days (0: never) |
| `base`, `categories`, `filters`, `quick`, `ideas`, `fields`, `preset` | the trip's shape (below) |
| `assistant` | `{delete, settings}`: what assistants may also do. In the app under **People**, not Settings; only an owner can change it |

Every value is checked; an error says what is allowed. All values and limits: [CONTRACTS.md](CONTRACTS.md#settings).
`local`, `categories`, `filters`, `quick`, `ideas` and `fields` are replaced as a whole, so send all of each.

### Categories and quick filters, per trip
In the app: **Settings** → **Categories and filters** (start from a template, then edit names, order, icons, colours,
sub-categories, place fields, quick filters and search ideas). It saves `base: "none"` plus the whole list, so the trip
uses only its own categories, in that order. Templates: `lib/presets.ts` (city, nature, road, beach, ski; Claude:
`apply_template {name}`, which replaces categories, filters, quick, ideas and fields and sets the map style and
distances; places stay). With `base: "none"`, send the whole ordered list each time (every entry needs `name`); see
[BUILD-A-MAP.md](BUILD-A-MAP.md) for examples and design rules. Without it (`base` unset or `"city"`), a trip keeps the
built-in city categories (`CATEGORIES` in `lib/categories.ts`) and changes some of them:
```json
{ "categories": {
    "market": { "subs": [["xmas", "Christmas markets", "out"]] },
    "action": { "hidden": true },
    "surf": { "name": "Surfing", "icon": "beach", "color": "#1c7ed6", "indoor": false,
              "subs": [["lessons", "Lessons"], ["spots", "Spots", "out"]], "tr": { "pt": { "name": "Surf", "subs": { "spots": "Praias" } } } } },
  "filters": [{ "key": "xmas", "emoji": "🎄", "label": "Christmas", "tags": ["christmas"], "subs": ["xmas"], "tr": { "pt": "Natal" } }] }
```
- On a default category: `name`, `about` (a hint for Claude), `icon`, `color`, `indoor`, `subs` (added, or replacing one
  with the same key), `hideSubs`, `hidden`. A new key is a new category (it needs `name`). Icons: `ICON_NAMES` in
  `lib/categories.ts`.
- A sub's third value says whether its places are indoors (`"in"`) or outdoors (`"out"`), for the filter “Indoor”.
- Names in other languages: `tr`, or translate the English name with `set_ui_strings` like any interface text.
- `filters` (up to 12) add quick filters after the built-in ones (`quick` chooses which of vegetarian, indoor, free, not
  crowded show). A place matches if it has ANY of the filter's `tags`, OR any of its `subs`, OR passes its `field` rule
  (`{key, eq}` for a choice or yes/no, `{key, min, max}` for a number). A filter only shows when some place matches, so
  after adding a tag filter, tag the places. Claude's guide lists the trip's categories, subs, tags and fields.
- `ideas`: up to 16 `[emoji, word]` search suggestions (shown when they find something).
- Never rename a key that places use (change `name` instead). Removing a category moves its places under the first one.

### Place fields (distance, difficulty, EV charging…)
`fields` (up to 12):
`{key, label, type: "number"|"text"|"choice"|"yesno", unit, options: [[key, label]], cats: [category keys], tr: {<lang>: {label, options: {<key>: label}}}}`.
Places keep values in `extra` (`update_place {id, fields: {extra: {km: 9.5, level: "moderate"}}}`; only the keys you
send change, and `null` removes one; the server refuses unknown keys and wrong types). They show on cards and place
pages, can be edited in the place form, and filters can use them. In the app: **Settings** → **Categories and filters** → **Place
fields**.

### The trip's own names in other languages
Categories: `tr: {<code>: {name, subs: {<key>: name}}}`. Fields: `tr: {<code>: {label, options}}`. Filters:
`tr: {<code>: "label"}`. Template names and search-idea words are interface texts (`get_ui_strings {missing:true}` lists
them).

## The map
- **The area** is `bounds`. To find numbers for it, open [openstreetmap.org](https://www.openstreetmap.org), frame the
  region, and press **Export**: left is west, bottom south, right east, top north. "Where am I" works inside it.
- **Offline:** each person presses **Save map offline** on their phone. At most 3,000 tiles and 50 MB, which is
  OpenFreeMap's rule. An area over 50 MB is saved with less detail at its edges. One over 3,000 tiles (about 70 by 70
  km) is not saved at all: make `offline` smaller. After a change of the area, the button offers to save again.
- **Names on the map** are in the reader's language where OpenStreetMap has them, otherwise in Latin letters or as they
  are written there.
- **Outdoors** shows paths and peaks more clearly. There are no contour lines and no marked routes.

## Trip info (flights, bookings, to-dos)
In the app: **⋯** → **Trip info** → **Edit**. A line that begins with `[ ]` is a to-do, and shows a box to tick; `[x]` is done. By connector: `get_trip_brief`, then
`update_trip_brief {append}` for one more line, or `{text}` with the whole new text (`**bold**`, `## heading`, `- list`,
`[link](https://…)`). Translations: `{tr: {pt: {text}}}`. Replacing the English text without `tr` drops its old
translations; `append` keeps them (the added line comes in English where `tr` doesn't bring it).

## Languages
Everyone can read the app in any of the languages that come with it, in every trip (**People** → **Language**). Add a language
to the trip to have its names and notes in it too, to change the app's words, or for a language that doesn't come with it.

**In the app:** **Settings** → **Languages**. Fourteen come with the app and are in the list
(Arabic, Bengali, Chinese, French, German, Hebrew, Hindi, Indonesian, Portuguese, Russian, Slovak, Spanish, Ukrainian and
Urdu): press **Add**, and that is enough. For any other, press **Other language…**, type its **Code** (like `de`) and the **Name of the language**, press **Add language**, and
translate the texts there, or let Claude do it. Each person then chooses theirs under **People**.

**By connector:**
- **Add a language:** `get_ui_strings {lang: "he", missing: true}` returns the English texts still missing (over a
  thousand the first time, so in several calls); translate them (Claude does it) →
  `set_ui_strings {lang: "he", name: "עברית", strings: {…}}` (the name in that language). It appears in every phone's
  language picker at once; no deploy. The languages that come with the app fill whatever the trip hasn't translated: there it is
  enough to add the language ([translations/](../translations/README.md)).
- **The trip's name in it:** `update_trip_config {local: {…, he: {title, city}}}`.
- **Places:** `list_places {untranslated: "he"}` lists what's missing; then
  `update_place {id, fields: {tr: {he: {name, about, tips, …}}}}` (the translatable fields are `TR_FIELDS` in
  `lib/languages.ts`).
- **Brief:** `update_trip_brief {tr: {he: {text}}}`.
- **Plurals:** a text like `{n} device|{n} devices` takes the language's forms in the order zero|one|two|few|many|other
  (only those the language has, e.g. Hebrew `מכשיר אחד|{n} מכשירים`).
- English is always there. A language can't be removed yet; nobody has to use it.

## Changing the code
| Change | Where | And |
|---|---|---|
| A text in the app | `t("…")`, or `tk("…")` when shown later through a variable | `npm run build && node scripts/translations.mjs` says what `translations/` misses |
| The built-in (city) categories, or a template | `CATEGORIES` in `lib/categories.ts`; `PRESETS` in `lib/presets.ts`; drawings in `web/src/lib/places.ts`, their names in `ICON_NAMES` | don't rename a key places use |
| A new setting | `checkTripConfig` in `lib/trip-config.ts` and the comment above it, `readCfg` in `web/src/lib/trip.ts`, `update_trip_config` in `worker/mcp/`, the table above and the one in [CONTRACTS.md](CONTRACTS.md#settings) | the app ignores settings `readCfg` doesn't know |
| A new field of a place | `PLACE_FIELDS` in `lib/place-fields.ts`, the form (`web/src/ui/add/`), the assistant's instructions (`worker/mcp/instructions.ts`) | [CONTRACTS.md](CONTRACTS.md#fields-of-a-place) |
| A new type for a trip's own fields | `FIELD_TYPES` in `lib/trip-config.ts`: the comment there lists every place | nothing fails when one is forgotten: try it in the form, the card, a filter and the connector |
| How long an invitation works | `LIMITS.inviteDays` in `lib/limits.ts`, and the choices in `web/src/ui/people/ui.tsx` | the guides say "7 days" in several places; an owner's own is `OWNER_MS` |
| A route | a file in `worker/routes/` | [API.md](API.md#adding-a-route), and a test in `test/api/` |
| Who may change what | `writeRefusal` in `lib/permissions.ts` | `test/api/roles.mjs`, and the tables in [CONTRACTS.md](CONTRACTS.md#roles) and [SECURITY.md](SECURITY.md#who-can-get-in) |
| What the host can do | `worker/host/` | [API.md](API.md#routes-of-the-site) |
| The words of the page for strangers | `lib/home.ts` | the same marks in `web/src/ui/home/Intro.tsx` and `worker/home-page.ts` (`test/unit/home-page.test.mjs` compares them) |
| The name of a button | where it stands | the guides: `test/unit/docs.test.mjs` finds names that are gone. Is it in a picture? Take that one again |
| A tool of the connector | a file in `worker/mcp/tools/` | [CONNECTOR.md](CONNECTOR.md#adding-a-tool) |
| A limit | `LIMITS` in `lib/limits.ts`, or where [the list](CONTRACTS.md#limits) says | the list |
| A table or column | a new entry in `worker/trip/migrations.ts` or the Registry's | never change an old one |
| Another map or search service | `lib/geo.ts`, `web/src/map/provider.ts` and the styles beside it, `static/_headers` | [PRIVACY.md](../PRIVACY.md), and the credit on the map |
| The name | `lib/brand.ts`, `package.json`, `wrangler.jsonc` | its picture `static/word.svg` |
| The 3D Tripo of the home page | `node scripts/toy/make.mjs <model.glb>` (what it needs is said at its top) | `test/unit/toy.test.mjs` |
| A page address the app needs itself | `RESERVED_SLUGS` in `lib/ids.ts` | |

Then the checks in [CONTRIBUTING.md](../CONTRIBUTING.md#before-you-send-it), and `npm run deploy`.
