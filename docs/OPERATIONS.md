# Running a site

For the host, and for owners who want to know more. Making a first trip: [NEW-TRIP.md](NEW-TRIP.md).

## The host
The page at your site's address shows your trips. There you make, copy, archive and delete them, bring one in from a file, and help an owner who can't
get in. `/setup` does the most important of these too, and works even when nothing else does.
- **A deleted trip** can be brought back for 30 days. Then it is erased, photos and history included.
- **An owner lost their passkey:** the trip's menu → *The owner can't get in* gives an invitation for them. With it they make a new passkey, and the old ones stop
  working. The trip's history shows that you did it.
- **You lost yours:** open `/setup` with the setup secret. The new passkey replaces all older ones, and ends other sessions of the host.
- **Change the setup secret:** `npx wrangler secret put SETUP_SECRET`, at least 20 characters.

## People, invitations and devices
All in the app: the **⋯** button at the top of the list → **People**. The same menu has Trip info, and Settings for owners (with the
history in it) or Activity for the others. Owners can:
- **invite someone** (works once, 1 to 30 days) or **make a group link** (what they may do, an end, a largest number);
- change what someone may do, their name, language, and how many devices they may use (1 to 5, normally 3);
- **sign out** one device or all of someone's, or **remove** a person. What they added stays, with their name. They can be brought back;
- **sign everyone out**, when a phone or a link may be in the wrong hands.

What each role may do: [SECURITY.md](SECURITY.md#who-can-get-in). A new phone needs no owner: the person makes a code on the old one (*Add a phone*).
A device stays signed in for up to a year after it was last used, unless an owner sets a smaller number of days.

## An assistant (Claude)
**People → Add an assistant…** makes its address, shown once: `https://<site>/mcp/<token>`. In Claude: Settings → Connectors → Add custom connector. Any other app that
speaks MCP (Streamable HTTP) works with the same address, or with `https://<site>/mcp` and the header `Authorization: Bearer <token>`.
- It can read the trip and add and change places and the trip info. An owner can also allow it to delete places, and to change settings and
  translations. It never manages people, invitations or passkeys.
- It works on one trip. Its changes are in the history under its name, and can be undone.
- Leaked the address? *New address…*: the old one stops working at once.

**From a terminal**, for bulk work: save the address or the token in a file of its own, outside this folder, and
```sh
chmod 600 ~/lisbon-token
node scripts/mcp.mjs https://<site> ~/lisbon-token get_instructions
node scripts/mcp.mjs https://<site> ~/lisbon-token get_place '{"id": "some-place"}'
node scripts/mcp.mjs https://<site> ~/lisbon-token --batch jobs.json      # [{"tool": "…", "args": {…}}, …]
node scripts/mcp.mjs https://<site> ~/lisbon-token --places               # every place, all pages
```

### Photos from other sites
An assistant can add photos only from Wikimedia Commons, with their author and licence. To allow more sites, set the Worker's variable
`PHOTO_HOSTS`, e.g. `images.example.org, *.example.net`. For those the assistant must send the `credit` itself, so add only sites whose photos you may use.

## Settings of the Worker
Variables of the Worker on Cloudflare. On your computer they stand in the file `.dev.vars`.

| Variable | Needed | What | Set it with |
|---|---|---|---|
| `SETUP_SECRET` | yes | Opens `/setup`. At least 20 characters; with fewer, setup stays closed | `npm run setup`, or `npx wrangler secret put SETUP_SECRET` |
| `PHOTO_HOSTS` | no | More sites that assistants may take photos from ([above](#photos-from-other-sites)) | `npx wrangler secret put PHOTO_HOSTS`. (A plain variable from the dashboard is removed by the next `npm run deploy`) |

Everything else is a setting of a trip, in the app: [the list](CONTRACTS.md#settings).

## Backups
Cloudflare keeps the data safe, but not from mistakes, or from an account that gets lost.
- **One change:** the history, *Restore*.
- **A whole trip:** Settings → Export saves one file with places, photos, people's names and the history. It holds no invitations, passkeys or sign-ins. Bring it
  into any site with *Bring in a trip*. **The file is as private as the trip.**
- **From a script:** `node scripts/import-trip.mjs <site> <file.zip> <token file>` fills an empty trip. How to get its one-time token: [MIGRATE.md](MIGRATE.md#5-the-owners-first-sign-in-and-the-import-key).
- **A copy or an import that stopped half-way** closes the trip for changes until it is decided. Its owner sees *This trip isn't complete yet* at the top of the
  list: *Finish the copy* or *Choose the file* (the same one) goes on where it stopped; *Start with an empty trip* cancels it, and the trip is as it was before. From a
  terminal: `node scripts/import-trip.mjs <site> --cancel <token file>`.

## A trip that is full
Settings → *Numbers and storage* shows how much of its 250 MB a trip uses. A full trip first drops the oldest versions in its history by itself. When that is not enough,
nothing can be added until an owner presses **Make room…** there, which asks for the passkey. It removes for good: deleted places, all older versions, and the photos only
they show. What is on the map stays, and so does the list of who changed what. Export the trip first if you may want something back.

## Updates
```sh
npm run update      # the newest release, with your own changes kept. If both touched the same lines, it changes nothing and says where
npm ci
npm run deploy      # or git push, when Cloudflare builds your site from GitHub (the button)
```
Phones get the new version by themselves: they fetch it in the background and use it the next time the app opens. Tables are changed when a trip is first opened.
For up to a minute after a deploy Cloudflare answers with files of the old and of the new version in turns. Who opens the site for the first time just then may see "Getting the newest version…" for some seconds: the page
loads itself again. Phones that have the app already notice nothing.
There is no going back to an older version after a change of the tables, so export what matters first. The release notes say when that is.

## Free-plan limits
For the whole Cloudflare account, per day until 00:00 UTC (as of December 2026:
[Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)):

| Limit | What uses it |
|---|---|
| 100,000 Worker requests, 100,000 object requests | Opening a trip: a few. A new phone also fetches the photos, many in one request. Pages and code files cost nothing |
| 13,000 GB-s of object time | An object counts while it works, and sleeps while phones are only connected |
| 5 million rows read, 100,000 rows written | A change writes a few rows. Importing a big trip writes thousands: not several of them in one day |
| 5 GB stored, in all | Photos. 250 MB per trip at most, shown under Settings → *Numbers and storage*. More: [a full trip](#a-trip-that-is-full) |

So that one phone or assistant can't use up a day for everyone, each may only do so much in a minute and in a day (`RATES`): [all limits of the app](CONTRACTS.md#limits).

Over a daily limit the site answers with errors until the next day; phones go on with their own copy and send their edits later. Nothing is charged on the free plan.

## Tests
```sh
npm test                          # unit tests, and random stories of phones (test/unit/sync-model.test.mjs: SEED, STORIES)
test/api.sh                       # the server: every route, sign-in, trips kept apart, import, the connector, the demo
test/local.sh                     # the app in a real browser
test/local.sh e2e drawer          # only these
TEST_JOBS=3 test/local.sh         # three at a time; what fails runs once more, alone
TEST_BROWSER=webkit test/local.sh webkit    # the main flows in Safari's engine
```
They start their own server, keep its data in a temporary folder, and stop only what they started. Browsers, once:
`npx playwright install chromium webkit`. Each test makes its own copy of an invented trip (`test/fixtures/sample.mjs`), and none asks the real map or search service.
A new file in `test/` or `test/api/` is a test from the moment it exists (`test/list.mjs`). `drawer` makes gestures that have a speed, and can fail on a busy computer.

| Setting | For | What |
|---|---|---|
| `TEST_PORT` | both | The server's port, normally 8788. The one above it by 1,000 is used too |
| `SKIP_BUILD=1` | both | Use `dist/` as it is |
| `TEST_RESULTS=<folder>` | both | Keep the server's log when something fails; from the app's tests also a picture and a log of every open page |
| `TEST_JOBS` | `test/local.sh` | How many run at a time |
| `TEST_BROWSER=webkit` | `test/local.sh webkit` | Safari's engine |
| `PLAYWRIGHT_BROWSERS_PATH` | `test/local.sh` | Where the browsers are, if not in the usual place |
| `SHOTS=<folder>`, `ONLY` | the `shots` tests | Where the pictures go, and which to take |
| `BASE`, `SETUP_SECRET`, `CODE_FILE` | a site that is online | Its address, and how to get in (below). `test/local.sh` and `test/api.sh` set the first two themselves |

**On GitHub** (`.github/workflows/ci.yml`), in the project's own repositories: every push to `main` or a `ci/` branch, and every pull request. The tests run in three parts side by
side, divided by `test/list.mjs`; WebKit is one of them. When something fails, its pictures and logs are under Artifacts on the run's page for a week (`failed-<part>-<attempt>`, for example `failed-1-1`).
A failed test is not tried again by itself: a check that passes only sometimes has found something, in the app or in the test. Usual causes in a test are looking once instead of
until it is so (`until`, `d.has`, `d.says`), and looking for a message that has gone again (`d.toasted` remembers them).

**A site that is online:** `BASE=https://<site> CODE_FILE=<file> node test/trip-config.mjs` changes nothing and is light. The file holds a code from **People → Add a phone** (10 minutes, once).

**A deployed copy for testing only** (another name, its own secret, never one with a real trip): `BASE=https://… SETUP_SECRET=… node test/cloud/<name>.mjs`. Each run ends the host's older
passkeys there and leaves its trips. `browsers`: passkeys in Chromium and cookies in WebKit over https. `live`: sockets after a long silence, many phones at once. `import`: times an
import (`big-trip.mjs` makes an invented one). `app`: the whole journey of a group. `load`: how long a trip takes to open, and what it costs. `map`: the real map and one real search, with `REAL_MAP=1`.
Around a deploy, with `DEPLOY=<command that deploys>`: `update` (what the trips hold, sign-ins, passkeys, an open socket), `old-phones` and `new-version` (phones that have the older version open) and
`rollout` (the first minutes). With `TRIP=<address>` they use a trip that is there already, because each import writes about 950 rows. How to run each one is at the top of its file.

| Test | Checks |
|---|---|
| `new-trip` | An empty trip set up only through the connector: settings, a language, a place. Then the nature template, place fields, a dated stay and the topo map. |
| `pins` | The first look: every pin on the free part of the map (small city, road trip, one place; phones and a laptop), and a message never over a form. |
| `home` | The home screen for a stranger, a friend and the host; making, copying, archiving, deleting and bringing back a trip; export, import and the import key. |
| `address`, `passkeys` | Readable addresses and what a stranger sees; owners' passkeys with a virtual authenticator. |
| `access` | Access that changes under open screens: a role given or taken away, a second press on *Join*, one of two tabs signed out, waiting edits of someone who was removed and came back. |
| `place` | The list and a place's page: one status on a card, done places folded, want marks, a link to one place, Undo, photo credits, opening hours; what someone alone on a trip does not see. `shots-place` takes pictures of them. |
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
| `keyboard` | The drawer's handle, the focus when a screen opens and closes, Escape, choosing a point, less motion, the rows of the settings, and a wide road trip on a saved map with no connection. |
| `pinch`, `drawer` | Map gestures (the map stays under the fingers at every step; how smooth it is without the drawn map) and the drawer on a slow phone. |
| `categories`, `action-cat`, `ratings` | Categories, sub-categories, quick filters, ratings and crowds. |
| `locate`, `stays-lang` | "Where am I", stays and homes, languages. |
| `owners` | Two owners change the settings at once; a draft outlives a new version of the app; making room; cancelling an import; odd history rows. |
| `screens`, `walk` | What closes what: the phone's Back over questions, lists and steps inside a screen, text that is not saved, answers that come after their screen was left. `walk` goes through the app at random (`SEED`, `STEPS`). |
| `form-edges`, `settings-edges` | The place form and the settings when something is slow, wrong or changed underneath: numbers and links that can't be saved, photos chosen twice, another language, categories and fields that are gone. |
| `map-states`, `late-answers` | The map, the phone's position and "Meet here" in the moments between: midnight, a check-in day, an area set late, a rough position, an answer after the person has gone on. |
| `people`, `admin` | Access, links, devices, roles, every screen of the settings, two people changing one setting. |
| `photo-blob`, `meet` | Photos are served as images; "Meet here". |
| `templates` | Templates, the category editor, place fields and field filters, dated stays, the topo switch. |
| `edit` | Two phones edit one place: a save sends only what was changed in the form. The day, time and booking reference of a place. |
| `add` | Adding a place by search, link, "Here" or "Drop pin", also offline; drafts; stay dates; importing a file and undoing it. |
| `assistants` | What assistants may do: the owner's switches, and an app that doesn't speak of assistants until one is connected. |
| `sync` | Failed catch-ups retried, refused edits listed under "Not saved", unsent edits across tabs, sign-out, another person, and a trip that was deleted and brought back. |

`perf`, `latency` and `shots` are measurements and pictures, run only by name: `test/local.sh shots` writes pictures of every screen to
`test/shots/`, `shots-home` those of the home screen and the settings, and `shots-map` those of a map with 1,000 places, the drawer by keyboard and a road trip without a
connection.
