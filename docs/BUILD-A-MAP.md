# Building a great map for any trip

A playbook for whoever builds a trip's map, a person or an AI assistant (Claude or any other LLM). Everything about a
trip (categories, fields, filters, places, photos, map, languages) is **data of the trip**. You shape it in the app,
through the trip's connector, or with `scripts/mcp.mjs`. **A new kind of trip needs no code change.**

No trip yet? [NEW-TRIP.md](NEW-TRIP.md). For exact recipes, see [HOW-TO.md](HOW-TO.md). This page is about the decisions
that make the map good. It ends with a full worked example.

## The three ways in
| Way | Who | Notes |
|---|---|---|
| The app: **⋯** at the top of the list → **Settings** | the trip's owners | name and dates, map area, map style and distances, **categories and filters** (with templates, place fields and search ideas), languages, people, history |
| The **connector** (MCP), `<site>/mcp/<token>` | Claude, or any MCP client | Call `get_instructions` first: it returns the place schema, **this trip's** categories, sub-categories, tags and fields, and the research rules |
| `node scripts/mcp.mjs <site> <token file> <tool> '<json>'` | scripts, and LLMs without MCP | the same tools; `--batch jobs.json` runs a list of `{tool, args}` |

No trip yet? With [the connector of the site](CONNECTOR.md#the-connector-of-the-site) an assistant makes that too.

An owner makes the connector's address under **People → Add an assistant…**. For what this page describes it also needs *change
settings*, under People → *What assistants may also do*: turn that on for the setting up, and off again afterwards if
you like.

Every change is checked by the server. A bad value comes back with a message that says what is allowed. Every change is
also in the history and can be undone.

## 1. Pick a template (the trip's shape)
Chosen when the trip is made (*What kind of trip?*), or later: Settings → Categories and filters → Start from a
template, or `apply_template {name}`.

| Template | Categories (keys) |
|---|---|
| `city` (default) | Food, Cafés & sweets, Bars & nightlife, Experiences, Action & fun, Sights, Museums & art, Hidden gems, Markets, Shopping (`food, sweets, drinks, activity, action, sight, museum, hidden, market, shopping`) |
| `nature` | Trails `trail`, Peaks & viewpoints `peak`, Lakes & water `water`, Huts & food `hut`, Nature `nature`, Villages & culture `village`, Practical `practical` |
| `road` | Stops & sights `stop`, Scenic drives `drive`, Nature `nature`, Food `food`, Activities `fun`, On the road `practical` |
| `beach` | Beaches `beach`, Kids & family `kids`, Food `food`, Activities `activity`, Sights & towns `sight`, Shops & markets `shopping` |
| `ski` | Slopes `slope`, Lifts `lift`, Mountain food `hut`, Après-ski `apres`, Rental & school `rental`, Off the slopes `other` |

| Template | Place fields | Own filters | Built-in filters | Map | Distances |
|---|---|---|---|---|---|
| `city` | none | none | veg, indoor, free, calm | streets | walk |
| `nature` | Difficulty `level` (easy/moderate/hard), Distance `km`, Ascent `ascent` (m), Duration `hours`, Loop `loop` | 👟 Easy, ⏱️ Under 10 km, 💧 Water | free | **topo** | **hike** |
| `road` | Drive `km`, EV charging `ev` | 🧒 Kids | veg, free | streets | **drive** |
| `beach` | none | 🧒 Kids, ⛱️ Shade | all four | streets | walk |
| `ski` | Length `km`, Top `top` (m) | 🟢 Beginner | veg, indoor | **topo** | walk |

A template replaces the categories, sub-categories, own filters, built-in filter choice, search ideas and place fields.
It also sets the map style and distances (`city` puts back the street map and walking times). It doesn't touch places.
A place whose category the template lacks shows under the first category until it is changed. Every template has
"Stay" (where people sleep), always last. The definitions are in `lib/presets.js`.

Mixed trips (a city plus a few hikes, a road trip with beaches): start from the closest template, then add what's
missing under Settings → Categories and filters, or with `update_trip_config`.

## 2. Shape the categories
<p align="center">
  <img src="shots/shape-phone.webp" width="760" alt="Settings, Categories and filters, in three parts: the categories of a hiking trip with their icons and colours, the place field Difficulty with its options Easy, Moderate and Hard, and the quick filters, of which Easy is the first">
</p>
<p align="center"><sub>A hiking trip under <b>Settings</b> → <b>Categories and filters</b>: its categories (this section), its <a href="#3-place-fields-the-facts-people-compare">place fields</a> and its <a href="#4-filters">filters</a></sub></p>

Rules that make the map easy to use:
- **5–8 categories**, each a different *decision* ("where do we eat", "which hike"), not a different noun. Up to 24 can
  be shown, but more than ~10 chips crowds the phone.
- **Sub-categories** split one category by what people choose between (easy walks / day hikes / summits; beginner /
  difficult slopes). Up to 20 per category; they show as a second row of chips once they have places.
- Each sub can say `"in"` or `"out"` (the third value), so the filter “Indoor” works on a rainy day.
- **Colours:** clearly different hues, readable with a white icon on top. There are 34 icon drawings, or use **any
  emoji** as the icon (🏄, 🦌, ⛺, 🍷).
- **Keys** (`trail`, `day`) are stored in places: never rename a key in use. Change the `name` instead. Removing a
  category moves its places under the first one.

With `base: "none"` (what templates and the editor write), `categories` is **the whole ordered list**:
```json
{ "base": "none", "categories": {
  "trail": { "name": "Trails", "icon": "trail", "color": "#2b8a3e", "indoor": false,
             "subs": [["easy", "Easy walks"], ["day", "Day hikes"], ["summit", "Summits"]] },
  "hut":   { "name": "Huts & food", "icon": "🍲", "color": "#c2410c", "indoor": true, "subs": [["hut", "Mountain huts"], ["picnic", "Picnic spots", "out"]] } } }
```
`update_trip_config` replaces `categories`, `filters`, `quick`, `ideas`, `fields` and `local` as a whole. To change one
category: `get_trip_config`, edit the list, then send it all back. The app's editor does this for you.

## 3. Place fields: the facts people compare
Use a **field** for a fact with a value (distance, ascent, difficulty, length, EV charging). Use a **tag** for a word
search should find (`christmas`, `shade`). Use a **sub-category** for a kind of place.
```json
{ "fields": [
  { "key": "level", "label": "Difficulty", "type": "choice", "options": [["easy", "Easy"], ["moderate", "Moderate"], ["hard", "Hard"]], "cats": ["trail", "peak"] },
  { "key": "km", "label": "Distance", "type": "number", "unit": "km", "cats": ["trail"] },
  { "key": "loop", "label": "Loop", "type": "yesno", "cats": ["trail"] } ] }
```
- Types: `number` (with `unit`), `text`, `choice` (2–12 `options` `[key, label]`), `yesno`. `cats` limits a field to
  some categories (none: all but stays; list `"stay"` to give stays one). Up to 12 fields.
- A place keeps its values in `extra`:
  `update_place {id, fields: {extra: {"km": 12.5, "level": "moderate", "loop": true}}}`. Only the keys you send change;
  `null` removes one. The server refuses unknown keys and wrong types.
- Values show on the card (first three) and on the place page. Search finds text and choice values.
- A removed field's values stay in places but are no longer shown.

## 4. Filters
`filters` (up to 12) add chips after the built-in ones. `quick` chooses which built-in ones show (`veg`, `indoor`,
`free`, `calm`). A place matches a filter if it has **any** of its `tags`, **or** any of its `subs`, **or** passes its
`field` rule:
```json
{ "filters": [
  { "key": "easy",  "emoji": "👟", "label": "Easy", "subs": ["easy"], "field": { "key": "level", "eq": "easy" } },
  { "key": "short", "emoji": "⏱️", "label": "Under 10 km", "field": { "key": "km", "max": 10 } },
  { "key": "shade", "emoji": "⛱️", "label": "Shade", "tags": ["shade"] } ],
  "quick": ["free"] }
```
A filter shows only when some place passes it. A tag filter only works once places carry the tag, so after adding one,
tag the places (`update_place {id, fields: {tags: [...]}}`; the guide lists the trip's tags).
`ideas` (up to 16 `[emoji, word]`) are the search suggestions under an empty search box; only those that find
something show.

## 5. Stays: where people sleep
A stay is a place with `cat: "stay"`, `guests` (names **exactly** as the people are called in the app: add the people
first), `stayType` (`apartment, hotel, house, airbnb, hostel, camping, hut`), and on multi-stop trips `from` / `to`
(check-in and check-out day, `YYYY-MM-DD`).

Each person's **home** (the big house on the map, the home button, the point distances are measured from) is chosen
like this, from the stays that list them as a guest, or all stays if none does:
1. the dated stay they're in today, in the trip's time zone (check-out day already counts as the next stay; of several,
   the one that began last);
2. otherwise a stay without dates;
3. otherwise the next one coming up (before the trip: the first one);
4. otherwise the last one.

It switches by itself on check-in day. A mountain hut you **sleep** in is a stay (`stayType: "hut"`). A hut you stop at
for lunch is a place in the template's "Huts & food" category.

## 6. The map
- **`bounds`** `[[south, west], [north, east]]`: how far the map goes, and where "where am I" works. Be generous: the
  whole region plus day trips. Set it before `offline` (offline must lie inside).
- **`mapStyle`**: `"streets"`, or `"topo"` for hiking and skiing: paths and peaks stand out. Neither has contour lines
  or marked routes, so say in the trip info which hiking map to bring.
- **`offline`** `{bounds}`: the part people save on their phones with **Save map offline**, at zooms 8 to 14. One area,
  at most 3,000 tiles and 50 MB (OpenFreeMap's rule). Without it, the app takes a box around the places. The
  `update_trip_config` reply says the count:

  | Offline box (`countTiles`, `lib/geo.js`) | tiles |
  |---|---|
  | `[[38.69, -9.20], [38.74, -9.11]]`: a city centre, ~8 × 6 km | 35 |
  | `[[46.45, 11.60], [46.68, 11.95]]`: a mountain valley system, ~27 × 26 km | 411 |
  | `[[46.35, 11.45], [46.80, 12.20]]`: a region, ~58 × 50 km | 1,423 |
  | `[[46, 6], [48, 11]]`: half a country | 41,138 ✗ |

  Megabytes depend on what is there: a tile of a dense city can be a hundred times one of empty hills. The app shows its
  estimate on the button.
- **`travel`**: `"walk"` (walking times; far places say "public transport"), `"drive"` (driving times), or `"hike"`
  (just the straight-line distance: trails wind, so times would mislead). `units`: `"km"` or `"mi"`.

## 7. Places, done well
Follow the place schema and research protocol from `get_instructions`. In short:
- Check every place exists, is open on the trip dates, and the pin is on the right spot (geocode, then check).
- Set `confidence` honestly. Never invent ratings.
- Always set `short` (3–8 plain words), `sub`, `for` (who it suits), and the trip's `extra` fields.
- **Hikes and routes** are one pin, at the trailhead or start. Put the route page (e.g. a hiking portal or an
  OpenStreetMap relation) in `sources`. Put the parking or lift in `tips`. Put the timing in `hours`.
- Many places: `upsert_places`, up to 25 in one call.
- Photos: `set_place_photo` with the page or address of a Wikimedia Commons file, ≤ 1.8 MB (other sites are refused). Up
  to 6 more per place with `add: true`. A trip may use 250 MB in all.
- `list_places` returns the main fields incl. `short`, `from` and `to`; for others, such as `extra`, name them in
  `fields`. `get_place` returns everything.

## 8. Languages
English is built in. For each other language:
1. `get_ui_strings {lang, missing: true}` (over a thousand texts the first time, incl. template names; send them in a
   few `set_ui_strings` calls, or as a `scripts/mcp.mjs --batch` file) → `set_ui_strings {lang, name, strings}`. Fourteen
   languages come with the app, so there only the name is needed: [translations/](../translations/README.md).
2. `update_trip_config {local: {<code>: {title, city}}}`.
3. Places: `tr: {<code>: {name, short, about, tips, …}}` in the same write as the English (`list_places {untranslated}`
   finds gaps). Then the brief: `update_trip_brief {tr}`.
4. The trip's own names:
   - categories and sub-categories: `tr: {<code>: {name, subs: {<key>: …}}}`;
   - fields: `tr: {<code>: {label, options: {<key>: …}}}`;
   - filters: `tr: {<code>: "label"}`.
   Template names and search-idea words are interface texts: `get_ui_strings {missing:true}` lists them.

Bulk work from a script: `node scripts/mcp.mjs <site> <token-file> --batch jobs.json`.

## 9. Before handing it over: checklist
- [ ] `get_instructions` lists the categories, sub-categories, tags and fields you intended.
- [ ] Every person is in the app, and every stay lists its guests with dates where there are several.
- [ ] Every place has `sub`, `short`, a checked pin, `confidence`, and its fields filled in. Places that need booking
      have `book`, `bookHow` and `bookUrl`.
- [ ] Each own filter matches some places (open the filter panel), and the search ideas find something.
- [ ] The offline area is under 3,000 tiles, inside `bounds`, and saving it on one phone works.
- [ ] Every language: `get_ui_strings {missing:true}` is empty, `list_places {untranslated}` is empty.
- [ ] The brief has flights, stays, bookings, to-dos and the group's taste.
- [ ] The smoke test passes:
      `BASE=<site> CODE_FILE=<file with a code from People → Show a code> node test/trip-config.mjs`.

## Worked example: 5 days hiking in the Dolomites, 4 people, English + Italian
Anna makes the trip in the app (*New trip*, *Nature & hiking*: outdoor map, plain distances, hiking fields and filters),
adds Ben, Chiara and Dan under **People**, and sends each their invitation. She adds an assistant and allows it to
change settings.
```sh
SITE=https://tripopotamus.example.workers.dev                          # your site
node scripts/mcp.mjs $SITE ~/dolomites-token get_instructions          # the token: People → Add an assistant…
```
Then, through the connector (or `scripts/mcp.mjs`):
```jsonc
// 1. settings: the region, and a valley-sized offline area
update_trip_config {"title": "Dolomites hiking", "city": "Val Gardena", "start": "2027-07-10", "end": "2027-07-15", "tz": "Europe/Rome",
  "center": {"lat": 46.56, "lng": 11.75}, "bounds": [[46.35, 11.45], [46.80, 12.20]],
  "offline": {"bounds": [[46.45, 11.60], [46.68, 11.95]]},
  "local": {"it": {"title": "Escursioni nelle Dolomiti", "city": "Val Gardena"}}}
// 2. Italian: get_ui_strings {"lang": "it", "missing": true} → set_ui_strings {"lang": "it", "name": "Italiano", "strings": {…}}
// 3. two huts as dated stays (guests exactly as named in the app)
create_place {"id": "rifugio-firenze", "place": {"name": "Rifugio Firenze", "cat": "stay", "stayType": "hut",
  "guests": ["Anna", "Ben", "Chiara", "Dan"], "from": "2027-07-10", "to": "2027-07-13", "lat": 46.5915, "lng": 11.7432}}
create_place {"id": "rifugio-lagazuoi", "place": {"name": "Rifugio Lagazuoi", "cat": "stay", "stayType": "hut",
  "guests": ["Anna", "Ben", "Chiara", "Dan"], "from": "2027-07-13", "to": "2027-07-15", "lat": 46.5276, "lng": 12.0087}}
// 3b. Italian for the template's own names (categories, fields, filters): get_trip_config, add tr to each, send each list back whole
//     e.g. categories.trail.tr = {"it": {"name": "Sentieri", "subs": {"easy": "Passeggiate facili", …}}},
//          fields[0].tr = {"it": {"label": "Difficoltà", "options": {"easy": "Facile", "moderate": "Media", "hard": "Difficile"}}},
//          filters[0].tr = {"it": "Facili"}
// 4. hikes with their facts (pin at the trailhead; route page in sources; tr for every text field you write)
create_place {"id": "seceda-ridge", "place": {"name": "Seceda ridge walk", "cat": "trail", "sub": "ridge", "short": "Jagged ridge above Val Gardena",
  "lat": 46.5996, "lng": 11.7246, "extra": {"km": 9.5, "ascent": 450, "level": "moderate", "hours": 3.5, "loop": true},
  "about": "…", "tips": "…", "sources": [{"title": "Route", "url": "https://…"}],
  "tr": {"it": {"name": "Cresta del Seceda", "short": "Cresta frastagliata sopra la Val Gardena", "about": "…", "tips": "…"}}}}
// 5. later, a new filter. FIRST get_trip_config: the nature template already has "easy", "short" and "water";
//    sending only the new one would delete them. Send the whole list back:
update_trip_config {"filters": [ <the 3 existing filters, unchanged>, {"key": "hard", "emoji": "🧗", "label": "Challenging", "field": {"key": "level", "eq": "hard"}, "tr": {"it": "Impegnativi"}}]}
// 6. later, rename a category (same rule): get_trip_config, change categories.water.name to "Lakes & swimming"
//    (keep the key "water": places use it), send the whole categories object back with base "none".
//    Or simply: Settings → Categories and filters in the app, which does all this for you.
```
(Coordinates and names above are for illustration: research and check them as the guide says.)
