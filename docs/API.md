# The HTTP API

Every address the Worker answers, who may use it, and what comes back. The rules behind it (documents, roles, signing
in) are in [CONTRACTS.md](CONTRACTS.md). Assistants use another way in: [CONNECTOR.md](CONNECTOR.md).

**On this page:** [How a request is answered](#how-a-request-is-answered) · [Errors](#errors) · [Routes of the
site](#routes-of-the-site) · [Routes of a trip](#routes-of-a-trip) · [Answers](#answers) · [Adding a
route](#adding-a-route) · [The live connection](#the-live-connection) · [The steps of an
import](#the-steps-of-an-import)

## How a request is answered
- **Which addresses run the Worker:** `/`, `/robots.txt`, `/sitemap.xml`, `/llms.txt`, `/api/*`, `/t/*`, `/join/*`, `/setup`, `/mcp`, `/mcp/*`,
  `/.well-known/oauth-*` and `/.well-known/openid-configuration*` (`run_worker_first` in `wrangler.jsonc`). Everything else is a static file, or the app page. Static files cost nothing of the daily limit.
- **Same site only.** A request that changes something, and the live connection, must come from the site's own pages
  (`Origin`, else `Sec-Fetch-Site`). Otherwise: 403 `bad_origin`. A program that sends neither header passes. `/mcp` is
  not checked, because it takes no cookie, which is what another site could misuse.
- **Who is asking** is the trip's cookie. Only `/mcp` and the import take `Authorization: Bearer`.
- Bodies and answers are JSON, unless the table says otherwise. Times are in ms. The whole body can have 12 MB; most
  routes take far less.
- An answer can renew the cookie.

## Errors
The body is `{error, message?, current?}`. `error` is one of the codes below, and the app shows its own, translated,
text for it. `message` is plain English for developers and assistants. `current` comes only with `conflict`. The list is
`ERRORS` in `lib/limits.ts`.

| Status | Code | When |
|---|---|---|
| 400 | `invalid_field` | A document has an unknown field or a wrong value |
| 400 | `invalid_config` | A setting is wrong |
| 400 | `invalid_argument` | Another value in the request is wrong |
| 400 | `bad_path` | The address can't be decoded |
| 401 | `unauthorized` | No valid session or token |
| 403 | `read_only` | The trip is archived, or an import is running |
| 403 | `owner_only` | Only an owner may do this |
| 403 | `bad_origin` | The request came from another website |
| 403 | `passkey_needed` | The passkey must be checked again first ([the list](CONTRACTS.md#owners-and-the-host-need-a-passkey)) |
| 403 | `forbidden` | This person may not do this |
| 404 | `not_found` | It doesn't exist, or a stranger asks. **The app takes this answer from `GET docs` as the end of the trip on that phone, so the server must never give it for a trip that exists** |
| 409 | `exists` | There is one already |
| 409 | `conflict` | Someone else changed the same text, or the same person on another device or tab. `current: {data, version, seq}` is what is there now |
| 410 | `trip_deleted` | The trip was deleted. The phone removes its copy |
| 413 | `too_large` | A document, photo or request is too big |
| 429 | `rate_limited` | Too many requests or wrong guesses. [The limits](CONTRACTS.md#limits) |
| 507 | `quota` | The trip is full |
| 503 | `unavailable` | Cloudflare could not reach the object, or it failed. This says nothing about the trip: try again later (`Retry-After: 5`) |

## Routes of the site
Those below `/api/` and `POST /setup` are in `worker/host/` and run in the Registry; the others are in
`worker/index.ts`, `worker/my-trips.ts` and `worker/join.ts`. *Host* is a host session that has checked its passkey;
*fresh* is one that did so in the last five minutes.

| Route | Who | What |
|---|---|---|
| `GET /setup` | anyone | The page for the host. It says so when setup is closed |
| `POST /setup` | the setup secret | `{secret}` → `{ok, passkey: "create"}`, and a session that can only create a host passkey, for 15 minutes. 403 `forbidden` while `SETUP_SECRET` is missing or shorter than 20 characters, and when it has made its passkey already. 401 for a wrong secret |
| `GET /join/:token` | anyone | The page of an invitation. Changes nothing. A device that is in the trip already goes straight to it (303), also with a group link or a link of their own that no longer works |
| `POST /join/:token` | who has the invitation | A form: `name` (only for the group link), and the hidden fields of the page. Signs this device in → 303 to `/t/<id>/`, which leads to `/<slug>/`. 400 with the page again when something is wrong with the name, or when [the browser keeps no cookies](CONTRACTS.md#invitations). 413 over 5,000 bytes |
| `GET /t/:id/` | anyone | 302 to `/<slug>/` with a valid session, otherwise to `/` |
| `GET /t/:id/manifest.webmanifest` | everyone in the trip | For installing the trip as an app. Its `id` never changes, so a new address is not a second app; its scope is the whole site. (The home page has `/app.webmanifest`.) It holds the trip's name, so it needs the cookie |
| `GET /api/me/trips` | anyone | The trips of this device: `{trips: [{id, slug, name, status, city, start, end, color, preset, local, role, person, visiting?}]}`. `visiting`: the host looks at it. One that can't answer now is `{id, status: "unavailable"}`. So only a trip that is *missing* from a 200 is a lost sign-in |
| `GET /api/at/:slug` | who has a session of that trip | `{id, slug, name}`. `slug` is the current address. Everyone else gets 404, also for trips that exist |
| `POST /api/code` | anyone | `{code}` from *Add a phone* → `{id, slug}` and the session. 401 for a wrong code; 403 `forbidden` when the person has no device left ([the code is used up then](CONTRACTS.md#add-a-phone)). Installed iPhone apps need it, because a link opens in the browser and not in them |
| `POST /api/passkey/options` | anyone | The challenge for signing in with only a passkey. The same for everyone |
| `POST /api/passkey` | anyone | `{response, host?}` → `{id, slug}`, or `{host: true}`, and the session. With `host: true` only the host's passkey will do: 403 for a trip's |
| `GET /api/host` | any host session | `{log, fresh}`: the newest 50 rows of the host's log, as in `GET /api/host/log`. Or `{passkey: "create"}` or `{passkey: "confirm"}`, plus `fresh`, when that must come first. As long as nobody has made the first passkey, the 401 has the message `setup` |
| `DELETE /api/host` | any host session | Sign out. Ends the host's visits in all trips, on every device |
| `POST /api/host/passkeys/options` | any host session | `{purpose: "create"}` or `{purpose: "confirm"}` → what the browser needs |
| `POST /api/host/passkeys` | after the setup secret, or fresh | `{response, label?}` → `{ok, id}` |
| `POST /api/host/passkeys/confirm` | any host session | `{response}` → `{ok}` |
| `GET /api/host/passkeys` | host | `{passkeys: [{id, label, created_at, last_used}]}`. (In a trip the same route answers a bare list) |
| `DELETE /api/host/passkeys/:id` | host, fresh | Never the last one. Signs out every other device of the host, and ends the host's visits in all trips |
| `GET /api/host/sessions` | host | `{sessions: [{id, device, created_at, last_seen, here}]}`: where the host is signed in, the one used last first. `here`: this device |
| `DELETE /api/host/sessions/:id` | host | Signs one of the host's other devices out → `{ok, signedOut}`. Ends the host's visits in all trips |
| `DELETE /api/host/sessions` | host | The same for all others |
| `GET /api/host/log` | host | `?kind=access` or `trips`, `trip=<id>`, `q`, `before=<id of a row>` → `{log: [{id, at, action, detail, trip_id}], more}`: 50 rows, the newest first |
| `GET /api/host/activity` | host | `?kind=trips`, `trip=<id>`, `q`, `before=<more>` → `{rows, more, silent, left}`: 50 lines, the newest first, [asked of the trips at that moment](CONTRACTS.md#what-the-host-sees-of-all-trips). A row of a trip's history is `{id, at, who_id, who, action, col, doc_id, name, trip_id}`; one of the host's log is as in `GET /api/host/log`, and left out with `kind=trips`. `more`: for `before`, or `null`. `silent`: trips that didn't answer. `left`: trips that may have more to say and weren't asked, because there are too many |
| `GET /api/host/people` | host | `?q=<name>`, `after=<next>` → `{people, next, silent}`: who has every word of `q` in their name, in 100 trips at a time. Each as in `GET /api/trips/:id`, with `trip_id`. `next`: ask again with it, or `null` |
| `GET /api/host/overview` | host | `?since=<now>` → `{trips: {<id>: numbers}, waiting, now, passkeys, devices}`. [The numbers](CONTRACTS.md#what-the-host-sees-of-all-trips) of all trips. `waiting`: how many trips are still to be asked; ask again while it isn't 0, with `now` as `since`: then `trips` has only those that were asked since |
| `GET /api/trips/:id` | host | `{trip, addresses, numbers, people: [{id, name, role, devices, active_at, passkey, will_own}]}`. `addresses`: old ones that still lead to it. `will_own`: becomes an owner by creating a passkey. `people` is `null` for a deleted trip, and when the trip can't be reached: then `numbers` are the last known ones |
| `GET /api/trips` | host | `{trips: [{id, slug, name, status, created_at, deleted_at, city, start, end, color, preset, local}]}`. From `city` on: as the trip last said it ([the numbers](CONTRACTS.md#what-the-host-sees-of-all-trips)) |
| `POST /api/trips` | host | `{name, slug?, owner?, lang?, config?}` → `{id, slug, join, expires_at}`. An empty trip; `join` is the invitation of its first owner. `lang` is their language, which the trip then has besides English. [Repeating it](#making-a-trip-twice) is safe |
| `PATCH /api/trips/:id` | host | `{status: "active"}` or `{status: "archived"}` → `{ok, status}`. `active` also brings back a deleted trip; 410 when it is being erased already |
| `DELETE /api/trips/:id` | host, fresh | Deletes a trip. It can be brought back for 30 days |
| `POST /api/trips/:id/owner-link` | host, fresh | `{person?}` → `{join, person: {id, name}, expires_at}`: an invitation for an owner who can't get in |
| `POST /api/trips/:id/visit` | host | Opens a trip without joining it → `{id, slug, as}` and the session. `as` is `host`, or `person` when this device is in the trip already: then nothing changes. With `{manage: true}` it does, unless that person is an owner: `inPlace: true` says that the device is theirs again after the visit. [The rules](CONTRACTS.md#the-host-in-a-trip) |
| `POST /api/trips/:id/join-link` | host, fresh | `{name, lang?}` → `{join, person: {id, name}, expires_at}`: the host joins the trip as one more owner, with this invitation. 409 `exists` for a name that is taken; 403 `read_only` in an archived trip |
| `GET /api/assistants` | host | The [assistants of the site](CONNECTOR.md#the-connector-of-the-site) → `{assistants: [{id, name, created_at, last_used, all_trips, trips}]}`. `trips`: how many it made |
| `POST /api/assistants` | host, fresh | `{name?, all_trips?}` → `{id, name, token}`, shown once. At most 5 (400 `invalid_argument`), each with a name of its own (409 `exists`) |
| `PATCH /api/assistants/:id` | host, fresh | `{all_trips}`: may it work on every trip, or only on those it made |
| `POST /api/assistants/:id/token` | host, fresh | A new address → `{id, name, token}`. The old one stops working |
| `DELETE /api/assistants/:id` | host | Its address stops working. The trips it made stay |
| `POST /mcp` | an assistant's token | [CONNECTOR.md](CONNECTOR.md). Also `/mcp/<token>`, for clients that can't send a header |

### Making a trip twice
With the header `x-op-id`, a request whose answer got lost can be sent again. The trip's id is made from that id, so the
server finds the trip it made, and answers with a new invitation in place of the first. Once the owner has a passkey,
the answer is 409 `exists`. So there is never a second trip.

## Routes of a trip
All stand under `/t/<tripId>/api/`, and run in the trip's object. The third column names the file in `worker/routes/`. *Everyone*
is every signed-in person of the trip, also an owner who hasn't checked a passkey and so counts as a viewer. *Fresh*:
the passkey was checked in the last five minutes.

### Documents and history

| Route | Who | File | What |
|---|---|---|---|
| `GET docs?since&epoch&lang` | everyone | `docs` | Everything that changed after `since`, or all of it when `epoch` is not the trip's. [The answer](#get-docs) |
| `PUT doc/:col/:id` | as in [Roles](CONTRACTS.md#roles) | `doc` | Replaces a document. With `If-None-Match: *` it only creates (409 `exists`) |
| `PATCH doc/:col/:id` | the same | `doc` | Changes only [what is sent](CONTRACTS.md#what-a-patch-can-say) |
| `DELETE doc/:col/:id` | the same | `doc` | |
| `POST restore` | who may write that document | `restore` | `{entry}`, the `id` of a row of the history: writes the version in that row again. 404 when the row has none (`restorable: false`). For a deleted place: an owner, or an editor who added and deleted it |
| `GET undo?hours&who` | owner | `undo` | What [undoing many changes](CONTRACTS.md#undoing-many-changes) would do: those of the last `hours` (1 to 720) by the person `who`, or without it by everyone. [The answer](#answers) |
| `POST undo` | owner | `undo` | `{who?, after, to}`, as `GET undo` gave them: does it, all or nothing. What was changed after `to` stays |
| `GET activity?limit&before&after&who&doc&kind&q&imports` | everyone | `activity` | The history, newest first. `limit` 1 to 500, normally 100. `before`: older than this row; `after`: newer. `doc`: one document. `kind`: `places`, `deleted` (without comments), `settings` or `access`. `q`: search, up to 100 characters. `imports=1` also brings the rows of an import. Rows about people and sign-ins: owners only. [A row](#answers) |

For `PUT`, `PATCH` and `DELETE`:
- `:col` is `trip`, `places`, `marks` or `comments`. Pins and languages have routes of their own.
- `x-op-id`: a random id of this edit (8 to 64 letters, digits, `-` or `_`). With it, an edit can be [sent
  again](CONTRACTS.md#the-steps-of-write).
- `x-base-version`: the version the edit started from, for [texts that two people may
  change](CONTRACTS.md#two-people-change-the-same-text).
- Answer: `{ok, action, seq, version, data, changes, replayed?}`. `action` is `create`, `update`, `delete`, `restore` or
  `none`. `replayed`: this edit was here before.

`POST restore`, `POST meet`, `DELETE meet` and `POST admin/strings` write a document too. They take `x-op-id` and give
the same answer; `POST restore` adds `col` and `id`, which say what was restored.

### Photos and links

| Route | Who | File | What |
|---|---|---|---|
| `POST upload` | owner, editor | `media` | A form with the files `full` and, if possible, `small` → `{id}`. JPEG, PNG or WebP, checked by the first bytes |
| `GET blob/:id` | everyone | `media` | A photo. `<id>-s` is its small version, or the photo itself when there is none. The browser may not keep it (`no-store`): the app keeps its own copy, which goes when the person signs out |
| `POST pack` | everyone | `media` | `{ids}`, up to 200 → many photos in one answer of about 4 MB. So a phone needs tens of requests for a whole trip, not thousands. The format is `pack()` in `lib/archive.ts`. Ids that are not in the answer didn't fit: ask again. `missing: true`: the trip doesn't have it. `whole: true`: asked for a small version, but there is none, so this is the photo itself: no need to ask for that too |
| `GET media` | everyone | `media` | `{media: [{id, size}]}`: the photos that places show, in the order to fetch them |
| `POST resolve-link` | owner, editor | `media` | `{url}` → `{url}`: where a short Google Maps link leads. Only Google's own short links, up to 4 redirects |

### Pins and yourself

| Route | Who | File | What |
|---|---|---|---|
| `POST meet` | owner, editor, member | `meet` | `{lat, lng, note?, hours?}`: your pin, in place of the one before |
| `DELETE meet?id` | the person; an owner for anyone | `meet` | Removes your pin, or that of the person `id` |
| `POST me` | everyone | `me` | `{lang}`: your language, on all your devices |
| `DELETE me` | everyone | `me` | Sign this device out |
| `DELETE me/visit` | the host, managing the trip on a device of one of its people | `me` | [Leaves the visit](CONTRACTS.md#the-host-in-a-trip): the device is that person's again |
| `POST me/code` | everyone | `me` | → `{code, expires_at}` for [another phone](CONTRACTS.md#add-a-phone). 403 for the host on a visit |
| `POST passkeys/options` | everyone; `create` only as [here](CONTRACTS.md#owners-and-the-host-need-a-passkey), `confirm` only an owner | `passkeys` | `{purpose: "create"}` or `{purpose: "confirm"}` → what the browser needs |
| `POST passkeys` | the same | `passkeys` | `{response, label?}` → `{ok, id, role: "owner"}` |
| `POST passkeys/confirm` | an owner | `passkeys` | `{response}` → `{ok, role}`. From now on this device acts as an owner |
| `GET passkeys` | owner | `passkeys` | Your own: a list |
| `DELETE passkeys/:id` | owner, fresh | `passkeys` | One of your own, never the last |
| `GET live?people` | everyone, with a session | `live` | [The live connection](#the-live-connection) |

### People and invitations

| Route | Who | File | What |
|---|---|---|---|
| `GET people` | everyone | `people` | The people. An owner also gets devices, passkeys, invitations, assistants and removed people. [A person](#answers) |
| `POST people` | owner; fresh for an owner or an assistant | `people` | `{name, role, lang?, max_devices?, days?}` → `{person, join, expires_at}`, or for an assistant `{person, token}` |
| `PATCH people/:id` | owner; fresh to give more rights, or to change an owner's role | `people` | `{name?, role?, lang?, max_devices?}` |
| `DELETE people/:id` | owner, fresh | `people` | Removes a person: their devices are signed out, what they wrote stays. Not yourself, and not the last owner with a passkey |
| `POST people/:id/restore` | owner | `people` | Brings a removed person back. They need a new invitation |
| `POST people/:id/signout` | owner | `people` | `{device?}`: signs out one device, or all of them. Never the one that asks |
| `POST people/:id/token` | owner, fresh | `people` | A new address for an assistant → `{person, token}`. The old one stops working |
| `GET invites` | owner | `invites` | A list of those that still work. [An invitation](#answers) |
| `POST invites` | owner; fresh when it is for an owner | `invites` | `{person, days?}` for one person, or `{role, days?, max_uses?}` for the group link → `{id, join, expires_at}`. The earlier one stops working |
| `DELETE invites/:id` | owner | `invites` | |

### Settings of the owner

| Route | Who | File | What |
|---|---|---|---|
| `PUT slug` | owner | `slug` | `{slug}` → `{slug}`: the trip's [page address](CONTRACTS.md#page-address) |
| `POST status` | owner, fresh | `status` | `{status: "archived"}` or `{status: "active"}` → `{ok, status}`: archives the trip, or opens it again. Works in an archived trip. 403 `read_only` while an import is running |
| `GET attention` | owner | `attention` | What needs the owner, for the top of the settings. [The answer](#answers) |
| `GET stats` | owner | `admin` | Counts for *Stats and storage*, with `bytes` and `limit`. [The answer](#answers) |
| `GET admin/strings?lang` | owner | `admin` | `{lang, name, strings}`: a language of the trip. All English texts are in the file `/i18n-keys.json` |
| `POST admin/strings` | owner | `admin` | `{lang, name?, strings}`: adds a language, or changes texts of one. `""` removes a text |
| `POST admin/lockdown` | owner, fresh | `admin` | `{assistants?}` → `{ok, signedOut}`: signs out every other device and ends all invitations; with `assistants` also their addresses |
| `POST admin/free-space` | owner, fresh | `admin` | → `{ok, freed, bytes}`: [makes room](CONTRACTS.md#limits) |
| `GET export?history&to&media` | owner, fresh | `archive` | The documents and people, a list of the photos, and how long the history is ([the answer](#answers)). `?history=<after>&to=<last>`: history rows, one JSON object a line. `?media=<ids>`: photos, as in `POST pack`. After the first request, the same session can fetch the rest for 60 minutes without asking for the passkey again |
| `POST import` | owner, or the import token | `archive` | [One step of an import](#the-steps-of-an-import). 403 for the host on a visit, who has to join first |
| `POST import/token` | owner, fresh | `archive` | → `{token, until}`: the [script's token](CONTRACTS.md#import-and-export) |

### GET docs
```js
{ epoch, seq, status, importing?: true, lang,
  me: { id, name, role, passkey?: "create" | "confirm", was? }, // was: whose device it is, while the host manages the trip on it
  roster: [{ id, name, owner? }], // the people who are in the trip now, without assistants. owner: true for owners
  assistant?: true,            // one is connected. Without this, the app says nothing about assistants
  docs: [{ col, id, version, seq, deleted, data }] }
```
- An id in `for`, `guests`, a mark, a comment or a pin that isn't in `roster` belongs to someone who left. It is not shown, and
  stays in the data in case they come back.
- Translations are only sent in the language asked for, and only that language's dictionary comes with its texts. This
  keeps the answer small.
- An expired pin is sent as deleted.

## Answers
The answers that the tables above only name. The people and places are invented. A field with `?` in the text can be
missing.

**`GET activity`**: a list of rows.
```js
[{ id: 412, at: 1790000000000, who_id: "ana", who: "Ana", action: "update", col: "places", doc_id: "tile-museum", name: "Tile Museum",
   changes: { must: [null, true] }, version: 3, restorable: true }]
```
- `id` is the `entry` for `POST restore`, and the `before` for the next page. `restorable`: the row has a snapshot of
  the document.
- `changes`: `{<field>: [before, after]}`. What `action` and `col` can be: [the history](CONTRACTS.md#the-history).
- `who_id`, `name` and `version` can be `null`.

**`GET people`**: a list. Everyone gets this, for the people who are in the trip now, without assistants:
```js
[{ id: "ana", name: "Ana", role: "owner", lang: "en" }]
```
An owner gets everyone, also assistants and removed people, with more fields:
```js
[{ id: "ben", name: "Ben", role: "editor", lang: "pt", max_devices: 3, created_at: 1790000000000, revoked_at: null, owner_until: null, passkeys: 0,
   invite: null,   // or the invitation that still works, as in GET invites
   devices: [{ id: "<session id>", device: "iPhone · Safari", created_at: 1790000000000, last_seen: 1790000000000 }] }]
```
- `revoked_at`: when the person was removed. `owner_until`: until then they become an owner by creating a passkey.
  `passkeys`: how many they have.
- `connected?` and `last_used?`: only for an assistant. Whether its address works, and when it was used last (to about 15
  minutes; `null`: never since it was made).
- The `id` of a device is the `device` for `POST people/:id/signout`.

**`GET invites`**: a list. The link itself is never in it, because only its hash is stored.
```js
[{ id: "<id>", person_id: "ben", role: null, created_at: 1790000000000, expires_at: 1790600000000, max_uses: 1, uses: 0 },
 { id: "<id>", person_id: null, role: "member", created_at: 1790000000000, expires_at: 1790600000000, max_uses: 20, uses: 4 }]   // the group link
```

**`GET undo`**
```js
{ after: 380, to: 412,                             // the rows of the history it is about: after the first, up to the second
  changed: 3, deleted: 9, added: 1,                // how many get an earlier version, come back, go away
  stay: 2,                                         // changed later by someone else, or the version from before is gone
  stays: [{ col: "places", id: "tile-museum", name: "Tile Museum" }] }   // up to 5 of those
```
`POST undo` gives the same with `ok`. Its `after` and `to` are the rows it wrote: sent back with your own id as `who`,
they undo the undoing. With more than 20 documents the open apps hear only of the last, and fetch the others because of the gap in `seq`.

**`GET attention`**
```js
{ outside: [{ id, name }],        // no device signed in, no passkey, and no invitation that works
  late: [{ id, name }],           // was to become an owner, and made no passkey in time
  refused: [{ id, name }],        // a new device was refused in the last 7 days, and they still have as many as they may
  deleted: [{ id, name, n }],     // someone else deleted 5 or more places in the last 3 days that are still gone
  onePasskey: true,               // the trip's owners have one passkey in all
  bytes, limit }
```

**`GET stats`**
```js
{ people: [{ id, name, role, max_devices, devices, last_active }],      // devices: how many. last_active: also on one signed out since. Without removed people
  edits: [{ who_id, who, changes, added, deleted, last }],              // per person, the most changes first; wishes count too. added, deleted: places
  places: { total, done, must, booked, to_book, assistant, photos },    // numbers, without stays. assistant: added by one
  cats: [{ cat, n, done }],
  days: [{ day: "2027-05-14", changes, signins, blocked }],             // the last 14 days (UTC). Days without a row are missing
  photos, bytes, limit, importing }                                     // importing: true or false
```

**`GET export`**, the first request:
```js
{ exportedAt: 1790000000000,
  docs: [{ col, id, version, updated_at, deleted?: true, data }],
  people: [{ id, name, role, lang, created_at, removed?: 1790000000000 }],   // whoever asks comes first
  media: [{ id, type, size, created_at }],                                   // photos, and their small versions (<id>-s)
  history: { count, last } }                                                 // last: the highest id, for ?to=
```
A line of `?history=`: `{id, at, who_id, who, action, col, doc_id, name, version, changes, data}`. `data` is the
snapshot, or `null`. Rows about people are not in it. The next page starts after the last `id` that came; an answer
without lines is the end. Of `?media=`, up to 200 ids, ask again for those that didn't fit. How all of it becomes a file
is in `lib/archive.ts`.

## Adding a route
Each file in `worker/routes/` exports `routes`: `{"PATCH doc/:col/:id": handler}`. The key is the method, a space, and
the path after `/api/`. `:name` stands for one part of the path. A new file is added to `ROUTES` in
`worker/trip/object.ts`. The type of a handler is `Handler` in `lib/types.ts`:
```ts
(req: Request, ctx: Ctx) => Response | Promise<Response>
// ctx: {db, actor, now, params, broadcast(message, filter?), …}
```
1. `worker/trip/object.ts` has already checked who is asking (`actor`), the rates, and whether the trip takes changes. A
   route that must also work in an archived trip goes in `WORKS_WHEN_LOCKED`.
2. Check the role. For owners, wrap the handler in `ownerRoute` (`worker/http.ts`).
3. Read the body with `readBody`, which limits its size.
4. **After the last `await`, ask again who is calling**, in the same stretch of code as the write ([why, and with
   what](CONTRACTS.md#who-is-asking-asked-again)).
5. Documents are changed only with `write()`. Then `broadcast(docMessage(…))`.
6. Give errors with `answer(fail("<code>", "<message>"))`.
7. Add it to the tables above, to `test/api/roles.mjs` (which calls every route as every role, and fails when one is
   missing), and give it a test of its own.

## The live connection
`GET live` opens a WebSocket (426 without `Upgrade`). The trip's object keeps it while it sleeps, so a connected phone
costs nothing.

**To the app**, each a JSON object with a `type`:

| `type` | More fields | When |
|---|---|---|
| `hello` | `epoch`, `seq`, `status`, `importing?`, `me: {id, name, role}`, `sid`, `lang` | First of all. `sid` is this device's session |
| `doc` | `col`, `id`, `seq`, `version`, `deleted`, `data`, `by`, `byId`, `at`, `action` | A document changed |
| `epoch` | | An import finished or was cancelled: fetch everything again |
| `status` | `status`, `importing?` | The trip was archived or opened again, or an import began (`importing: true`). The end of an import is not a `status` but an `epoch`: `GET docs` then comes without `importing` |
| `people` | | Something about people changed: fetch it again. To clients that show people, and to the open phones of the person it is about, because what they may do may have changed |
| `joined` | `person: {id, name}` | Someone new is on the trip: to every client, so that none has to ask for the name |
| `presence` | `online`: person ids, `devices`: session ids | Who is connected now. Only to clients that show people, at most once a second |
| `signedout` | | This device was signed out. Then the socket closes with 4001 |
| `deleted` | | The trip was deleted. Then it closes with 4010 |

The answer to `ping` is the plain text `pong`.

**From the app**, plain texts: `ping` (answered without waking the object), `people:on` and `people:off` when it starts
and stops showing people (or `?people=1` from the start). Anything else closes the socket with 1008.

In a route, `broadcast(message, filter)` sends to the clients that `filter` picks:
`client = {personId, role, sessionId, people}`. The message `{type: "kick", sids}` is not sent to anyone: it makes the
object close the sockets of those sessions.

**What the app does with it** (`web/src/data/live.ts`): it sends `ping` every 25 seconds and expects an answer within 10.
When the connection breaks, it tries again after 1 second, then more slowly, up to 30 seconds. A gap in `seq` means that
something was missed, so it asks `GET docs?since=`. While there is no socket, it asks every 60 seconds.

## The steps of an import
`POST import` with a JSON body `{key, step, …}`. `key` is the fingerprint of the archive. `importTrip` in
`lib/archive.ts` does all of it, for the app and for the script.

| Step | Body | Answer |
|---|---|---|
| `begin` | `{last, bytes}`: the last history id, and the room needed | `{ok, history, media}`: what is there already, for going on. Or `{ok, done, alreadyImported, result}`: this file is in the trip |
| `docs` | `{docs}`, up to 1,000 | `{ok}` |
| `history` | `{rows}`, up to 1,000 | `{ok}` |
| photos | the body is a pack, and the address is `import?key=<key>` | `{ok}` |
| `finish` | `{people, docs, media, history}`: how many there must be | `{ok, result}`. The trip can be changed again, and has a new epoch |
| `cancel` | `{key?}` | `{ok, cancelled}`. The trip is as it was before |

A step can be sent twice: the second time changes nothing and is not counted.
