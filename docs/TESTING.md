# Testing the code

For whoever changes the code. The tests run on your own computer, free, and touch nothing real; only [those for a site
that is online](#against-a-site-that-is-online) go further. What to run before you send a change:
[CONTRIBUTING.md](../CONTRIBUTING.md#before-you-send-it).

```sh
npm test                          # unit tests, and random stories of phones (test/unit/sync-model.test.mjs: SEED, STORIES)
test/api.sh                       # the server: every route, sign-in, trips kept apart, import, the connector, the demo
test/local.sh                     # the app in a real browser
test/local.sh e2e drawer          # only these
node --test test/unit/docs.test.mjs                        # one file of unit tests
node --test --test-name-pattern="every button" test/unit/docs.test.mjs    # one test in it
TEST_JOBS=3 test/local.sh         # three at a time; what fails runs once more, alone
TEST_BROWSER=webkit test/local.sh webkit    # the main flows in Safari's engine
```
They start their own server, keep its data in a temporary folder, and stop only what they started. Browsers, once:
`npx playwright install chromium webkit`. Each test makes its own copy of an invented trip (`test/fixtures/sample.mjs`),
and none asks the real map or search service. A new file in `test/` or `test/api/` is a test from the moment it exists
(`test/list.mjs`). `drawer` makes gestures that have a speed, and can fail on a busy computer.

## Settings

| Setting | For | What |
|---|---|---|
| `TEST_PORT` | both | The server's port, normally 8788. Those above it by 1,000 and 2,000 are used too |
| `SKIP_BUILD=1` | both | Use `dist/` as it is |
| `TEST_RESULTS=<folder>` | both | Keep the server's log when something fails; from the app's tests also a picture and a log of every open page |
| `TEST_JOBS` | `test/local.sh` | How many run at a time |
| `TEST_BROWSER=webkit` | `test/local.sh webkit` | Safari's engine |
| `PLAYWRIGHT_BROWSERS_PATH` | `test/local.sh` | Where the browsers are, if not in the usual place |
| `SHOTS=<folder>`, `ONLY` | the `shots` tests | Where the pictures go, and which to take |
| `BASE`, `SETUP_SECRET`, `CODE_FILE` | a site that is online | Its address, and how to get in ([below](#against-a-site-that-is-online)). `test/local.sh` and `test/api.sh` set the first two themselves |

## On GitHub
`.github/workflows/ci.yml` runs on every push to `main` and on every pull request, but only in the
project's own repository. First come the format, the lint rules, the types, the unit tests and the build. The other
tests run in three parts side by side, divided by `test/list.mjs`; WebKit is one of them. When something fails, its
pictures and logs are under Artifacts on the run's page for a week (`failed-<part>-<attempt>`, for example
`failed-1-1`). A failed test is not tried again by itself: a check that passes only sometimes has found something, in
the app or in the test. Usual causes in a test are looking once instead of until it is so (`until`, `d.has`, `d.says`),
and looking for a message that has gone again (`d.toasted` remembers them).

## Against a site that is online
**Any site:** `BASE=https://<site> CODE_FILE=<file> node test/trip-config.mjs` changes nothing and is light. The file
holds a code from **People → Show a code** (10 minutes, once).

**A deployed copy for testing only** (another name, its own secret, never one with a real trip):
`BASE=https://… SETUP_SECRET=… node test/cloud/<name>.mjs`. Each run ends the host's older passkeys there and leaves its
trips. `browsers`: passkeys in Chromium and cookies in WebKit over https. `live`: sockets after a long silence, many
phones at once. `import`: times an import (`big-trip.mjs` makes an invented one). `app`: the whole journey of a group.
`load`: how long a trip takes to open, and what it costs. `map`: the real map and one real search, with `REAL_MAP=1`.
Around a deploy, with `DEPLOY=<command that deploys>`: `update` (what the trips hold, sign-ins, passkeys, an open
socket), `old-phones` and `new-version` (phones that have the older version open) and `rollout` (the first minutes).
With `TRIP=<address>` they use a trip that is there already, because each import writes about 950 rows. How to run each
one is at the top of its file.

## What each test of the app checks

| Test | Checks |
|---|---|
| `new-trip` | An empty trip set up only through the connector: settings, a language, a place. Then the nature template, place fields, a dated stay and the topo map. |
| `pins` | The first look: every pin on the free part of the map (small city, road trip, one place; phones and a laptop), and a message never over the chips or a Save bar. |
| `start` | The first moments after opening or loading again, every frame of them, with slow answers of the server: the host never sees the page for strangers or "first trip", someone with one trip that isn't over goes straight there, a trip that was open before shows once and whole; what is left after the host signs out. |
| `nav` | Into something and back: the map and the drawer as they were, the address of the open place, no chips above a form; a list with nothing in it; a finger beside a house. |
| `home` | The home screen for a stranger (with the 3D toy), a friend and the host; making, copying, archiving, deleting and bringing back a trip; export, import and the import key. |
| `address`, `passkeys` | Readable addresses and what a stranger sees; owners' passkeys with a virtual authenticator. |
| `access` | Access that changes under open screens: a role given or taken away, a second press on *Join*, one of two tabs signed out, waiting edits of someone who was removed and came back. |
| `place` | The list and a place's page: one status on a card, done places folded, want marks, a link to one place, Undo, photo credits, opening hours, lines and links in notes, a place without a pin, a member's note; what someone alone on a trip does not see. `shots-place` takes pictures of them. |
| `comments` | Comments on a place: writing, hearing of them, *What's new*, offline, deleting and Undo; the day of a new place; what someone who may not edit is told, and that new rights arrive at once |
| `days` | The plan, day by day: the row of days, one day in the list and on the map, together with categories, filters and the search, Back, a day that loses its last plan, planning from a place and from a day, closed days, midnight at the trip; by keyboard and right to left. |
| `list-now` | The list by the time and the size of the trip: what is open now, on the cards and as a filter; orders and filters that would do nothing; before, during and after the trip; places far away or without a position; the button for the offline map; a long list drawn in portions, and Back on it. |
| `feel` | Messages that cover nothing one needs, what is pressed, screens and people that are there at once, a word without an end. |
| `several` | Someone in many trips: which one opens by itself, what is a card, a line or folded away, no connection, signing out of one or being removed from it, the language and the first hint in all of them, an invitation opened twice, the installed app. |
| `gallery` | A place's photos: adding one on its page, with Undo; buttons, keys, swipes and dots, over the whole screen, right to left, turning the phone, many photos, no connection. |
| `motion` | How things move: the map glides as a whole, stops under a finger and jumps on a slow phone or with less motion; a search leaves the map as it was; a photo grows out of its small one; what closes fades and leaves the focus right; a trip's page is never white; the arrow keys in the list beside the map. |
| `two-trips`, `offline-map` | Two trips on one phone stay apart, also when one is deleted while a tab has it open; the map saved for offline. |
| `offline` | What a phone keeps, and the moments when that goes wrong: a part of the photos, mobile data refused, a full phone, a hotel's sign-in page, a new version while the map is being saved or a trip is brought in, a screen that isn't on the phone yet, a language chosen offline. |
| `look` | A trip of real size: the first look, a trip without an area, messages over the form, photos in the history, languages translated in part. |
| `mixed-files` | The seconds of a deploy, when files of two versions come in turns: the app starts by itself, and the next time too. Two tabs on two versions. |
| `webkit` | The main flows in WebKit, the engine of Safari, over https. Not part of `test/local.sh` without names: `TEST_BROWSER=webkit test/local.sh webkit`. |
| `trip-config` | Smoke test for any trip, local or deployed: name, map area, media, nothing public. |
| `e2e` | Two phones editing live, offline, history and restore, search. |
| `slow` | What goes wrong only on a slow phone or with quick fingers, made slow on purpose: Back twice, Back with the search, the filters or the menu open, a screen still loading, a better position while the map moves, two messages at once. |
| `requests` | The free-plan request budget per phone. |
| `crowd` | 1,000 places in one city: which keep a pin and which are dots, what a tap opens, the stay and the open place always in sight, drawing time. |
| `desktop` | A large screen with a mouse: the sizes in their steps with nothing over anything else, the search and “Add a place” with their words, a place's photo first and growing out of its small one, what is under the mouse, and none of the movement with less motion or on a phone. |
| `keyboard` | The drawer's handle, the focus when a screen opens and closes, Escape, choosing a point, less motion, the rows of the settings, and a wide road trip on a saved map with no connection. |
| `search-keyboard` | Search on small phones: the first result lies above the keyboard, and Cancel, Enter and an opened place put the drawer where it belongs. |
| `frame` | The list “Not saved” (what it says, the Tab key, Escape), the page that covers a trip when you are signed out, the row of categories with a mouse and with the Tab key, and the wheel in a narrow window. |
| `tablet` | The panel beside the map from 744 px on: upright tablets, phones on their side, a low wide window; and small phones that are turned with a place open. |
| `pinch`, `drawer` | Map gestures (the map stays under the fingers at every step; how smooth it is without the drawn map) and the drawer on a slow phone. |
| `categories`, `action-cat`, `ratings` | Categories, sub-categories, quick filters, ratings and crowds. |
| `languages` | Every language that comes with the app, on a small phone: each main screen fits, right-to-left turns around, only that language is fetched, and it is there offline. `SHOTS=<folder>` keeps the pictures, `ONLY=ar,hi` takes just these. |
| `locate`, `stays-lang` | "Where am I", stays and homes, languages. |
| `owners` | Two owners change the settings at once; a draft outlives a new version of the app; making room; cancelling an import; odd history rows. |
| `screens`, `walk` | What closes what: the phone's Back over questions, lists and steps inside a screen, text that is not saved, answers that come after their screen was left. `walk` goes through the app at random (`SEED`, `STEPS`). |
| `place-edges` | A place's page: the links of a stay, "Delete?" left open, a booking without its tick, opening hours that were changed by hand, a long text, a photo when the trip is full, a pin beyond the date line. |
| `form-edges`, `settings-edges` | The place form and the settings when something is slow, wrong or changed underneath: numbers and links that can't be saved, photos chosen twice, another language, categories and fields that are gone. The form on a phone that keeps a strip at the bottom, and text that runs the other way than the app. |
| `map-states`, `late-answers` | The map, the phone's position and "Meet here" in the moments between: midnight, a check-in day, an area set late, a rough position, an answer after the person has gone on. |
| `people`, `admin` | Access, links, devices, roles, every screen of the settings, two people changing one setting. |
| `fixing` | Putting things right: what needs the owner, undoing all that one person did, archiving one's own trip; the admin finds a person and what happened over several trips. `SHOTS=<folder>` keeps pictures. |
| `photo-blob`, `meet` | Photos are served as images; "Meet here". |
| `templates` | Templates, the category editor, place fields and field filters, dated stays, the topo switch. |
| `easier` | Less to do for the same: opening on today, a name typed once, **Add another place**, Save in reach, the short form for a stay. |
| `booking` | A booked place that moves to another day: the app asks whether the booking still holds. |
| `underway` | On the trip: a place ticked off too early, a filter that finds nothing on the open day, what sharing a place tells an outsider, to-dos in the trip info. |
| `reach` | For who enlarges everything, uses one finger for the map, or hears the page. |
| `own-language` | The app in one's own language in a trip that has only English. |
| `site-assistant` | Connecting Claude on the Admin page. |
| `edit` | Two phones edit one place: a save sends only what was changed in the form. The day, time and booking reference of a place. |
| `add` | Adding a place by search, link, "I'm here" or "Pick on the map", also offline; drafts; stay dates; importing a file and undoing it. |
| `saving` | What Save says and keeps: "Saved" and "Saved on this device", a phone that can't store anything, a place deleted under its open form, links that lead to no map, the folded fields, where an import is opened. |
| `assistants` | What assistants may do: the owner's switches, and an app that doesn't speak of assistants until one is connected. |
| `sync` | Failed catch-ups retried, refused edits listed under "Not saved", unsent edits across tabs, sign-out, another person, and a trip that was deleted and brought back. |

`perf`, `latency` and `shots` are measurements and pictures, run only by name: `test/local.sh shots` writes pictures of
every screen to `test/shots/`, `shots-home` those of the home screen and the settings, and `shots-map` those of a map
with 1,000 places, the drawer by keyboard and a road trip without a connection.
