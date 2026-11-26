# Starting a new trip

A step-by-step guide, from nothing to a shared map on everyone's phone. It takes about 20 minutes of commands, then
Claude fills the trip in. Nothing here costs money: everything runs on Cloudflare's free plan.

**What a trip is:** one Cloudflare Pages project (the trip's web address), one D1 database (everything about the trip:
settings, places, photos, map tiles, people, languages, history) and a test copy of that database for previews. The code
in this repo is shared by all trips; the file `trips/<trip>.toml` (kept on your computer, not in git) says which project
and databases belong to a trip.

## 0. What you need
- A Cloudflare account (free plan; no card needed) and a GitHub account with access to this repo.
- A computer with Node.js 22 or newer (`.nvmrc`), and git.
- claude.ai with custom connectors (Settings → Connectors), to let Claude fill the trip in.

## 1. Once per computer
```sh
git clone https://github.com/<owner>/trip-map.git && cd trip-map
npm install                             # a warning about workerd's install script is harmless
git config core.hooksPath .githooks     # pushing main then deploys every trip (README → Deploying)
npx wrangler login                      # opens the browser to sign in to Cloudflare
npx wrangler whoami                     # check it's the right account; with several, add account_id to the trip file
npx playwright install chromium         # for the tests
```
**Which trips a push deploys:** the files in your computer's `trips/` folder. They are not in git, so each person working
on the repo deploys only their own trips, to their own Cloudflare account. Keep a copy of your trip files somewhere safe
(they hold no secrets, but you need them to deploy).

**Once per Cloudflare account:** the live-updates worker all trips share is created by the first `scripts/deploy.sh`
(or by hand: `npm run deploy:live`). The free plan includes it; no card needed.

## 2. Create the trip's Cloudflare pieces
Pick a short name for the trip, e.g. `lisbon` (lowercase letters, digits and dashes).
```sh
npx wrangler d1 create lisbon                 # the trip's database: note its database_id
npx wrangler d1 create lisbon-dev             # its test copy (previews): note its database_id
npx wrangler pages project create lisbon-trip --production-branch main   # the web address, e.g. https://lisbon-trip-x1y.pages.dev
```
The address (`https://<name>.pages.dev`, sometimes with a few extra letters) is shown when the project is created; list it
again any time with `npx wrangler pages project list`. If `d1 create` doesn't print an id: `npx wrangler d1 list`.

## 3. Describe the trip to the deploy tools
```sh
mkdir -p trips && cp docs/trip-template.toml trips/lisbon.toml
```
Fill in the project name, the address
(`SITE_URL`), both database names and ids, and a `ROOM` name no other trip uses (e.g. `lisbon`, and `lisbon-preview`
for previews). Pushing refuses two trips with the same room. The folder is git-ignored, so the file stays on your computer.

## 4. Set up the databases, you and Claude
```sh
node scripts/new-trip.mjs lisbon --owner "Anna" --template city   # --lang pt: your language, once the trip has it (step 8)
```
**Pick the template** that fits the trip (it can be changed later in Admin → Categories; details and what each one sets
up: [BUILD-A-MAP.md](BUILD-A-MAP.md#1-pick-a-template-the-trips-shape)):
- `city`: food, cafés, bars, sights, museums, markets, shopping. This is the default.
- `nature`: trails, peaks, lakes, huts. Hikes get distance, ascent and difficulty, plus the topo map and plain distances.
- `road`: stops, scenic drives and fuel, with driving times.
- `beach`: beaches, kids, food and activities.
- `ski`: slopes, lifts, mountain food and après-ski, with the topo map.

This creates the tables and two people in both databases: you (the owner) and "Claude" (the connector). Their private
links are saved, never printed, in files this repo never commits:
- `.links-lisbon`: your link and Claude's connector address, for the live site and the test copy
- `.tokens-lisbon[-preview].json` and `.mcp_token-lisbon[-preview]`: the same, for scripts and tests

## 5. Deploy
```sh
scripts/deploy.sh lisbon main          # the live site
scripts/deploy.sh lisbon               # a preview on its test copy (https://v2.<address>)
# a brand-new v2. address can refuse connections (SSL error) for a minute or two: wait and retry
# from now on, every push of main deploys it too (it's in your trips/ folder)
```

## 6. Check it (after step 8, when the trip has its settings)
```sh
BASE=https://v2.<address> TOKENS_FILE=.tokens-lisbon-preview.json node test/trip-config.mjs   # the test copy
BASE=https://<address> TOKENS_FILE=.tokens-lisbon.json node test/trip-config.mjs              # the live trip
```
This light test works for any trip. The full test suite (`test/local.sh`) checks the code itself on this computer, on a
fictional sample trip.

## 7. Open it and connect Claude
- Open your link from `.links-lisbon` on your phone (it signs the phone in), then add it to the home screen
  (iPhone: Share → Add to Home Screen; Android/Chrome: ⋮ → Add to Home screen / Install app).
- In claude.ai → Settings → Connectors → **Add custom connector**: name it after the trip (e.g. "Lisbon trip") and paste the
  Claude connector address from `.links-lisbon`. Each trip has its own connector; Claude only uses it when you talk about that trip.

## 8. Invite people, then let Claude set the trip up
First add everyone in the app (**Admin → People**, see step 9): stays list their guests by name, so the names must exist
and match. Then paste something like this into a chat with the connector on (edit the details):

> Set up our trip map for Lisbon, 10–15 April 2027. We are Anna and Ben, staying at <address>. Call get_instructions first,
> and follow docs/BUILD-A-MAP.md of the trip-map repo if you can read it.
> 1. Trip settings (update_trip_config): title "Lisbon trip", city "Lisbon", the dates, time zone, a map area covering the
>    city and the day trips we might do, and an offline area covering the centre (keep it under about 1000 tiles).
> 2. Languages: we read English and Portuguese. Translate the app into Portuguese (get_ui_strings missing → set_ui_strings;
>    ready-made Russian, Ukrainian and Slovak are in the repo's translations/ folder),
>    and add the Portuguese names of the trip (local).
> 3. Write the trip brief: flights, stay, to-dos, our taste (<what you like>).
> 4. Add our stay (cat "stay", guests ["Anna","Ben"]), then research and add 30 places we'd love, with photos
>    (set_place_photo with an https image, e.g. a Wikimedia Commons ~1280px thumbnail) and translations.

**Then fill the test copy too** (previews use it; otherwise it stays empty):
```sh
node scripts/copy-to-preview.mjs lisbon   # settings, languages, brief, places, history, photos and tiles: live → test copy
```
Run it again whenever you want the preview to match the live trip. The test copy keeps its own people and links.

No claude.ai? Everything Claude does here works from the command line too, through the same connector:
`node scripts/mcp.mjs https://<address> .mcp_token-lisbon <tool> '<json>'` (tools and arguments: [HOW-TO.md](HOW-TO.md)).
For the app's texts, `get_ui_strings {lang, missing:true}` returns the English texts; you (or Claude) write the
translations and send them with `set_ui_strings {lang, name, strings: {"<English>": "<translation>"}}`.

**The map** needs no setup: tiles come from Esri World Street Map (or World Topo Map with `mapStyle: "topo"`) the first time they are looked at inside `bounds`,
and are then kept in the trip's database. How it works, how to pick the box on openstreetmap.org, and the terms:
[HOW-TO.md → The map](HOW-TO.md#the-map).

**Choosing the areas** (Claude does this, but check its choice):
- `bounds` is a box `[[south, west], [north, east]]` (latitude, longitude): how far the map pans. Make it generous:
  the city plus day trips. "Where am I" and new map tiles only work inside it.
- `offline` is a smaller box kept on every phone, with zoom levels (12 = whole city, 16 = street detail). Claude's reply
  says how many tiles and MB it means (~90 KB a tile). Aim for at most ~1000 tiles (~90 MB); the hard limit is 1500, and
  above it the closest zooms are dropped. For a big city (Tokyo, London), cover the central districts, or use `maxZoom` 15.
  For mountains, a valley-sized box at `maxZoom` 14 (a 25 × 25 km box is ~380 tiles at 10–14, ~5,000 at 10–16).
  Set `bounds` first: `offline` must lie inside it.
- `tz` is a time-zone name such as `Europe/Lisbon`, `Asia/Tokyo`, `America/New_York`.

**Languages:** codes are like `pt`, `ja`, `he`, `pt-BR`. Hebrew and Arabic switch the app to right-to-left. Latin,
Cyrillic and Greek letters use the app's own font; Japanese, Chinese, Korean, Hebrew, Arabic, Thai… use the phone's
font (they look fine, just like the phone's other apps). The map's street names come from Esri and are in the local
language and script (e.g. Japanese in Tokyo); that can't be changed per person.

**Categories** belong to the trip. Start from a template: `--template city|nature|road|beach|ski` on
`scripts/new-trip.mjs`, or later in the app (**Admin → Categories → Start from a template**), or ask Claude
(`apply_template`). Templates are in `lib/presets.js`; "city" is the built-in default (`CATEGORIES` in `lib/shared.js`).
Then rename, reorder, recolour, pick icons (a drawing or any emoji), add or remove categories and sub-categories, choose
quick filters, search ideas and place fields (e.g. a hike's distance, ascent and difficulty, usable in filters),
all in **Admin → Categories**. The nature and ski templates also switch to the topographic map (Admin → Settings →
Map). Stays can have check-in and check-out dates: on a trip with several stays, each person's home moves on its own.
Filters only appear when some place matches, and sub-categories only when they have places. How to design all this for
a kind of trip, with a worked hiking example: [BUILD-A-MAP.md](BUILD-A-MAP.md).

After setup, every "how do I add or change X" (places, photos, stays, people, settings, languages, the brief, categories)
is in [HOW-TO.md](HOW-TO.md).

Claude follows the research and quality rules in its instructions (sources, opening hours for your dates, confidence,
no invented ratings) and logs every change under its name. Ask for more any time: "add me X, Y, Z", "translate the new
places", "what's open on Monday?".

## 9. Invite people (do this before step 8's stays)
In the app: **Admin (cog button) → People** → type a name, choose "Can edit" or "Can only view" and their language →
**Make their link** → **Share…** (WhatsApp) or **Copy**. Each person opens their link once on each phone. Set where each
person sleeps (**Stays at**), so their distances and home button are right. See [OPERATIONS.md](OPERATIONS.md#people-links-and-devices).

## 10. Before you leave
- Open the app once on Wi-Fi on every phone: the map of the offline area and all photos download by themselves
  (on mobile data it asks first). After that the app works with no signal.
- Check the brief's to-dos and the **Book ahead** list.

## 11. During the trip
Everything updates live between phones. "Where am I" shows your position (only inside the trip's map area; it never
leaves the phone). Edits made offline are sent when the phone is back online. Anything can be undone from **Activity**.

## 12. After the trip
- **Keep it:** a finished trip costs nothing and stays as a souvenir. Take a backup:
  `npx wrangler d1 export lisbon --remote --output backups/lisbon-$(date +%F).sql`.
- **Stop updating it:** move `trips/lisbon.toml` out of the folder (pushes then no longer deploy it; the site keeps working as it is).
- **Remove it completely** (cannot be undone): delete the Pages project and both databases in the Cloudflare dashboard,
  and remove the Claude connector in claude.ai.

## Troubleshooting
| What you see | Why, and what to do |
|---|---|
| "This map is private" | The phone isn't signed in: open the person's link again, or make a new one (People → New link). |
| Every trip stops loading for the rest of the day; Cloudflare emails "daily request limit" | The free plan allows 100,000 requests a day for the whole account (all trips and previews). It resets at 00:00 UTC; nothing is charged. Usually caused by heavy testing: keep tests on `test/local.sh` and the light preview tests. |
| Map is grey somewhere | Tiles are only drawn inside the trip's map area (`bounds`). Ask Claude to widen it. |
| A change doesn't show on the other phone | The live connection reconnects by itself; pull to refresh or reopen. If it never works for a trip, check its `ROOM` in `trips/<trip>.toml`. |
| Parts of the app are in English | Those texts aren't translated yet for that language: ask Claude "translate the app's missing texts into <language>". |
| "Where am I" says it works once you're there | Your position is outside the trip's map area (`bounds`). |
| A push stops with "two trips share the live room" | Give each trip its own `ROOM` in `trips/<trip>.toml`. |
| Changed a table (`migrations/`) | Run `scripts/migrate.sh migrations/<file>.sql` (test copies), test, then with `--live`, then push with `MIGRATED=1 git push` (the hook refuses a migration change without it). |
