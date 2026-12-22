# Contracts for the one-Worker version

What the parts of the new Worker and the app agree on. The running app (`functions/`, `lib/store.js`) does not follow
this yet; `docs/ARCHITECTURE.md` describes that one. Where the code and this page disagree, the code is right:
`lib/schema.js` (model, validation, permissions), `lib/merge.js` (patches), `lib/geo.js` (map services and maths),
`lib/brand.js` (the name).

## Shape
One Worker (app, API, live sockets, connector). One `Trip` Durable Object per trip, holding its data, photos, people,
sessions and sockets in SQLite. One `Registry` object (trip list, host, short join codes). No D1.

## A trip's tables
`TABLES_SQL` is migration 1. Migrations run on an object's first request, from `meta.schema_version`. An object with no
tables answers 404 and writes nothing.

| table | notes |
|---|---|
| `meta(k, v)` | `schema_version`, `epoch`, `status`, `seq`, `bytes` |
| `docs` | one row per document; a deleted one keeps its data, `deleted = 1` |
| `activity` | history: who (`who_id`, `who`), action, changes, snapshot. No snapshot or changes for `meet` |
| `blobs` | photos; `<id>` and `<id>-s` (small). List them without reading `data` (it is the last column for that) |
| `people`, `sessions`, `invites` | only SHA-256 hashes of tokens. An invite's role is editor, member or viewer |
| `ops` | writes already done, by `x-op-id` (`OP_ID`), kept `LIMITS.opDays` (30) days |

- `seq` is its own counter, bumped only by document writes (not by uploads or sign-ins).
- `epoch` is random and changes on import or restore of a whole trip. A phone that sees another epoch drops its copy and
  pulls again; its unsent changes survive.
- `bytes`: one budget per trip (`LIMITS.tripBytes`, 250 MB) across photos, history and documents. Over it: 507, except for
  deletes, which always pass.
- `status`: `active`; `archived` (reads work, writes answer 403 `read_only`); `deleted` (every trip route answers 410
  `trip_deleted`, the phone wipes that trip only). `PATCH /api/trips/:id {status:"active"}` brings a deleted trip back
  until it is purged.

## Documents

| col / id | data |
|---|---|
| `trip/config` | the settings (`checkTripConfig` in `lib/shared.js`), now also `color` and `assistant {delete, settings}`. `name` and `tr` in old ones are ignored |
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
`updatedAt` (ms) and `updatedBy` (the person's name) are set by the store; what a caller sends is ignored.

## Roles

| may | owner | editor | member | viewer | assistant |
|---|---|---|---|---|---|
| add and change places | yes | yes | `done`, `notes` | no | yes |
| delete a place, or undo a delete | yes | no | no | no | if `config.assistant.delete` |
| trip brief | yes | yes | no | no | yes |
| settings, languages | yes | no | no | no | if `config.assistant.settings`, but never `config.assistant` itself |
| own marks and meet pin | yes | yes | yes | no | no |
| delete others' marks and pins | yes | no | no | no | no |

`canWrite` is the whole rule and `write()` calls it, so routes and the connector add none of their own for documents.
Both assistant switches are off until the owner turns them on. `trip/config` and `trip/brief` can't be deleted, by anyone.
People, invites, devices and sign-in history rows are the owner's.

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
   `{action, col, id}`, not a copy of the document.) Refused writes are not remembered.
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
8. Document, history, `seq`, `bytes`, `ops`.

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

| module | routes |
|---|---|
| `docs.js` | `GET docs` |
| `doc.js` | `PUT`, `PATCH`, `DELETE doc/:col/:id`, for `DOC_COLLECTIONS` only (pins and languages have their own routes) |
| `activity.js`, `restore.js` | `GET activity`, `POST restore {entry}` |
| `media.js` | `POST upload`, `GET blob/:id`, `POST pack`, `GET media`, `POST resolve-link {url}` → `{url}` |
| `meet.js` | `POST meet {lat, lng, note?, hours?}`, `DELETE meet` |
| `me.js` | `POST me {lang}`, `DELETE me` |
| `people.js`, `invites.js` | under `people`, `invites` |
| `archive.js` | `GET export`, `POST import` (batched, resumable) |
| `admin.js` | `GET stats`, `GET\|POST admin/strings`, `POST admin/lockdown` |
| `live.js` | `GET live` (the socket; the object's own) |

`broadcast(msg, filter)`: `filter(client)` picks sockets, `client = {personId, role, sessionId, people}` (`people`: it
shows people, so it wants `{type: "people"}`). Messages: `docMessage(…)` after a document write, `{type: "people"}`,
`{type: "epoch"}`, and `{type: "kick", sids}`, which is not sent: the object closes those sessions' sockets.

Auth, between `worker/auth.js` and the object:
```js
authenticate(db, req, {tripId, now}) -> actor (with sessionId) | null      // cookie or connector token
join(req, {db, tripId, secret, now}) -> Response                           // GET/HEAD: the page; POST: the session
```

## HTTP API
- Host: `GET /setup`, `POST /setup {secret}` sets `__Host-tm_host`. `GET|POST /api/trips`, `PATCH /api/trips/:id
  {status}`, `DELETE /api/trips/:id`, `POST /api/trips/:id/owner-link` (recovery; the secret also re-issues one).
  Import and duplicate: `POST /api/trips {name}` makes an empty trip, then the browser sends the zip to its `import`.
- Device: `GET /api/me/trips` (all trip cookies here). `POST /api/code {code}` redeems an 8-character, 10-minute code
  (`CODE`), for installed iPhone apps.
- Join: `GET /join/<tripId>~<secret>` shows a page; `POST` creates the session, sets `__Host-tm_<tripId>`, redirects to
  `/t/<tripId>/`.
- Trip: `/t/<tripId>/api/…` (above).
  - `GET docs?since&epoch&lang` → `{epoch, seq, me:{id,name,role}, roster:[{id,name}], lang, status,
    docs:[{col,id,version,seq,deleted,data}]}`. `roster`: the people of the trip now, without removed ones and assistants;
    an id that isn't in it (`for`, `guests`, marks, pins) is not shown.
  - `PUT|PATCH|DELETE doc/:col/:id`: header `x-op-id`; `PUT` with `If-None-Match: *` is create-only, otherwise it replaces;
    `x-base-version` as `baseVersion`.

Errors: `{error, message?, current?}`; statuses in `ERRORS`: 400 `invalid_field|invalid_config|invalid_argument|bad_path`,
401 `unauthorized`, 403 `read_only|owner_only|bad_origin|forbidden`, 404 `not_found`, 409 `exists|conflict`,
410 `trip_deleted`, 413 `too_large`, 429 `rate_limited`, 507 `quota`.

Tokens are `<tripId>~<secret>` (`parseToken`): join links, session cookies and person connector tokens. Each trip has its
own cookie and checks it itself. Devices: 3 per person by default (`LIMITS.devices`); idle expiry is off unless
`config.idleDays` says otherwise.

Connector: `/mcp` with `Authorization: Bearer`, or `/mcp/<token>`. A person token sees one trip; a host token adds
`list_trips`, `create_trip` and a `trip_id` argument, and acts as an assistant in each trip (a trip it creates starts with
`assistant.settings` on, so that it can set it up). Both are random, made in the app, stored hashed, shown once,
revocable. Tool inputs take their icon, template and place-field lists from `ICONS`, `TEMPLATES`, `placeJsonSchema`.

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
The limits are `OFFLINE` (the zooms in an old `config.offline` are not used); offline areas are saved at zooms 0 to 14, when the user asks, and read back through a `tm://`
protocol from the app's own cache. `countTiles` and `tileRange` do the tile maths.

## Installed app
One service worker at `/` for `/`, `/join` and `/t/*`. The Worker makes a manifest per trip, `start_url` `/t/<id>/`.
