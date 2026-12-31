# Architecture

One Cloudflare Worker is the whole site. This page is the overview: the parts, why they are built like this, and [where
to look for what](#i-want-to-change-where-do-i-look).

| In detail | |
|---|---|
| [GUIDE.md](GUIDE.md) | What people do with it, with pictures: read it first if you have never used the app |
| [CONTRACTS.md](CONTRACTS.md) | [Words](CONTRACTS.md#words) you meet in the code (brief, mark, must, seq, epoch, slug…), the data and its rules: documents, roles, writing, signing in, import, limits, tables |
| [API.md](API.md) | Every route, and the live connection |
| [CONNECTOR.md](CONNECTOR.md) | The connector for assistants |
| [APP.md](APP.md) | Inside the app: edits, what a phone keeps, names you meet in the code |

```
 phone (React app)                          Cloudflare
 ┌────────────────────────────┐  https     ┌───────────────────────────────────────────────────┐
 │ store ◄── sync ◄── socket  │ ─────────► │ static files: the app page, code, icons (no Worker)│
 │   │                        │            │ Worker: worker/index.ts only routes                │
 │   ├─ copy (IndexedDB)      │  /t/<id>/  │   ├──► Trip object, one per trip                    │
 │   ├─ unsent edits          │  api/…     │   │      SQLite: documents, history, photos,        │
 │   ├─ photos, saved map     │ ◄────────► │   │      people, sessions · live sockets · /mcp     │
 │ service worker: app page   │  socket    │   └──► Registry object, one per site                │
 └──────────┬─────────────────┘            │          trip list, addresses, the host, codes      │
            │                              └───────────────────────────────────────────────────┘
            └── map: OpenFreeMap · search: Photon (asked by the phone; for an assistant, by the Worker)
```

## Why it is built like this
In short; what else was possible, and what each choice costs, is in [DECISIONS.md](DECISIONS.md).
- **One Worker** can be put online with one button or one command. Pages and code files are served without running it,
  so they cost nothing of the daily limit.
- **One object per trip.** A Durable Object is a small server with its own database, in one place in the world, doing
  one thing at a time. So a trip's writes need no locks, live messages go out from where the data is, and a mistake in
  one trip can't reach another. A trip can be exported, archived and erased as a whole.
- **TypeScript throughout**: the app (with React), the server and the rules they share in `lib/`, all with the strict
  checks (`npm run typecheck`, `npm run typecheck:server`), and few packages. The server and `lib/` use only types that
  can be taken out without changing the code, and their imports name the `.ts` file. So the build, Cloudflare's tools and
  Node all read the same files, with no step in between: the tests and the scripts, which are JavaScript, import them as
  they are.

## Where things are
| Path | What |
|---|---|
| `worker/index.ts` | The front door: routes a request to a trip's object or the Registry |
| `worker/trip/` | The trip's object: `object.ts` (requests, the daily clean-up), `store.ts` (**every edit of a document**), `db.ts` (the database, single values in `meta`, the space a trip may use), `people.ts` (people, roles, assistants), `sessions.ts` (their devices), `invites.ts`, `access-log.ts` (the history of access), `undo.ts` (undoing many changes), `attention.ts` (what needs the owner), `numbers.ts` and `lately.ts` (what the trip tells the host), `photos.ts`, `live-sockets.ts` (who is told of a change), `rates.ts` (limits on requests), `space.ts` (making room), `migrations.ts` (the tables) |
| `worker/router.ts` | Finds the handler for a method and path |
| `worker/routes/` | The API of a trip, one file per subject |
| `worker/host/` | The host's part: the page `/setup`, signing in, passkeys, the host's devices (`sessions.ts`), the trips of the site, all of them in numbers (`overview.ts`), the host's log (`log.ts`), what happens in all trips and finding a person (`activity.ts`), its assistants (`assistants.ts`) |
| `worker/mcp/` | The connector for assistants: its tools and instructions. `server.ts` runs in a trip's object, `site.ts` in the Registry |
| `worker/find.ts` | Looks places up for assistants |
| `worker/http.ts` | What the routes share: answers, reading a body, who is asking now, the shape of an owner's change |
| `worker/auth.ts`, `passkeys.ts`, `tokens.ts` | Who is asking; passkeys; cookies and secrets |
| `worker/join.ts`, `join-page.ts` | An invitation that is opened (`/join`), and its page |
| `worker/my-trips.ts` | The trips of whoever opens the home page |
| `worker/home-page.ts` | The page at `/` for strangers and search engines, robots.txt, sitemap.xml, llms.txt |
| `worker/registry.ts` | The list of trips, page addresses, the host, codes and limits on guessing |
| `worker/headers.ts`, `look.ts`, `scene.ts` | Security headers; how the pages made by the Worker look (`/join`, `/setup`); the picture of a trip on its invitation. Their fonts: `scripts/build/page-fonts.ts` |
| `worker/packs.ts` | Reads the ready-made translations, for `/join` and the connector |
| `lib/` | Rules shared by app, Worker and scripts ([below](#the-shared-files-in-lib)) |
| `web/src/data/` | The app's data. `sync.ts` tells the life of an edit and brings in what changed; beside it `memory.ts` (the documents of the open trip), `edits.ts` (what a screen can change), `outbox.ts` with the folder `outbox/` (unsent edits), `send.ts` (sending them), `publish.ts` (from the documents to the screens), `live.ts` (the live connection), `wake.ts` (the phone wakes up, or has a connection again), `language.ts`, `end.ts` (signed out, or the trip is gone), `deleted-trips.ts` (removing them from the phone), `store.ts` (state), `media.ts` (photos), `here.ts` (which trip this page is) |
| `web/src/lib/` | What the screens and the map share, without a screen: places, stays, distances, search, which places show, focus |
| `web/src/map/` | The map: `MapView.tsx` puts its parts together, each a file of its own; its source and "save offline" |
| `web/src/ui/` | The screens, with a folder for the parts of the big ones: `frame/` (what stands around every screen: "Not saved", the connection, "signed out"), `list/`, `detail/` (a place's page, its photos), `add/` (the place form; `add/import/`: import from a file), `activity/` (the history), `people/`, `admin/` (the settings), `home/` (the page with all trips; `home/admin/`: the host's pages, called Admin), `sheet/` (the drawer) |
| `web/src/styles/`, `web/src/i18n/` | Styles (tokens first), languages |
| `web/sw.template.js` | The service worker, filled in by the build |
| `scripts/` | For people: `demo`, `setup`, `update`, `mcp`, `translations`, `screenshots` (every picture in the guides; its parts are in `shots/`), `import-trip` (an exported file into an empty trip), `notices` (licences), `check-repo` (nothing secret or private is in the repository), `legacy-backup`, `legacy-export` and `import-token.console.js` (moving a trip from the first version). `toy/` makes the 3D Tripo of the home page. For the build: `build/` |
| `translations/` | The languages that come with the app, one file for each |
| `test/` | `unit/`, `api/` (the server), the app in browsers, `cloud/` (a deployed copy) |

### The shared files in lib
- `schema.ts`: the data of a trip. It passes on `limits.ts` (limits, errors), `ids.ts` (what ids and addresses look like),
  `place-fields.ts` (what a place can hold), `check-doc.ts` (checking a document and a write), `permissions.ts` (roles, who
  may write what), `tables.ts` (the database tables) and `types.ts` (the types that all of them share)
- `shared.ts`: a trip's shape. It passes on `languages.ts`, `trip-config.ts` (settings) and `categories.ts` (categories,
  icons, filters, kinds of stay)
- `merge.ts`: partial edits
- `archive.ts`: export and import
- `presets.ts`: templates
- `geo.ts`: map services and maths
- `maplink.ts`: pins in pasted links
- `brand.ts`: the name
- `home.ts`: the words of the page for strangers
- `util.ts`: small helpers

## I want to change… where do I look?
| I want to change… | Look at |
|---|---|
| what a place can hold | `PLACE_FIELDS` in `lib/place-fields.ts`; the form `web/src/ui/PlaceForm.tsx`, which opens one of three (`NewPlaceForm.tsx`, `EditPlaceForm.tsx`, `NotesOnlyForm.tsx` in `web/src/ui/add/`), what they share `web/src/ui/add/usePlaceForm.ts`, the longer part `web/src/ui/add/MoreFields.tsx`, and what it saves `web/src/ui/add/formValues.ts`; the page `web/src/ui/detail/`, where comments (`Comments.tsx`), the day and time (`PlanDay.tsx`) and photos (`addPhoto.ts`) are also added in place |
| which typed opening hours are understood | `web/src/lib/hours.ts`, with its cases in `test/unit/hours.test.mjs`; what is made of them `web/src/lib/open.ts` |
| what counts as new | `web/src/lib/news.ts`; the screen `web/src/ui/NewsView.tsx` |
| what people are told about their rights | `web/src/ui/people/Rights.tsx`; the rule itself is `lib/permissions.ts` |
| who may do what | `writeRefusal` in `lib/permissions.ts` for documents; for the rest the route itself. Then `test/api/roles.mjs` |
| a setting of a trip | `checkTripConfig` in `lib/trip-config.ts`; `readCfg` in `web/src/lib/trip.ts`; the screens in `web/src/ui/admin/` |
| categories, templates, icons | `lib/categories.ts`, `lib/presets.ts`, `web/src/lib/places.ts`; the screen `web/src/ui/CategoryEditor.tsx`, its sections in `web/src/ui/admin/` (`CategoryList.tsx`, `PlaceFieldList.tsx`, `FilterList.tsx`, `IdeaList.tsx`, `Templates.tsx`); [from the settings to the pin](#from-a-new-category-to-its-pins) |
| a limit | `LIMITS` in `lib/limits.ts`; `RATES` in `worker/trip/rates.ts`; [the whole list](CONTRACTS.md#limits) |
| a route, or add one | `worker/routes/`; [how](API.md#adding-a-route) |
| a tool of the connector | `worker/mcp/tools/`; [how](CONNECTOR.md#adding-a-tool) |
| what assistants are told | `worker/mcp/instructions.ts` |
| signing in, invitations | `worker/join.ts`, `worker/auth.ts`, `worker/trip/people.ts`, `worker/trip/sessions.ts`, `worker/trip/invites.ts`, `worker/passkeys.ts`; the screens `web/src/ui/people/`; [from the invitation to the trip](#from-an-invitation-to-the-trip), [the rules](CONTRACTS.md#signing-in) |
| the database tables | `TABLES_SQL` in `lib/tables.ts` says what is there; a change is a new entry in `worker/trip/migrations.ts`; [the tables](CONTRACTS.md#database-tables) |
| what is sent live | `worker/routes/live.ts`, `broadcast` in `worker/trip/live-sockets.ts`, `connect` in `web/src/data/live.ts` |
| edits without a connection | `web/src/data/outbox.ts` and `web/src/data/outbox/`, `web/src/data/send.ts`; [how it works](APP.md#from-an-edit-to-the-server) |
| the list, its order and filters | `web/src/ui/list/`, `web/src/lib/visible.ts`; the days of the plan: `web/src/lib/days.ts`; what is open now: `web/src/lib/now.ts` |
| how things move | the times and the curve in `web/src/styles/tokens.css`; `web/src/lib/motion.tsx` (what closes fades as a copy of itself, what makes room, and beside the map screens that come part by part), `web/src/map/glide.ts` (the map goes to a place, or jumps on a slow phone) |
| the pins | `web/src/map/usePins.ts` (which and in what order), `web/src/map/pinLayer.ts` (drawing them), `web/src/map/declutter.ts` (close together; places that were searched for keep their full pin), `web/src/map/sprites.ts` (their looks) |
| the look of the map, or its service | `web/src/map/source.ts`, `web/src/map/provider.ts`, `lib/geo.ts` |
| colours, spacing, fonts | `web/src/styles/` |
| larger sizes on a large screen, and what is under a mouse | `web/src/styles/desktop.css`; the panel's widths there are also in `web/src/lib/layout.ts` |
| a text, a language | `t("…")` where it stands; `translations/` |
| the home page, making a trip | `web/src/ui/home/` |
| what strangers and search engines read at `/` | the words `lib/home.ts`; the page `worker/home-page.ts`, `web/src/ui/home/Intro.tsx` |
| the logo at the top of the home page | `Logo` in `web/src/ui/Tripo.tsx`, `static/word.svg`, and the same marks in `worker/home-page.ts` |
| the 3D Tripo of the home page | `web/src/ui/home/Toy.tsx` (when it is loaded, and the flat picture before it), `web/src/ui/home/toy/`: `draw.ts` (WebGL, light and colours), `motion.ts` (turning, pulling, coming back), `mesh.ts` (reads its shape, `toy.bin`), `toy.ts` (puts them together); [how it is made](#the-3d-tripo) |
| export and import | `lib/archive.ts`, `worker/routes/export.ts`, `worker/routes/import.ts` |
| what is allowed to load from other sites | `worker/headers.ts` and `static/_headers` |

What belongs together when you change something: [HOW-TO.md](HOW-TO.md#changing-the-code).

## The life of a request
Someone marks a place as done. The app sends `PATCH /t/<id>/api/doc/places/<placeId>`:

1. `worker/index.ts`: does the request come from this site, and does it carry a cookie for this trip? Then it is
   forwarded, unread, to the trip's object.
2. `worker/trip/object.ts`, `fetch`: does the trip exist? `authenticate` (`worker/auth.ts`) finds the person of the
   cookie. Not too many requests? May the trip be changed now?
3. `worker/router.ts` finds the handler, here in `worker/routes/doc.ts`. It reads the body, and then asks again who is
   calling, because reading took time.
4. `write()` in `worker/trip/store.ts` checks and saves the change, with a row in the history.
5. The handler sends the change to all other open phones (`broadcast`), and answers.
6. On another phone `onDoc` (`web/src/data/live.ts`) puts the document among the others, saves the phone's copy and has
   the screens drawn again (`publishLive`: a few times a second at most, however many changes come).

What happens on the first phone before the request, also without a connection: [from an edit to the
server](APP.md#from-an-edit-to-the-server).

## From an invitation to the trip
1. The owner makes the link in `web/src/ui/people/Invite.tsx`: `POST invites` (`worker/routes/invites.ts`), and
   `makeInvite` in `worker/trip/invites.ts` writes it down. The address is `/join/<tripId>~<secret>`.
2. The friend opens it. `worker/index.ts` sends it to the trip's object, and `join` in `worker/join.ts` shows the page
   made by `worker/join-page.ts`. Nothing is used up yet. A test cookie tells later whether the browser keeps cookies.
3. The button sends the page's form to the same address. Now `join` counts the use and makes the session of this device
   (`useInvite`; `openSession` in `worker/trip/sessions.ts`), sets its cookie, and leads to `/t/<tripId>/`.
4. `worker/index.ts` leads from there to the trip's page, `/<slug>/`. The app starts, and the cookie lets it in.

## From a new category to its pins
1. `web/src/ui/CategoryEditor.tsx` holds a draft (`web/src/ui/admin/categoryDraft.ts`). Saving turns it into settings
   (`toConfig`) and sends only those, as an edit of the document `trip/config`. Settings need a connection: they never
   wait in the outbox.
2. The server checks them with `checkTripConfig` (`lib/trip-config.ts`) and tells the other phones, like any edit.
3. On every phone `publishSettings` (`web/src/data/publish.ts`) sees that the settings are new, and `setCategories`
   (`web/src/lib/places.ts`) builds the tables `CATS` and `SUBS` from them.
4. The map draws its pins again (`web/src/map/usePins.ts`), with the new colours and icons (`web/src/map/sprites.ts`).

## Writing
Every edit, from the app, the API or an assistant, goes through `write()` in `worker/trip/store.ts`. ([Three
things](CONTRACTS.md#writing) write without it: the import, the end of a pin, and making room.) In one transaction it
checks the document, checks who may do it, merges only the fields that were sent, adds a history row with a full
snapshot, and counts the bytes. Then every open phone is told.
- Two people changing different fields both win. Two people changing the same long text (notes, trip info, settings) is
  noticed: the second gets the choice, and nothing is silently lost.
- Each edit has an id, so one sent twice over a bad connection counts once.
- Restoring an old version is itself a new change.

## Keeping phones up to date
- **Start:** the app shows its own copy at once, opens the socket, and asks for what changed since (`GET docs?since=`).
- **Live:** each message carries a counter. A gap means something was missed, and leads to a catch-up.
- **Edits** show at once, wait in IndexedDB, and are sent when there is a connection. One the server refuses goes to
  "Not saved", with its text.
- **epoch:** when an import finishes or is cancelled, phones drop their copy and fetch it again. Unsent edits survive.
- Many trips share one address, so everything on the phone is kept per trip: [what is kept](APP.md#what-a-phone-keeps).

## Offline
- **App:** the service worker saves the page and its code when it is installed, and answers every page address from
  there. Each build has its own version.
- **Photos:** fetched in packs of many per request, small ones first. Photo addresses never change, so a saved copy is
  always right.
- **Map:** only when someone presses the button, within OpenFreeMap's rules: at most 3,000 tiles, 50 MB and 4 requests
  at a time, zooms 8 to 14.

## The map
Leaflet handles touches and pins (all pins are one canvas). Under it, MapLibre draws OpenFreeMap's vector tiles, so
labels can be in the reader's language. The map loads after the list. If it can't be shown, the list and pins still
work. Another map service means changing `web/src/map/provider.ts`, the styles, and `TILE_HOST` in `lib/geo.ts`.
- **Close together:** where pins would lie on each other, on a stay or on the open place, the less important ones are
  dots (`web/src/map/declutter.ts`: recommended, booked, planned, wanted, rating; done ones last). It works in pixels per
  zoom, so only zooming changes it, and a tap is matched with what is drawn. No dot lies under a pin or on another one of
  the same address, which no zooming could part: they stand around it. Nor does one lie behind a name.
- **Focus** follows the screens (`web/src/lib/focus.ts`): to the heading of one that opens, back to what opened it.
  Escape goes back, unless the screen holds something unsaved (a form says so with `useUnsaved`,
  `web/src/lib/unsaved.ts`).

## The 3D Tripo
On the page for strangers the flat picture turns into a toy that can be dragged round. It is decoration, so it must cost
next to nothing:
- **Loading:** its code and shape (together about 55 KB) are fetched when the page is loaded and idle, not at all when
  the phone saves data, and are not among the files the service worker keeps. Without WebGL, without a connection, or
  when the browser takes the graphics away, the flat picture is there, in the same place.
- **Drawing:** one shape, four colours, no textures and no library. It draws only while something moves; at rest, out of
  view or in a hidden tab nothing runs.
- **Shape:** `scripts/toy/make.mjs` makes `toy.bin` from the full model: fewer triangles where nobody sees it, what is
  hidden left out, the shade between the parts worked out beforehand, and all numbers written small. The model (1.2 MB) is
  not in the repository.
- **Hands:** a finger that goes sideways turns it, one that goes up or down scrolls the page. Arrow keys turn it when it
  has the focus. With reduced motion it only follows the hand: no greeting, no spin, no way back by itself.

## A trip's shape is data
`tripCategories`, `tripFields` and `tripFilters` (`lib/categories.ts`, `lib/trip-config.ts`) turn a trip's settings into its categories, place
fields and filters. The server checks places against them, the app builds its tables from them, and the assistant's
instructions list them. A template is a set of such settings.

## Stays
A stay is a place with `cat: "stay"`, the people who sleep there (`guests`) and optionally dates. Each person's home,
from which distances are measured, is `homeOf` in `web/src/lib/stays.ts`: of the stays that list them (else all), the
dated one they are in today (of several, the one that began last), else one without dates, else the next one, else the
last.

## Languages
English is in the code, and is the key: `t("Want to go")`. The build collects every text into `dist/i18n-keys.json`.
The others come with the app (`translations/`, `web/src/i18n/packs.ts`), and everyone may choose any of them, in every trip.
A trip can have languages too, each a document, `i18n/<code>`: its words go before the app's, and only then can its places
be translated. A phone fetches and keeps only its own language, of both; what neither has stays English. In a language that
the trip doesn't have, an edit changes the text itself (`textLang` in `web/src/i18n/index.ts`), because nobody could find a
translation there. Texts of places are written in one language, with translations in `tr`; when the
original changes, its old translations are dropped, so nobody reads something outdated. A page without a trip starts in the browser's
language; at the foot of the home page one can choose another.

## Speed
`test/perf.mjs` (`PLACES=1000 test/local.sh perf`: a large trip), `test/pinch.mjs` and `test/drawer.mjs` measure on a
slowed-down processor; `test/requests.mjs` holds the number of requests down.
