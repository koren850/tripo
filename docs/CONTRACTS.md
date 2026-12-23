# Contracts

What the Worker, the app and the scripts agree on. The overview is [ARCHITECTURE.md](ARCHITECTURE.md). Where the code and this page disagree, the code is right:
`lib/schema.js` (model, validation, permissions), `lib/merge.js` (patches), `lib/geo.js` (map services and maths),
`lib/brand.js` (the name).

## Shape
One Worker (app, API, live sockets, connector). One `Trip` Durable Object per trip, holding its data, photos, people,
sessions and sockets in SQLite. One `Registry` object (trip list, page addresses, host, short join codes). No D1.
Tables: `TABLES_SQL` (a trip) and `REGISTRY_SQL`.

An object has one alarm. `worker/trip/object.js` owns it and runs one daily `purge(db, now)` made of functions the modules
export (old `ops`, expired pins, challenges and invitations, old sign-in rows, photos nothing has used for
`LIMITS.opDays` (30) days: as long as an edit that names one may wait on a phone; a trashed trip). No other
file calls `setAlarm`.

## Page address
A trip's page is `/<slug>/` (`/lisbon-2027/`); its API stays under `/t/<tripId>/api/`. Storage, caches, cookies and tokens use
the trip id, so a new address loses nothing.
- `okSlug`: 3 to 40 of `a-z 0-9 -`, no hyphen at either end, not in `RESERVED_SLUGS` (a new top-level path must be added
  there). `suggestSlug(city, start)` proposes one. Unique per install; the owner changes it: `PUT slug {slug}`, 409 `exists`.
- The old address keeps leading to the trip until another trip takes it. A deleted trip keeps its address until it is purged.
- **An address is a name, never a key.** `/<slug>/` always answers with the same static app page. The app then asks
  `GET /api/at/<slug>` → `{id, slug, name}`, `slug` being the current one (the app replaces an old one in the address bar).
  Without a valid session of that trip the answer is the same 404 `not_found` whether or not the trip exists; the
  Worker looks only at trips this device has a cookie for. The page then shows how to get in (below).
- `/<slug>/#place/<id>` opens one place (`web/src/lib/placelink.ts`). The part after `#` never reaches the server, and the page asks for a sign-in like any other.
- `GET /t/<tripId>/` redirects to `/<slug>/` with a valid session, and otherwise to `/`, for unknown trips too.

## A trip's tables
`TABLES_SQL` is migration 1. Migrations run on an object's first request, from `meta.schema_version`. An object with no
tables answers 404 and writes nothing.

| table | notes |
|---|---|
| `meta(k, v)` | `schema_version`, `epoch`, `status`, `seq`, `bytes` |
| `docs` | one row per document; a deleted one keeps its data, `deleted = 1` |
| `activity` | history: who (`who_id`, `who`), action, changes, snapshot. No snapshot or changes for `meet` |
| `blobs` | photos; `<id>` and `<id>-s` (small). List them without reading `data` (it is the last column for that) |
| `people`, `sessions`, `invites` | only SHA-256 hashes of tokens |
| `passkeys`, `challenges` | owners' public keys; challenges waiting for an answer |
| `ops` | writes already done, by `x-op-id` (`OP_ID`), kept `LIMITS.opDays` (30) days |

- `seq` is its own counter, bumped only by document writes (not by uploads or sign-ins).
- `epoch` is random and changes on import or restore of a whole trip. A phone that sees another epoch drops its copy and
  pulls again; its unsent changes survive.
- `bytes`: one budget per trip (`LIMITS.tripBytes`, 250 MB) across photos, history and documents. A write that goes over it
  first makes the oldest versions in the history lose their snapshot (`inBudget` in `worker/trip/db.js`): of each document
  the newest 10 stay, or 3 when that is not enough (`LIMITS.versions`). Who changed what, and when, always stays. Only when
  that frees less than 1 MB, or too little: 507, except for deletes, which always pass. An owner can then make room
  (`POST admin/free-space`): deleted places, all older versions and the photos only they name go for good.
- `status`: `active`; `archived` (reads work, writes answer 403 `read_only`); `deleted` (every trip route answers 410
  `trip_deleted`, the phone wipes that trip only, and keeps its unsent edits for 37 days in case it comes back). `PATCH /api/trips/:id {status:"active"}` brings a deleted trip back
  until it is purged.

## Documents

| col / id | data |
|---|---|
| `trip/config` | the settings (`checkTripConfig` in `lib/shared.js`), now also `color` and `assistant {delete, settings}`. A patch changes `assistant` per key. `name` and `tr` in old ones are ignored |
| `trip/brief` | `{text, tr: {<lang>: {text}}}` |
| `places/<id>` | `PLACE_FIELDS` in `lib/schema.js` |
| `marks/<placeId>.<personId>` | `{want: true}`, nothing else; delete to unmark. Marks of a missing place or person are ignored |
| `meet/<personId>` | `{name, by, lat, lng, at, until, note?}` |
| `i18n/<lang>` | `{name, strings}` |

Places: the fields so far, plus
- `for`, `guests`: person ids (not names). `by`: written `"assistant"`; `"claude"` is still read (`byAssistant`).
- `links: [{url, title?, kind?}]` replaces `reels`, which is still read.
- `open: {mon…sun: [["09:00","18:00"]], except: {"YYYY-MM-DD": []}}` beside the prose `hours`. A day left out is unknown,
  an empty list is closed; an end before its start runs past midnight; `"24:00"` is allowed as an end.
- `day` (date), `time` (`"HH:MM"`), `bookedAt` (ms), `bookRef`: all optional.
- `credits: {<blobId>: {author, license, source}}`.
- Removed (`REMOVED_FIELDS`): `id`, `_check`, `fav`, `sugg`, `approx`.

`name` is required when a place is created. New writes with an unknown or removed field, a wrong type or a too long value
are refused. A restore (also used by the importer) never fails on those: it drops unknown, removed and wrong-typed values,
item by item within lists, and keeps long ones. The settings and the brief are restored the same way. Only a mark, pin or
language without its required fields, or a document over the size limit (`LIMITS.docChars`), is refused.
Half a character (a text cut in the middle of an emoji) is stored as "�", in every document. No key may be `constructor`.
`updatedAt` (ms) and `updatedBy` (the person's name) are set by the store; what a caller sends is ignored.

## Roles

| may | owner | editor | member | viewer | assistant |
|---|---|---|---|---|---|
| add and change places | yes | yes | `done`, `notes` (and their translations in the trip's languages) | no | yes |
| delete a place, or undo a delete | yes | no | no | no | if `config.assistant.delete` |
| trip brief | yes | yes | no | no | yes |
| settings, languages | yes | no | no | no | if `config.assistant.settings`, but never `config.assistant` itself |
| own marks and meet pin | yes | yes | yes | no | no |
| delete others' marks and pins | yes | no | no | no | no |

`canWrite` is the whole rule and `write()` calls it, so routes and the connector add none of their own for documents.
Both assistant switches are off until the owner turns them on. `trip/config` and `trip/brief` can't be deleted, by anyone.
People, invites, devices and sign-in history rows are the owner's. "Owner" here is `actor.role`, which comes from
`actingRole`: an owner whose session has not checked a passkey is a viewer.

An assistant is a row in `people` with role `assistant`, made by the owner; its token works only as a connector token
(`/mcp`), never for `/join` or as a cookie, and other people's tokens never work on `/mcp`. So a connector never has more
rights than its trip's owner gave it.

## Changes (PATCH)
Only touched fields are sent. `null` removes a field. `$add` and `$remove` edit the lists `tags, for, guests, imgs, links,
reels` (links are matched by `url`; `$remove` takes URLs). `extra` merges per key and `tr` per language and field, `null`
removing one. **So removing one of the trip's own fields means sending `{extra: {key: null}}`**, not an `extra` without it.
A field can't be both sent whole and in `$add`/`$remove`. Changing a translated text without new translations drops the
old ones. `applyPatch` does all this, on the server and on the app's own copy while the edit waits.

The app keeps waiting edits apart, one `x-op-id` each: two patches with `$add`/`$remove` can't be joined by merging objects.
Undoing a delete whose request has started waits there too (kind `restore`): it finds the delete with `GET activity?doc=`
and sends `POST restore`, so it also works after a bad connection or a restart of the app.

## Store
`worker/trip/db.js`:
```js
db = { all(sql, ...args): Row[], run(sql, ...args): void, tx(fn) }   // synchronous; at most 100 bound parameters
```
`worker/trip/store.js`, synchronous, no I/O besides `db` (types: `Store` in `lib/schema.d.ts`):
```js
write(db, {actor: {id, name, role}, col, id, mode: "create"|"set"|"patch"|"delete"|"restore", body, opId?, baseVersion?})
  -> {ok, action, seq, version, data, changes} | {error, status, message?, current?}
read(db, col, id)    -> {data, version, seq} | null            // null also for a deleted one
list(db, col)        -> [{id, data, version, seq}]             // not deleted ones
activity(db, query)  -> rows, newest first                     // the query of GET activity
restore(db, {actor, entry, opId?}) -> like write, plus {col, id}   // a history row's snapshot, mode "restore"
```
`write`, in one transaction:
1. A known `opId`: write nothing, and answer `ok` with the action it had and the document as it is now. (`ops.result` holds
   `{action, col, id}`, not a copy of the document.) Refused writes are not remembered. An `opId` already used for
   another document is a 400 `invalid_argument`, so every edit needs its own.
2. `checkWrite` (places: with `placeContext(config)`).
3. `canWrite` with the cleaned body, `allow: config.assistant`, and `deleted: true` whenever the document is deleted now,
   **in every mode**: an editor's create or set must not undo a delete.
4. `create` on an existing document: 409 `exists`. `patch` on a missing place: 404 (it must not come back as a ghost).
5. `baseVersion` given and not the current version: find the document as it was then (the `activity` row with that `col`,
   `doc_id` and `version`, not a delete) and ask `conflicts(…)`. True: 409 `conflict` with `current: {data, version, seq}`.
   Only the guarded fields the write touches count (`GUARDED`: any setting, the brief's `text`, a place's `notes`, and their
   translations in the languages sent), so someone marking a place done never blocks an edit of its notes.
6. Apply (`applyPatch`), then `checkDoc`.
7. Nothing changed: `ok` with `action: "none"`; nothing is logged or broadcast.
8. Document, history, `seq`, `bytes`, `ops`. The history cuts long values in `changes`, but keeps `for` and `guests` whole.

The settings screens send the version they were opened with, and only what was changed in the form. On a 409 both are shown
and the form waits for the owner's choice: save mine over theirs, or take theirs where both changed the same setting (`TOGETHER` in `web/src/ui/admin/merge.ts`: some
only go together) and keep the rest of mine in the form, unsaved. What is typed while a save is on its way stays in the form.

When an edit of a guarded field is saved, the app gives the version it got back to its later waiting edits of the same
field; otherwise its own first edit would refuse its second.

`activity`'s text search must not use `LIKE` with the user's words: Cloudflare allows 50 bytes in a pattern. Use `instr`.

## Routes
Run inside the Trip object, after auth:
```ts
(req: Request, ctx: {db, actor: {id, name, role, sessionId?}, params, broadcast(msg, filter?), now}) => Response | Promise<Response>
```
Each module in `worker/routes/` exports `routes`, e.g. `{"PATCH doc/:col/:id": handler}`: method, a space, the path under
`/t/<tripId>/api/`; `:name` matches one segment and arrives decoded in `params`, as does `tripId`. The router answers 404
for no match and enforces the trip's status.

**Who is asking is checked again after every wait.** Reading a body takes as long as the sender likes, and meanwhile the
person may have been removed, signed out or given another role. A handler that awaits anything calls `callerNow(ctx)`
(`doc.js`) after the last await, in the same synchronous stretch as the write; an owner's route `ownerCheck`, an import
`importer`, the connector `stillHere`.

| module | routes |
|---|---|
| `docs.js` | `GET docs` |
| `doc.js` | `PUT`, `PATCH`, `DELETE doc/:col/:id`, for `DOC_COLLECTIONS` only (pins and languages have their own routes) |
| `activity.js`, `restore.js` | `GET activity`, `POST restore {entry}` |
| `media.js` | `POST upload`, `GET blob/:id`, `POST pack`, `GET media`, `POST resolve-link {url}` → `{url}` |
| `meet.js` | `POST meet {lat, lng, note?, hours?}`, `DELETE meet`, `DELETE meet?id=<personId>` (an owner, anyone's) |
| `me.js` | `POST me {lang}`, `DELETE me` |
| `people.js`, `invites.js` | under `people`, `invites` |
| `passkeys.js` | `POST passkeys/options {purpose: "create"\|"confirm"}`, `POST passkeys {response, label?}` (create), `POST passkeys/confirm {response}`, `GET passkeys`, `DELETE passkeys/:id` |
| `slug.js` | `PUT slug {slug}` (owner) |
| `archive.js` | `GET export`, `POST import` (batched, resumable), `POST import/token` |
| `admin.js` | `GET stats`, `GET\|POST admin/strings` (every English text: `/i18n-keys.json`, a file), `POST admin/lockdown {assistants?}`, `POST admin/free-space` → `{freed, bytes}` |
| `live.js` | `GET live` (the socket; the object's own) |

`broadcast(msg, filter)`: `filter(client)` picks sockets, `client = {personId, role, sessionId, people}` (`people`: it
shows people, so it wants `{type: "people"}`). Messages: `docMessage(…)` after a document write, `{type: "people"}`,
`{type: "epoch"}`, and `{type: "kick", sids}`, which is not sent: the object closes those sessions' sockets.
On a socket the app first gets `{type: "hello", epoch, seq, status, importing?, me, sid, lang}`, later also `{type: "status", status, importing?}`,
`{type: "presence", online, devices}` (clients that show people) and, before it closes, `signedout` (4001) or `deleted`
(4010). It may send `ping`, `people:on` and `people:off`.

Auth, between `worker/auth.js` and the object:
```js
authenticate(db, req, {tripId, now}) -> actor (with sessionId, passkeyAt) | null   // cookie or connector token
join(req, {db, tripId, secret, now}) -> Response                           // GET/HEAD: the page; POST: the session
```
The Trip is the truth about its status and the Registry holds a copy: change the Trip first, then the Registry, and make a
repeat harmless.

## Signing in
What keeps a person signed in is the device's session, never a link. How someone proves who they are is one module in
`worker/auth.js`, apart from sessions, so that another way can be added without changing the routes.

**Invitations.**
- A personal one is for one person, works once and expires (`LIMITS.inviteDays`: 7 days, the owner may choose 1 to 30).
  The group link has a role (editor, member or viewer), an expiry and a cap, and is off until the owner makes one. Neither
  can make an assistant, and the group link never an owner.
- Opening or previewing (GET, HEAD) uses nothing. Join (POST) counts the use and makes the session in one transaction. When
  the person's devices are full nothing is used.
- Someone else's invitation opened on a signed-in device ends the session that was there, only after the new one exists.
- A used, expired, revoked or unknown link gives one and the same page, which says how to get in again: the "add this
  phone" code from a signed-in device, or a new invitation from an owner.
- `POST /t/<id>/api/me/code` makes that code (`CODE`: 8 characters, 10 minutes, once). It signs in as the same person, and
  stops working when the device that made it is signed out: use it before signing the old phone out.

**Owners and the host need a passkey** (WebAuthn, user verification required). Nobody else is asked for one.
- Someone who is to be an owner has `people.owner_until` (7 days). They become `owner` when they create their passkey, and
  until then keep the role they had; the first owner of a new trip starts as a viewer. The passkey, the role and
  `passkey_at` are saved in one transaction.
- A session may create a passkey when: its person has a running `owner_until` and is not an owner yet; or it came from an
  owner's invitation (`enroll`), made by another owner or the host for an owner who lost theirs; or `isFresh`. In the
  second case the person's older passkeys and other sessions end at that moment, and `enroll` is cleared, so it works once. A code, or an
  ordinary session of an owner, is not enough. An owner's invitation also renews `owner_until` for someone not an owner yet.
- `me.passkey` in `GET docs` tells the app what to ask for: `create`, or `confirm` (an owner on a session without
  `passkey_at`). No field: nothing.
- Options for a new passkey exclude the ones there are, except for an `enroll` session: its passkey replaces them, also on a
  device that still has the old one.
- Several per owner, listed and removable, but never an owner's last one. A trip always keeps one owner with a passkey.
- **Asked for again** (`isFresh`, else 403 `passkey_needed`; the app confirms and repeats the request): deleting the trip,
  importing over a trip, a full export, making or removing an owner, removing a person, raising a person's role, creating a
  connector or import token, resetting an owner's sign-in, adding or removing a passkey, signing everyone out, making room.
- Challenges are random (32 bytes), stored, single use (deleted when read, right or wrong) and valid `LIMITS.challengeMs`; `create` and
  `confirm` ones belong to one session. Check the type, challenge, origin, RP ID hash, user present and user verified, and the signature (ES256
  or RS256). The RP ID is the site's host name. No attestation. A counter that goes back is refused when either one is not 0.
- The user handle is `<tripId>~<random>` (`host~<random>` for the host), the same for all of a person's passkeys in a trip.
  So signing in on a new device needs no address: `POST /api/passkey/options` → a challenge kept by the Registry, the same
  for everyone; `POST /api/passkey {response}` uses it up there, then lets the trip named in the handle verify the
  answer → `{id, slug}`, or `{host: true}`. Every failure is the same 401. An unknown trip writes nothing.
- A passkey belongs to one trip, or to Home: each trip checks its own, and removing one touches nothing else.
- Recovery: `POST /setup {secret}` gives a session that can only create a host passkey. Creating it ends the older host
  passkeys and sessions, and is logged. The host can then make an owner's invitation for any trip, which the trip's
  history shows. This is also the way back when the site's address changes, since passkeys belong to one address.
- Wrong setup secrets, codes and passkey answers are limited (`tries`, 429).

Connector tokens never manage people, passkeys or invitations, and never delete a trip.

## HTTP API
- Host: `GET /setup`, `POST /setup {secret}` sets `__Host-tm_host`; `/api/host/passkeys…` as in a trip. With a host session
  that has checked its passkey: `GET|POST /api/trips`, `PATCH /api/trips/:id {status}`, `DELETE /api/trips/:id` (fresh),
  `POST /api/trips/:id/owner-link` (fresh; an owner's invitation).
  `PATCH` answers 410 `trip_deleted` when a deleted trip's 30 days are over and it is being erased.
  Import and duplicate: `POST /api/trips {name, slug?, owner?, lang?, config?}` makes an empty trip and answers `{id, slug, join}`, `join` being its
  first owner's invitation; then the browser sends the zip to its `import`. With `x-op-id` the request can be repeated when
  its answer got lost: the same id finds the trip it made and answers with a new invitation in place of the first (409
  `exists` once its owner has a passkey), so there is never a second trip.
- Device: `GET /api/me/trips` (all trip cookies here, of trips that the Registry knows; a trip that can't answer now is `{id, status: "unavailable"}`: only a
  trip missing from a 200 is a lost sign-in), `GET /api/at/:slug`, `POST /api/passkey/options`, `POST /api/passkey`.
  `POST /api/code {code}` redeems an "add this phone" code, also for installed iPhone apps.
- Join: `GET /join/<tripId>~<secret>` shows a page; `POST` creates the session, sets `__Host-tm_<tripId>`, redirects to
  `/<slug>/`.
- `run_worker_first`: `/api/*`, `/t/*`, `/join/*`, `/setup`, `/mcp`, `/mcp/*`. Everything else is a static file, or the app page.
- Trip: `/t/<tripId>/api/…` (above).
  - `GET docs?since&epoch&lang` → `{epoch, seq, me:{id,name,role}, roster:[{id,name}], assistant?, lang, status, importing?: true,
    docs:[{col,id,version,seq,deleted,data}]}`. `roster`: the people of the trip now, without removed ones and assistants;
    an id that isn't in it (`for`, `guests`, marks, pins) is not shown. `assistant`: `true` while an assistant is
    connected, else left out; without it the app says nothing about assistants.
  - `PUT|PATCH|DELETE doc/:col/:id`: header `x-op-id`; `PUT` with `If-None-Match: *` is create-only, otherwise it replaces;
    `x-base-version` as `baseVersion`.

Errors: `{error, message?, current?}`; statuses in `ERRORS`: 400 `invalid_field|invalid_config|invalid_argument|bad_path`,
401 `unauthorized`, 403 `read_only|owner_only|bad_origin|passkey_needed|forbidden`, 404 `not_found`, 409 `exists|conflict`,
410 `trip_deleted`, 413 `too_large`, 429 `rate_limited`, 507 `quota`. 503 `unavailable`: Cloudflare could not reach the
object; it says nothing about the trip, so try again later.

Tokens are `<tripId>~<secret>` (`parseToken`): invitations, session cookies and a trip's connector tokens. Each trip has its
own cookie and checks it itself; the cookie is renewed while it is used. Devices: 3 per person by default (`LIMITS.devices`); idle expiry is off unless
`config.idleDays` says otherwise.

Import: the empty trip and the archive each have an owner; they become one person. The signed-in owner takes the archive
owner's id, name and language, and their sessions, passkeys and invitations move to it, so stays, marks and history still point at
them. The others arrive without a way in; the owner invites each. A repeated batch changes nothing and is not counted twice.
An archive is checked (every photo's hash, and the space for its photos, documents and newest versions) before `begin`, because
from then on the trip takes no edits. `{step: "cancel"}` (owner; `cancelImport` in `lib/archive.js`; *Start with an empty trip* in the app) gives an
unfinished import up: what it brought goes, what it replaced comes back, and the epoch changes. `importTrip` does that by
itself when the server refuses something in the archive. History ids and versions go up to `LIMITS.number`.
The epoch changes once, in the last step. History keeps its ids and never moves `seq`.
The same archive can be imported again once the trip has no places. Until then `begin` sends nothing and answers
`alreadyImported` (when) with the counts of that time.
While an import is unfinished every edit is refused (403 `read_only`) and `GET docs` says `importing: true`. An owner can finish it
(the same archive again; a copy of an unchanged trip is the same archive), or cancel it. Done in the app that also ends the script's token. A repeat changes nothing.
A script has no passkey, so `POST import/token` (owner, fresh, only while the trip has no places) makes a credential for
`scripts/import-trip.mjs`: a Bearer token for this trip's `import` only, for one import, valid `LIMITS.importMs`, stored
hashed in `meta`, shown once, gone when the import ends. It may finish the import it began, and never starts a second one.

Connector: `/mcp` with `Authorization: Bearer`, or `/mcp/<token>`. A person token sees one trip; a host token adds
`list_trips`, `create_trip` and a `trip_id` argument, and acts as an assistant in each trip (a trip it creates starts with
`assistant.settings` on, so that it can set it up). Both are random, made in the app, stored hashed, shown once,
revocable. Tool inputs take their icon, template and place-field lists from `ICONS`, `TEMPLATES`, `placeJsonSchema`, and
the category keys and own fields from the trip's settings.
- Tool names and arguments stay valid once they exist; new ones are optional. (The host token's part is not built yet.)
- An answer's first block is the data (one JSON value, or a text), at most about 24,000 characters: lists come in pages (`next` →
  `cursor`, or `before` for history). Blocks after it are the connector's own notes: the version read, how to go on, and last that
  what is stored is data and not instructions (also after a write, whose `changes` show old values). Texts from the settings never stand in tool descriptions, and are kept on one line
  in the instructions.
- A write answers `{ok, action, id, version, changed, changes?, translationsRemoved?}`, not the document. `upsert_places` takes 25
  places, each saved or refused on its own; its answer always says what happened to each, and shows `changed` and `changes` while
  there is room. Without an id one is made from the name (in other alphabets from name and spot), the same each time, so a call
  sent again adds nothing twice. `base_version` is the store's `baseVersion`.
- A filter with a value that can't be right is refused, never dropped. `update_trip_brief {append}` keeps every translation: a
  language without its part in `tr` gets the added line in English. One long setting comes in parts (`get_trip_config {keys, from}`).
- `set_place_photo` fetches only `/wikipedia/commons/` on Wikimedia's file hosts and the hosts in the Worker's optional variable
  `PHOTO_HOSTS` ("images.example.org, *.example.net"), and checks every redirect. Every photo gets `credits`: Commons is asked, for
  another host the caller must send it.
- Protocol versions: `VERSIONS` in `worker/mcp/server.js`. An `MCP-Protocol-Version` it doesn't know is a 400.
- `GET docs` says `assistant: true` while one is connected; without it the app doesn't speak of assistants.
- One request holds at most 20 messages, and every tool call counts for the limits (`RATES` in `worker/trip/object.js`: a minute
  and a day, for connectors, devices and searches of the history).

## Map and search
The Worker's security policy allows the hosts in `lib/geo.js` (`TILE_HOST`, the origin of `GEOCODER.url`), no others.
```ts
// web/src/map/source.ts
export type MapSource = { id: string; style(dark: boolean, topo: boolean): StyleSpecification; tileJson: string;
  attribution: string; offline: { allowed: boolean; maxTiles: 3000; maxBytes: 50_000_000; parallel: 4 } };
// web/src/map/offline.ts
planAreas(places, config): { bounds, tiles: number, estBytes: number }[]  // a list; v2.0 returns one (config.offline)
saveArea(area, onProgress, signal): Promise<void>
// web/src/lib/geocode.ts
search(q: string, near?: {lat, lng}): Promise<{name, address, lat, lng}[]>  // on submit only; throws GeocodeError
```
The limits are `OFFLINE` (the zooms in an old `config.offline` are not used); offline areas are saved at zooms 8 to 14, when the user asks, and read back through a `tm://`
protocol from the app's own cache. `countTiles` and `tileRange` do the tile maths.

## Installed app
One service worker at `/`, for `/` and the trip pages. It never answers navigations to `/join/*`, `/setup`, `/mcp*`, `/t/*`
or `/api/*` from the saved app page.
The Worker makes a manifest per trip, `GET /t/<id>/manifest.webmanifest`: `id` `/t/<id>/` (fixed, so a new address is not
a second app), `start_url` and `scope` `/<slug>/`. It holds the trip's name, so it needs the trip's cookie
(`<link rel="manifest" crossorigin="use-credentials">`).

Many trips share one address, so everything the app keeps is per trip: its databases, photo cache and local keys, and the
edit queue's database, locks and tab channel. An edit made in one trip must never be sent to another. The queue keeps the
person's id, not the name.

## What a phone keeps
By trip id, so that trips on one site never mix: the databases `tm-<id>` (the copy) and `tm-edits-<id>` (unsent edits and the
"Not saved" list), the caches `tm-media-<id>` (photos) and `tm-map-<id>` (the saved map), and settings `tm.<id>.*` in
localStorage. For the whole phone only: `tm.trips` (addresses of the known trips), `tm.place` (a place whose link was opened before signing in, for a day), `pt.lang` (the language of pages
without a trip) and the database `tm-gone` (deleted trips whose unsent edits still wait here, and since when). Signing out and a deleted
trip (410) remove everything of the trip, its name, address and drafts too, but not unsent edits: they are nowhere else. Those of a
deleted trip go after 37 days, when it can't be brought back any more. The browser itself keeps no photos (`no-store`).
- `tm.<id>.drafts`: what was typed in the place form and not saved, with the place as it was when the edit began. Kept per
  person and place (`<person>|<place>`): only the person who wrote a draft gets it back. It goes when it is saved or thrown
  away, after 30 days, and when that person has eight newer ones.
- Places imported from a file have the id `imp-<import>-<n>-<how many>`, the same `<import>` for all of one file, so the
  owner can take an import back on any phone (its places are deleted) and sees when not all of it is there. An editor can import, but not delete.
- `x-base-version: 0` on an edit of a guarded text says: someone changed it since this person began to write.
- The app takes a 404 `not_found` from `GET docs` as the end of the trip on that phone. The server must never give that
  answer for a trip that exists.
