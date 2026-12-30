# Inside the app

How the React app in `web/src/` keeps, sends and shows a trip, and the names in it that you can't guess. The overview of
all parts is [ARCHITECTURE.md](ARCHITECTURE.md).

**On this page:** [From an edit to the server](#from-an-edit-to-the-server) · [What a phone keeps](#what-a-phone-keeps)
· [Values outside the store](#values-outside-the-store) · [Messages between parts](#messages-between-parts) · [The page
address](#the-page-address) · [For the tests](#for-the-tests) · [The map and the search](#the-map-and-the-search) · [The
service worker](#the-service-worker)

## From an edit to the server
1. A screen calls `db.patchPlace(…)` or a function like it (`web/src/data/edits.ts`).
2. The edit is shown at once, and saved in the **outbox** (`web/src/data/outbox.ts`), with a random id (`x-op-id`) and
   the id of the person who made it. An edit is never sent under someone else's name.
3. `flush()` (`web/src/data/send.ts`) sends the edits one after another, in the order they were made. Several patches to
   one document become one while they wait. A request that has started is never changed again.
4. Saved: the document it became is kept on the phone (`persistDoc` in `sync.ts`, a `doc:…` record beside the saved
   copy), other tabs are told of it, and only then the edit leaves the outbox. So at every moment the screen and the
   next start have the edit from one of the two. If later edits of the same guarded text wait, they get the new version
   as their base. Otherwise a person's own first edit would refuse their second.
5. No connection, or an error that says nothing about the edit: it stays and is sent later. It also stays while an
   import runs, and until an owner has used the passkey (`held` in `send.ts`).
6. Refused: it goes to the list **Not saved** with its text, and the person can send it again or throw it away. After a
   conflict, both texts are shown, and both notes of a place can be kept. Only the text is refused then: whatever else
   the edit changed takes its place in the queue, as an edit of its own (`reject` in `outbox/queue.ts`). After a 403 the app first asks what this person may do now. If it is allowed by then
   (a role or an archived trip changed while the request was on its way), the edit is sent once more, and only the
   second refusal is believed.

- `x-base-version: 0` tells the server: someone changed this text after the person began to write. (In the outbox that
  is `CHANGED`, because 0 is also the trip info that nobody has written yet.) See
  [conflicts](CONTRACTS.md#two-people-change-the-same-text).
- Undoing a delete that is on its way waits in the outbox too (kind `restore`). It looks for the delete in the history
  and restores the version before it. So it also works after a restart of the app.
- Every read and write of the outbox holds a Web Lock, because two tabs, or a tab and the installed app, share it.
- An import from a file gives its places the ids `imp-<import>-<n>-<how many>`. So an owner can undo it on any phone,
  and sees when a part is missing.

## What a phone keeps
Many trips share one address, so everything has the trip's id in its name. An edit of one trip must never be sent to
another.

**IndexedDB**

| Name | Holds | Code |
|---|---|---|
| `tm-<id>` | The copy of the trip: the records `copy` (documents, `seq`, `epoch`), `epoch` (that of `copy`, once more), `doc:…` (single documents that changed since `copy` was written) and `me` (who is signed in) | `web/src/data/copy.ts`, `web/src/data/sync.ts` |
| `tm-edits-<id>` | Edits: `op:…` wait to be sent, `no:…` were refused | `web/src/data/outbox.ts` |
| `tm-gone` | Deleted trips with edits that still wait here, and since when | `web/src/data/deleted-trips.ts` |

A tab lets go of a database that is being deleted, and opens it again when it is needed (`web/src/data/idb.ts`).
Otherwise one tab with a deleted trip open would block every other page that asks for it.

The name `tm-edits-<id>` is also the name of the channel between tabs, and with `.edit` and `.send` that of the locks.
Every open tab also holds a lock `.tab.<its own id>`, so that another tab leaves its notes (below) alone.

The lock `tm-map-save` has no trip in its name on purpose: this phone saves one map at a time, for whatever trip or tab,
because the limit of 4 requests at once to the map's host is for all of them together.

**Caches**

| Name | Holds | Code |
|---|---|---|
| `tm-media-<id>` | The trip's photos. Also a lock: one tab at a time fetches them | `web/src/data/media.ts`, `web/sw.template.js` |
| `tm-map-<id>` | The map saved for offline use, under `/__map/…`, and a note of what it is, `/__map/saved` | `web/src/map/mapFiles.ts` |
| `tm-shell-<version>` | The app itself | `web/sw.template.js` |
| `tm-lang` | The ready-made texts of the person's language | `web/src/i18n/packs.ts` |

**localStorage, for one trip:** `tm.<id>.<key>`, read and written with `local` in `web/src/data/here.ts`

| Key | Holds |
|---|---|
| `lang`, `langChosen` | The person's language here; whether they chose it here |
| `langOwed` | Who chose which language here, until the server has it |
| `dict.<lang>` | The texts of that language, for a quick start |
| `sort`, `hideClaude` | How the list is sorted; whether an assistant's suggestions are hidden |
| `secSeen`, `invited`, `nowhere`, `start` | What was shown or done already: the newest sign-in seen, a group link made, a trip made without a destination, the first steps of a new trip |
| `shift` | By how many days the trip's start was moved and its planned days and stays not yet: the offer to move them (`web/src/ui/admin/Trip.tsx`) |
| `assistant` | Whether an assistant is connected |
| `session` | The device session signed in here. A tab that hears late that its own has ended sees by it that another tab has signed in since, and leaves the stored trip alone |
| `offline`, `cellularOk`, `nophoto` | Photos were saved once; saving them on mobile data is allowed; photos the server doesn't have |
| `offlineOff` | The offer to save the map was closed |
| `locOn` | "Where am I" was on |
| `looked`, `seen` | For *What's new*: the time of the newest change this person has looked at, and the comments they have seen (`web/src/lib/news.ts`). Before the first visit there is none, and nothing counts as new |
| `rights` | The role for which "what you may do here" was read and closed |
| `comment.<place>` | A comment that was typed and not sent |
| `drafts` | What was typed in the place form and not saved, by person and place. Only the person who wrote it gets it back. At most 8 each, for 30 days |
| `copy`, `card` | Which trip this one is being copied from; what the home page shows of it |

**localStorage, for a moment** (`web/src/data/outbox/journal.ts`)**:** `tm-edits-<id>:<time>-…`, a new edit until it is stored in the database of the same
name. The database needs a moment, and an app closed in that moment would lose the edit. `tm-edits-<id>:0-…` holds what
the database refuses to write, for as long as it does. What is left is queued at the next start (`recover` in
`web/src/data/outbox/queue.ts`).

**localStorage, for the whole phone:** `tm.trips` (the addresses of the known trips), `tm.wiping` (deleted trips whose
copy is not all removed yet: the next start goes on), `tm.place` (a place whose link was opened before signing in; one
day), `tm.home` (whether the site's host is signed in here, and the list of trips they saw: what the home page draws
first, `web/src/ui/home/remembered.ts`; signing out as the host removes it), `pt.chosenLang` (the language the person chose here last, for pages without a trip and for trips where they never chose one; before there is one the pages follow the browser, or `pt.lang` of an older version), `tm.hint` ("How it works" was closed), `tm.left` (the last sign-in that the person ended here: the trip's other tabs then don't say that somebody removed them). **sessionStorage:** `tm.leftTrip` (the name of the trip just signed out of, which the home page says once), `tm.starts` (how often the page loaded
itself again because the app didn't start, `static/start.js`), `tm.reloaded` (the page was loaded again after a missing
file, so not a second time), `tm-new` (the form of a new trip), `tm-making` (the id of the request that makes one), `tm-passkey-later` (the trips where an owner said "not now" to the passkey).

**When it goes.** Signing out, or a deleted trip (410), removes everything of the trip, also its name and drafts, **but
not edits that were not sent**, because they are nowhere else. Those of a deleted trip go after 37 days: 30 in which it
can come back, and a week because this phone may hear of it late. The browser keeps no photos of its own (`no-store`).

`tm` is the prefix for new names. `pt` is that of an earlier version. It stays where phones have it already, and in the
names of events.

**The first picture.** A trip that was open here before is drawn when its copy is read (`showTrip` in
`web/src/main.tsx`), so that it shows once. At `/` someone with one trip under way, or only one that isn’t over, gets that trip without a stop, and the others
see what `tm.home` and `tm.trips` say until the server has answered. What isn't known yet is a quiet page, never one that
says "none". The server leaves the words for strangers out when the browser carries a sign-in cookie.

**At the start** the outbox is read before the saved copy: an edit that another tab saves in that moment is then in one
of the two. A document that another tab has told of meanwhile is not replaced by an older one from the copy. Tabs tell each other the
`epoch` too: one that hasn't heard that the trip was replaced fetches everything before it saves its copy again. Neither is
waited for longer than three seconds (`inTime` in `sync.ts`), because a tab that sleeps can hold the lock or the
database. What comes later is still used.

## Values outside the store
The state is in one Zustand store, `useApp` in `web/src/data/store.ts`. A few values are plain variables instead,
because functions that are not components read them, for each pin and row:

| Value | Where | Changed by |
|---|---|---|
| `HERE` (which trip this page is) | `web/src/data/here.ts` | `findTrip`, once, before the first render |
| `TRIP` (the settings) | `web/src/lib/trip.ts` | `setTrip` |
| `CATS`, `SUBS`, `FIELDS`, `QUICK`, `TRIP_IDEAS` | `web/src/lib/places.ts` | `setCategories` |
| `HOME` (your stay) | `web/src/lib/distance.ts` | `setHome` |
| `PHONE` (where the phone is) | `web/src/lib/distance.ts` | `web/src/lib/locate.ts` |
| the texts of the language | `web/src/i18n/index.ts` | `setLang`, `dictChanged` |

**React doesn't see such a change.** The code that makes it must change something in the store right after it, so that
the screen is drawn again: `publish()` in `web/src/data/publish.ts` sets new `places` and `trip`, a new home sets
`homeId`, a language sets `dictTick`, and the phone's position sets `from` in `useLoc`. So a component that shows one of
these values must also use the matching one from the store (for texts: `useT()` or `useLangKey()`).

## Messages between parts
`static/start.js`, which the page loads before the app, listens to two events of `web/src/main.tsx`: `tm:started`, and
`tm:failed` when a part of the app didn't come. It then loads the page again. In a browser that is too old for the app it
says so instead, and sets `window.tmTooOld`: then `main.tsx` does not start.

Four events on `window` reach the map from screens that don't know it. `web/src/map/useMapMoves.ts` listens to them, and
`web/src/map/MapFoot.tsx` to `map:offline`.

| Event | Sent by | The map |
|---|---|---|
| `map:home` | "Where I stay" in `web/src/ui/list/TripMenu.tsx`, when there is no stay to open and this person can't add one | goes to where distances start |
| `map:fly` with `{lat, lng}` | "Show on map" in `web/src/ui/MeetView.tsx` | goes there |
| `map:all` | `web/src/map/FurtherAway.tsx`, about places outside the picture | shows all of them |
| `map:offline` | "Offline map" in `web/src/ui/list/TripMenu.tsx` | opens the panel for saving the map |

## The page address
| Address | Opens |
|---|---|
| `/<slug>/` | The trip |
| `/<slug>/#place/<id>` | One place (`web/src/lib/placelink.ts`) |
| `/<slug>/#settings`, `#people`, `#history` | These screens, for an owner (`web/src/App.tsx`) |
| `/#trips`, `#new`, `#import`, `#copy/<id>`, `#join`, `#join/<id>`, `#open/<id>`, `#host`, `#about` | The parts of the home page (`web/src/ui/home/Home.tsx`) |
| `/#host/trips`, `#host/trip/<id>`, `#host/log`, `#host/access` | The host's pages behind **Admin** (`web/src/ui/home/Admin.tsx`) |

**The back button.** While a screen other than the list is open, or the menu, the search or the filters over the list
(`inside` in `web/src/data/store.ts`), there is one more entry in the browser's history, with `history.state.pt = 1`.
The phone's back button takes it away, and the app closes what is on top. See `useBackButton` in `web/src/App.tsx`.
Something that opens over a screen, or a step inside one, closes first when it says so with `useBackStep`
(`web/src/lib/nav.ts`); every `Dialog` does. The app's other entries have `pt = 0`; one without a mark comes from a link
to a place opened in this page, and is not a step back.

**What was typed.** A place's form is kept as a draft. A screen whose text is kept nowhere (the settings, the trip info,
the note of a meeting point) says so with `useAsks` (`web/src/lib/unsaved.ts`). Every way out of it goes through the
store's actions (`leave` there), which then ask "Leave without saving?" first. So don't set `view` from a component that
can be reached from another screen.

## For the tests
The map puts these on `window`: `__map` (the Leaflet map), `__gl` (the MapLibre one), `__pinPts()` (which pins are
drawn, and where) and `__mapCenter`. Only tests use them, with one exception: `__map` is also used by
`web/src/ui/add/DropPin.tsx` and `web/src/lib/focus.ts`, for choosing a point on the map (a new place, or where to meet). `__toasts` is made by
`test/helpers.mjs` and holds the messages that were shown.

## The map and the search
| For | Look at |
|---|---|
| The map's source, and its styles in light, dark and outdoors | `web/src/map/source.ts`, `web/src/map/provider.ts` |
| Saving the map: which area, how much, the rules of the host | `web/src/map/offlinePlan.ts` (which tiles) and `web/src/map/offlineSave.ts` (fetching them); beside them `tileLetters.ts` (which letters the names of a tile need), `savedMapState.ts` (what is saved now), `OfflinePanel.tsx` and `MapFoot.tsx` (the panel and its button). The limits are `OFFLINE` in `lib/geo.ts` |
| Where a tile comes from: the saved copy or the host (`tm://`) | `web/src/map/base.ts` |
| Searching a place by name | `web/src/lib/geocode.ts`. It asks only when the person presses search (or “Add … as a new place”, which searches for that name), never while they type, because the service is free and shared |

The page's security policy allows only the hosts named in `lib/geo.ts`.

## The service worker
`web/sw.template.js`, for the home page and all trips. It answers a page address from the saved app, so that the app
opens without a connection. It never does that for `/join/…`, `/setup`, `/mcp…`, `/t/…` and `/api/…`: those answers must
come from the server. Each build has its own version, and the one before is kept for tabs that still use it. It is
installed only when the page and all files are of its own version: in the seconds of a deploy they come from two
versions in turns, and a mix that is kept would not start any more. The browser tries again at the next visit.

On a phone's first visit to a trip it is installed when the map stands, or after 15 seconds
(`web/src/data/later.ts`): before that it would hold up what the person is looking at.

A page changes over to a new version only when it is in the background, never in front of someone, and not while something is open or running that would
be lost: a form, a save of the map, an import (`reloadWouldLoseWork` in `web/src/lib/editing.ts`).
