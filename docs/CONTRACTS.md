# Contracts

The rules that the server, the app and the scripts share: what a trip holds, who may change it, and how changes,
sign-in, import and export work. Read [ARCHITECTURE.md](ARCHITECTURE.md) first: it shows the parts, and where to look
for what.

| Page | What is in it |
|---|---|
| This one | The data and its rules |
| [API.md](API.md) | Every HTTP route, with who may call it, the errors, and the messages of the live connection |
| [CONNECTOR.md](CONNECTOR.md) | The connector for assistants (MCP): its tools and their answers |
| [APP.md](APP.md) | Inside the app: from an edit to the server, what a phone keeps, names you meet in the code |

**If a page and the code disagree, the code is right.** Please report it or correct the page. `test/unit/docs.test.mjs`
compares parts of these pages with the code, so a change of one needs a change of the other. It compares: the fields of
a place with their types, the names of the settings (not their values), the limits, the database tables and `meta` keys,
the routes, the error codes, the names of the tools, and the variables of the Worker. It does not compare who may call a
route of a trip, or what a text says.

**On this page:** [Words](#words) · [Page address](#page-address) · [Documents](#documents) · [Fields of a
place](#fields-of-a-place) · [Settings](#settings) · [Roles](#roles) · [Writing](#writing) · [Signing in](#signing-in) ·
[Life of a trip](#life-of-a-trip) · [Import and export](#import-and-export) · [Limits](#limits) · [Database
tables](#database-tables) · [Read but no longer written](#read-but-no-longer-written)

## Words

| Word | Meaning |
|---|---|
| site | One installation: one Worker, with all the trips of one host |
| host | Who runs the site. Has a sign-in of their own, apart from every trip |
| trip | One shared map with its people. It has its own database (a Durable Object, called `Trip` in the code) |
| Registry | The one object of a site that knows the list of trips, their addresses and the host |
| owner, editor, member, viewer | The [roles](#roles) of people. The app calls the last three *Can edit*, *Can mark and comment* and *Can only view* |
| assistant | A program such as Claude that an owner connected. It is a row in `people` with the role `assistant` |
| document | One piece of a trip's data with an id: a place, the settings, a mark… Its kind is its *collection* (`col`) |
| brief | The trip info: a long text with flights, bookings and to-dos |
| stay | A place where people sleep (`cat: "stay"`). Each person's distances start at their own stay |
| mark | One person's "I want to go here" on one place |
| comment | What one person says about a place, with their name and the time |
| `must` | A place's field: it is recommended to the group (★) |
| pin, `meet` | "Meet here": where someone wants to meet, for some hours. The points of places on the map are also called pins |
| patch | A change that holds only the fields that were touched |
| version | Counts the changes of one document |
| `seq` | Counts the changes of all documents of a trip. A phone asks for everything after the number it has |
| `epoch` | A random id of the trip's data as a whole. When it changes, a phone's copy is worthless and is fetched again |
| slug | The readable part of a trip's address: `lisbon-2027` |
| fresh | The passkey was checked in the last five minutes |
| enroll | A session or invitation that may make a passkey which replaces the older ones: an owner's invitation, or the setup secret |

## Page address
A trip's page is `/<slug>/`, for example `/lisbon-2027/`. Everything else goes by the trip's id: the API
(`/t/<tripId>/api/`), storage, caches, cookies and tokens. So a new address loses nothing.

- **What is allowed:** 3 to 40 of `a-z`, `0-9` and `-`, no hyphen at either end, and not a word in `RESERVED_SLUGS`
  (`okSlug`). A new top-level path of the site must be added to that list, or a trip could take it.
  `suggestSlug(city, start)` proposes an address.
- **One trip per address.** An owner changes it with `PUT slug`. If another trip has it now: 409 `exists`.
- **The old address keeps leading to the trip** until another trip takes it. A deleted trip keeps its address until it
  is erased.
- **An address is a name, not a key.** `/<slug>/` always answers with the same app page. The app then asks
  `GET /api/at/<slug>`. Without a valid session of that trip the answer is the same 404, whether the trip exists or not,
  so nobody can find trips by guessing. The Worker looks only at trips this device has a cookie for.
- `/<slug>/#place/<id>` opens one place. The part after `#` never reaches the server, and the page asks for a sign-in
  like any other.
- `GET /t/<tripId>/` redirects to `/<slug>/` with a valid session, and to `/` without one. It answers the same for trips
  that don't exist.

## Documents
All data that people see and change is in documents. They are JSON, in the table `docs`.

| Document (`col/id`) | Holds |
|---|---|
| `trip/config` | The [settings](#settings). Always there |
| `trip/brief` | The trip info: `{text, tr: {<lang>: {text}}}`, up to 100,000 characters each |
| `places/<id>` | One place or stay: its [fields](#fields-of-a-place) |
| `marks/<placeId>.<personId>` | `{want: true}` and nothing else. To take a mark back, delete it. A mark whose place or person is gone is ignored |
| `comments/<placeId>.<personId>.<key>` | One comment: `{text, at}`. `text` up to 1,000 characters, not empty. `at` (ms) is when it was written, never later than when it arrived; it stays. `key` is 1 to 40 letters, digits, `-` or `_`. A comment whose place or person is gone is ignored |
| `meet/<personId>` | One person's pin: `{name, by, lat, lng, at, until, note?}`. `at` and `until` are times in ms |
| `i18n/<lang>` | A language of the trip: `{name, strings: {<English text>: <translation>}}`. English has none, because it is in the code |

- `updatedAt` (ms) and `updatedBy` (a name) are set by the store, and of a place `mustBy` and `doneBy`: the id of who set
  `must` and `done`. What a caller sends for them is ignored.
- A text that was cut in the middle of an emoji holds half a character. It is stored as "�", because an address made
  from half a character throws an error.
- **Ids.** Whoever creates a place chooses its id: 1 to 200 letters, digits or `_ - . ~ : @ +` (`DOC_ID`). A person's id
  has 1 to 64 letters, digits, `_` or `-` (`PERSON_ID`). It has no dot, so that the last dot in a mark's id is always
  the one between place and person.
- No key may be `constructor`, because every JavaScript object already has something by that name.

**New writes are strict, restores are not.** A new write with an unknown or removed field, a wrong type or a value that
is too long is refused, and the error says why. A restore from the history, and an import, must also work with documents
that older versions wrote. They drop unknown, removed and wrong-typed values (in a list: only the wrong items) and keep
values that are too long today. They are refused only when the document is over `LIMITS.docChars`, or when a mark, pin
or language lacks a field it can't do without.

## Fields of a place
The table is `PLACE_FIELDS` in `lib/place-fields.ts`. The checks and the connector's tool schemas are both made from it. Only
`name` is required. A number after *text* is the most characters it may have. **Translated** fields may also stand in
`tr`. A list of people holds their ids, never names, so that renaming someone changes one row.

| Field | Holds | Meaning |
|---|---|---|
| `name` | text, 200 characters | **Translated.** Its name |
| `cat` | text, 40 | The key of a category. `stay` is a stay |
| `sub` | text, 40 | The key of a sub-category |
| `short` | text, 300 | **Translated.** One plain line about it, 3 to 8 words |
| `address` | text, 300 |  |
| `lat` | number, -90 to 90 | Latitude. Without a position it has no pin |
| `lng` | number, -180 to 180 | Longitude |
| `gmaps` | text, 2,000 | A Google Maps link of its own. Without one, the app makes a search link |
| `about` | text, 4,000 | **Translated.** What it is |
| `tips` | text, 6,000 | **Translated.** Practical advice |
| `hours` | text, 1,000 | **Translated.** Opening hours in words |
| `notes` | text, 6,000 | **Translated.** One text that all share. The app shows it in a group only where there is one: people write [comments](#documents) instead. Also members may change this |
| `note` | text, 1,000 | **Translated.** What is not confirmed yet, and why |
| `status` | `ok`, `check`, `closed` | `check`: something is not confirmed yet. `closed`: closed. `ok` or nothing: fine |
| `confidence` | `high`, `medium`, `low` | How sure the research is |
| `verified` | text, 40 | The date when address and hours were checked |
| `sources` | list, up to 20: `{title, url}` | Where the facts come from |
| `must` | true or false | Recommended to the group (★). To someone alone on the trip the app says "My pick" |
| `done` | true or false | Somebody went there |
| `book` | true or false | Needs a booking |
| `booked` | true or false | Is booked |
| `bookPri` | whole number, 1 to 9 | How urgent the booking is: 1 is now, 4 is optional |
| `bookHow` | text, 1,000 | **Translated.** Where and when to book |
| `bookUrl` | text, 2,000 | The page to book on |
| `by` | text, 40 | `assistant` when an assistant suggested it; the id of the person who added it, by hand or from a file |
| `why` | text, 1,000 | **Translated.** Why it fits this group |
| `whyFrom` | text, 500 | **Translated.** Where it was found |
| `tags` | list, up to 40: text, 40 | Keywords, for the search and the quick filters |
| `for` | list, up to 200: a person's id | Who it suits best |
| `guests` | list, up to 200: a person's id | Of a stay: who sleeps there |
| `veg` | `great`, `ok`, `limited`, `no` | How good it is for vegetarians |
| `vegDish` | text, 300 | **Translated.** What to order as a vegetarian |
| `rating` | number, 0 to 5 | Stars |
| `ratingCount` | whole number, 0 to 1,000,000,000 | From how many ratings |
| `ratingSrc` | text, 60 | Whose ratings |
| `crowd` | `quiet`, `moderate`, `busy`, `packed` | How full it gets |
| `crowdTimes` | text, 300 | **Translated.** When it is full and when not |
| `stayType` | text, 30 | Of a stay: a word of `STAY_TYPES` in `lib/categories.ts`. The app shows another word as it is |
| `from` | date | Of a stay: check-in |
| `to` | date | Of a stay: check-out |
| `img` | `asset:<photo id>` | The main photo |
| `imgs` | list, up to 6: `asset:<photo id>` | More photos |
| `credits` | up to 20: `{<photo id>: {author, license, source}}` | Who made each photo, and its licence |
| `links` | list, up to 20: `{url, title, kind}` | More pages about it |
| `reels` | list, up to 20: text, 60 | Old: use `links` |
| `open` | open: `{mon…sun, except}` | Opening hours to calculate with: below |
| `day` | date | The day it is planned for |
| `time` | time | The time it is planned for |
| `bookedAt` | whole number, 0 to 100,000,000,000,000 | When it was booked (ms) |
| `bookedFor` | text, 40 | The day, and the time, that the booking is for. [Noted by the store](#a-booked-place-that-moves) |
| `bookRef` | text, 100 | The booking's reference |
| `order` | number, -1,000,000,000,000,000 to 1,000,000,000,000,000 | When it was added (ms). Decides which stay comes first when nothing else does |
| `srcLang` | language code | The language its texts are written in. Without it: English |
| `extra` | extra: `{<field key>: value}` | Values of the trip's own fields: up to 12, checked against the setting `fields` |
| `tr` | tr: `{<lang>: {<field>: text}}` | Translations of the translated fields |

**Opening hours** (`open`) are for the app to calculate with; `hours` is the same in words. Example:
```json
{ "mon": [["09:00", "12:00"], ["14:00", "18:00"]], "tue": [], "fri": [["20:00", "02:00"]], "except": { "2027-04-12": [] } }
```
A day that is left out is unknown. An empty list is closed. An end before its start is after midnight. `"24:00"` is
allowed as an end.

### A booked place that moves
The store notes in `bookedFor` which day and time a place was planned for when `booked`
was switched on, and keeps that when the place moves. If the two differ, the app asks whether the booking is still right, and
the place says *Check the booking* instead of *Booked*. Sending `booked: true` again answers yes. The rules are in `lib/booking.ts`.

## Settings
The document `trip/config`. `checkTripConfig` in `lib/trip-config.ts` checks every value, and its error says what is allowed.
All are optional; `null` removes one. [HOW-TO.md](HOW-TO.md#trip-settings) shows how to change them,
[BUILD-A-MAP.md](BUILD-A-MAP.md) how to use them well.

| Setting | Value | Meaning |
|---|---|---|
| `title`, `city` | text, up to 60 characters | The names shown in the app |
| `start`, `end` | date | The days of the trip. `end` is not before `start` |
| `tz` | a time zone, such as `Europe/Lisbon` | For times in the app, and for what "today" is |
| `center` | `{lat, lng}` | Where the map starts, and where distances start for someone without a stay |
| `bounds` | `[[south, west], [north, east]]` | How far the map can be moved. "Where am I" only works inside. It can't cross the 180° meridian |
| `offline` | `{bounds}` | The part that *Save map offline* saves. It must lie inside `bounds`. `minZoom` and `maxZoom` are still accepted, but have no effect: the zooms are always those of `OFFLINE` in `lib/geo.ts` |
| `local` | `{<lang>: {title, city}}` | The names in other languages |
| `travel` | `walk` (default), `drive`, `hike` | Distances as walking times, as driving times, or only the distance |
| `units` | `km` (default), `mi` | |
| `mapStyle` | `streets` (default), `topo` | `topo` shows paths and peaks more clearly |
| `color` | `#rrggbb` | The trip's colour on the page with all trips |
| `idleDays` | whole number, 0 to 365 | Sign out devices that were not used for so many days. 0 (default): never |
| `assistant` | `{delete, settings}`, each true or false | What assistants may also do. Both are off until an owner turns them on. Only an owner can change it |
| `base` | `city` (default), `none` | `city`: the built-in categories, changed by `categories`. `none`: only the trip's own ones, in their order |
| `categories` | `{<key>: {name, about, icon, color, indoor, subs, hideSubs, hidden, tr}}`, up to 30 | The categories (`tripCategories`), at most 24 of them shown |
| `fields` | list, up to 12 | The trip's own place fields (`tripFields`). A place keeps their values in `extra` |
| `filters` | list, up to 12 | The trip's own quick filters (`tripFilters`) |
| `quick` | list of `veg`, `indoor`, `free`, `calm` | Which built-in quick filters show |
| `ideas` | list of `[emoji, word]`, up to 16 | Ideas under an empty search box |
| `preset` | text, up to 30 characters | The template the trip started from. For information only |

- `local`, `categories`, `fields`, `filters`, `quick` and `ideas` are replaced as a whole: send all of each. `assistant`
  is merged per key, so that the choices of two owners both count.
- The app ignores a setting that `readCfg` in `web/src/lib/trip.ts` doesn't know.

## Roles

| May | owner | editor | member | viewer | assistant |
|---|---|---|---|---|---|
| read the trip | yes | yes | yes | yes | yes, but not people's devices and sign-ins |
| add and change places | yes | yes | only `done` and `notes`, and translations of `notes` in the trip's languages | no | yes |
| delete a place, or bring one back | yes | one they added; bring back one they deleted themselves | no | no | if `config.assistant.delete` |
| change the trip info (brief) | yes | yes | no | no | yes |
| change settings and languages | yes | no | no | no | if `config.assistant.settings`, but never `config.assistant` itself |
| make their own marks, comments and pin | yes | yes | yes | no | no |
| delete other people's marks, comments and pins | yes | no | no | no | no |
| add photos | yes | yes | no | no | yes |
| people, invitations, devices, sign-in history, export | yes | no | no | no | no |

- **`writeRefusal` in `lib/permissions.ts` is the whole rule for documents**, and the store asks it for every edit. Routes and
  tools add no rules of their own for documents, so the rule can't differ between two ways in. The test
  `test/api/roles.mjs` calls every route and tool as every role: it is the most exact list of who may do what.
- Nobody can delete the settings or the brief.
- An owner whose session has not checked a passkey acts as a viewer (`actingRole`).
- An editor may delete a place that they added, and take that delete back (`POST restore`). Who added and who deleted it is
  what the history says, not the place's `by`, which anyone who edits can write. Their *create* or *set* must not bring back a
  deleted place, and undoing someone else's delete is the owner's.
- An assistant of the whole site (the host connects it) is in a trip an assistant like any other. It gets in when it first
  uses the trip, and an owner can remove it ([more](CONNECTOR.md#the-connector-of-the-site)).
- An assistant's token works only on `/mcp`: not as a cookie and not on `/join`. No other token or cookie works on
  `/mcp`. So an assistant never has more rights than an owner gave it. It never manages people, passkeys or invitations,
  and never deletes a trip.

## Writing
Every edit of a document goes through `write()` in `worker/trip/store.ts`, whether it comes from the app, a script or an
assistant. So each one is checked, stands in the history and reaches the other phones in the same way.

Three things write documents without it, each for a reason:

| Code | Writes | Why not through `write()` |
|---|---|---|
| The import, `worker/routes/import.ts` | whole documents, with their old versions and history | They are not new edits, and must keep who made them and when |
| `purgeMeet`, `worker/routes/meet.ts` | ends expired pins, once a day | Nobody did it, and where someone was must not enter the history |
| `freeSpace`, `worker/trip/space.ts` | removes the data of deleted places | It makes room, so it must not add a history row with a copy of each |

The store is synchronous and does nothing but talk to the database (`DB` in `lib/types.ts`). So nothing can come
between its checks and its writes. Cloudflare allows at most 100 values (`?`) in one statement.

### What a patch can say
`applyPatch` in `lib/merge.ts` applies a patch. The server and the app both use it, so the app shows an edit in the same
way before it is sent.

| Patch | Effect |
|---|---|
| `{name: "New"}` | Sets a field |
| `{note: null}` | Removes a field |
| `{$add: {tags: ["a"]}, $remove: {tags: ["b"]}}` | Changes single items of a list, so that two people's changes both count. For `tags`, `for`, `guests`, `imgs`, `links` and `reels`. Links are compared by `url`, and `$remove` takes the urls |
| `{extra: {km: 12, level: null}}` | Sets and removes the trip's own fields, one by one. Leaving a key out changes nothing: to remove it, send `null` |
| `{tr: {pt: {about: "…", tips: null}}}` | The same for translations, by language and field |
| `{assistant: {delete: false}}` | The same for what assistants may do |

- A field can't be sent whole and in `$add` or `$remove` in one patch.
- When a translated text changes, its old translations are dropped, unless the same patch brings new ones. Otherwise
  people would read a translation of something that no longer stands there.

### The steps of `write()`
All in one transaction. Whatever refuses does so before anything is changed.

1. **Sent before?** If the edit's `x-op-id` is known, nothing is written. The answer has the action of the first time
   and the document *as it is now*. A phone that got no answer can so send an edit again without doing it twice. An id
   that was used for another document is refused with 400, because "done" would lose the new edit. Refused writes are
   not remembered.
2. **May the trip be changed?** 410 when it is deleted; 403 `read_only` when it is archived or an import is running (an
   edit would take a history id that belongs to the archive).
3. **Is the content right?** `checkWrite`.
4. **May this person do it?** `writeRefusal`.
5. **Does it fit what is there?** Creating a document that exists: 409 `exists`. Patching a place that is gone: 404, so
   that a late edit doesn't bring back a deleted place with only one field.
6. **Did someone else change the same text?** See [below](#two-people-change-the-same-text).
7. **Apply it**, and check the whole document (`checkDoc`).
8. **Nothing changed?** Answer `action: "none"`. Nothing is logged or sent to others.
9. **Save** the document, a history row, `seq`, `bytes` and the `x-op-id`.

The history row holds each changed field before and after (long values are cut, lists of people are not) and a snapshot
of the whole document. To *restore* is to write such a snapshot again, as a new change.

### Undoing many changes
An owner can undo everything that one person or assistant changed since some time, or that everyone did
(`worker/trip/undo.ts`). It is for a list that was deleted by mistake, a link in the wrong hands, or an assistant that
misunderstood.
- It works on places, the trip info, the settings and languages. Marks, comments and pins are each person's own, and stay.
- Each document goes back to the last version that isn't meant: usually the one from before. A place that was added goes
  away, one that was deleted comes back.
- **What someone else changed later stays as it is,** and the answer names it. So does a document whose earlier version is no
  longer kept.
- It is all or nothing, in one transaction. Each document goes back through `write()`, so it stands in the history as a
  change of the owner, who can undo it in the same way.

### Two people change the same text
Two people who change different fields both win, because a patch holds only what was touched. For long texts and
settings that is not enough: whoever saves last would remove the other's words. These are guarded (`GUARDED`): every
setting, the brief's `text`, a place's `notes`, and the translations of the last two.

- An edit of a guarded field names the version it started from: the header `x-base-version`, or `base_version` in the
  connector.
- If the field has changed since then, the answer is 409 `conflict`, with `current: {data, version, seq}`. Only guarded
  fields that the edit touches count. So someone who marks a place as done never blocks an edit of its notes.
- If the history no longer has that version, the answer is also `conflict`: nobody can say what changed.
- `x-base-version: 0` says: it has changed since I began. The app sends it when it saw the other change arrive while the
  person was still typing.
- The app then keeps the text of a place or the trip info under *Not saved*, shows both, and the person chooses. What else the edit
  changed is sent again without the text.
- A form of the settings sends the version it was opened with, and only what was changed in it. After a conflict it
  shows both, and waits for the owner: save mine over theirs, or take theirs. Taking theirs concerns only what both
  changed (some settings go together: `TOGETHER` in `web/src/ui/admin/merge.ts`); the rest stays in the form, not saved
  yet.

## Signing in
What keeps a person signed in is the session of their device, never a link. How someone proves who they are is apart
from that (`worker/auth.ts`, `worker/join.ts`, `worker/passkeys.ts`), so that another way can be added without changing
the routes.

**Tokens.** Invitations, session cookies and connector tokens look like `<tripId>~<secret>` (`parseToken`);
that of an assistant of the whole site is `site~<secret>` (`parseSiteToken`). Only the
SHA-256 hash of the secret is stored, so a copy of the database lets nobody in. Each is shown once.

### Sessions and devices
- Each trip has a cookie of its own, `__Host-tm_<tripId>`, and checks it itself. The host's is `__Host-tm_host`. A
  cookie of one trip opens nothing in another.
- A cookie lasts one year from its last renewal, and is renewed while the device is used (at most every 15 minutes). So
  a device that nobody uses for a year is signed out. An owner can make this shorter with `idleDays`.
- When a session has ended, its cookie opens nothing, but the server doesn't take it back: such an answer could arrive
  just after a new sign-in on the same device, and remove the new cookie. Signing out in the app removes it.
- A person has at most `max_devices` devices (`LIMITS.devices`). Signing in again on a device takes no second place.
  When there is no place left:
  - **An invitation** shows a page that says so, and is not used up. After signing one device out, the same link still
    works.
  - **An owner's invitation** is not stopped by the limit, because it is there for phones that were lost. The other
    devices end when the new passkey is made.
  - **An owner who signs in with a passkey** is never locked out: the device unused longest is signed out instead.
  - **An "add a phone" code** is refused with 403 `forbidden`, and is used up. Sign one device out, and make a new code.

### Invitations
- **A personal one** is for one person, works once, and expires. Making a new one ends the one before.
- **The group link** has a role (editor, member or viewer), an end and a largest number of people. There is one at a
  time, and none until an owner makes it.
- Neither can make an assistant. The group link can't make an owner.
- **Looking uses nothing.** GET and HEAD show a page and change nothing, because chat apps open links to make a preview.
  Only the button (POST) uses the invitation. It counts the use and makes the session in one transaction.
- **What the page tells.** Of a link that works: the trip's title, city, dates, colour and kind, who is invited, and who
  invites (from the history, while they are on the trip; never the host). Whoever holds the link can press the button and
  see all of that anyway. The preview tags (`og:`) and the title in the tab are the same for every trip and name nobody.
- **A browser that keeps no cookies uses nothing up.** The page sets a small cookie (`__Secure-tm_test`, for `/join` only,
  one day), and its form says so in a field, `cookies`. A form that comes with the field but without the cookie comes
  from a browser that would not keep the sign-in either: it gets the page again, with what to do. A form without the
  field, from a script, is taken as it is.
- **The language** of someone who comes in for the first time with a personal invitation is the one the page spoke, if
  the owner left it at English and added them in the last 90 days (of someone added earlier, nothing may be left that
  says whether they were in before). Later sign-ins never change it. The group link always takes the page's language.
  The page speaks the best for the browser of the trip's languages and those that come with the app; for a link that
  never was only the latter, so that it doesn't tell whether there is such a trip.
- **The form can be sent twice.** A second press, or loading the page again after the answer got lost, signs the same
  device in again. The form holds a random `once`, and the secret of the session is made of that and the invitation's.
  After that device was signed out, the old form brings nobody back.
- Someone who is in the trip already and opens the group link, or their own personal one, just goes to the trip, also
  when that link is used up or has ended: people open it in their chat again. Someone else's personal invitation signs
  them in as that person: the session that was there ends, after the new one exists.
- To anyone else, an invitation that was used, has expired, was cancelled or never existed gives one and the same page.
  It says how to get in again.

### Add a phone
`POST me/code` makes a code (`CODE`), once usable. Typed on another device, it signs in as the same person. There is one
code per person at a time. It stops working when the device that made it is signed out, so that a lost phone can't bring
itself back. It never brings an owner's rights: an owner confirms with the passkey on the new device.

### Owners and the host need a passkey
A passkey is a key that the person's phone or computer keeps, and opens with a fingerprint, face or PIN (WebAuthn).
Nobody else is asked for one.

**Becoming an owner.** Someone who is to be an owner has `people.owner_until` (7 days, or as long as their invitation
works if that is longer). They keep the role they have until they create a passkey; the first owner of a new trip starts
as a viewer. The passkey, the role and `passkey_at` are saved in one transaction.

**Who may create a passkey** (`whyCreatePasskey` in `worker/trip/people.ts`):

| Session of | Result |
|---|---|
| someone whose `owner_until` still runs | They become an owner |
| an owner who came with an owner's invitation (`enroll`) | It replaces what they had: their older passkeys and other sessions end. This is the way back for an owner who lost their passkey, so it works once |
| an owner with a fresh check | One more passkey |

An "add a phone" code, or an owner's session without a check, is not enough: otherwise whoever holds an unlocked phone
could make themselves a key that lasts.

- `me.passkey` in `GET docs` tells the app what to ask for: `create`, `confirm` (an owner on a session that has checked
  none), or nothing.
- A new passkey can't be made on a device that already has one of this person. After an owner's invitation it can: there
  the new one replaces the old.
- An owner can have several (`MAX_PASSKEYS`) and remove them, but not the last one. A trip always keeps an owner with a
  passkey.
- When the host removes a passkey, every other device of the host is signed out too, because the one that was lost may
  still be signed in.
- A passkey belongs to one trip, or to the host. Removing it in one place touches nothing else. It also belongs to the
  site's address: at another address it doesn't work.

**Asked for again.** These need a fresh check (`isFresh`), because they can't be undone or give someone lasting access.
Otherwise the answer is 403 `passkey_needed`; the app then asks for the passkey and repeats the request.

| In a trip | The host |
|---|---|
| adding an owner or an assistant | deleting a trip |
| changing an owner's role, or giving someone more rights | making an owner's invitation |
| removing a person | adding or removing a passkey, joining a trip |
| a new invitation for an owner, or for someone who is to be one | connecting an assistant, a new address for it, letting it work on every trip |
| a new address (token) for an assistant | |
| adding or removing a passkey | |
| signing everyone out | |
| making room | |
| archiving the trip, or making it active again | |
| starting an export | |
| making a token for the import script | |

**How an answer is checked.** A challenge is 32 random bytes, stored, and valid for `LIMITS.challengeMs`. It is deleted
when it is read, right or wrong, so it can be used once. An answer that comes with too old a check (`passkey_needed`) is
not read: the app asks for the passkey and sends it again, or the device would keep a new passkey that opens nothing.
One for `create` or `confirm` belongs to one session. The checks are: type, challenge, origin, the site's host name (RP
ID), user present, user verified, signature (ES256 or RS256), and a counter that doesn't go back. No attestation is
asked for.

**Signing in with only a passkey.** The passkey's user handle is `<tripId>~<random>`, or `host~<random>`, so it says
itself which trip it is for, and nobody has to type an address. The Registry keeps the challenge and uses it up. The
trip then checks the answer. Every failure is the same 401, and a trip that doesn't exist writes nothing.

**The host's way in, and back.** `POST /setup` with the setup secret gives a session that can only create a host passkey,
within 15 minutes. Each secret makes one passkey (`meta.setup_used` holds its hash); then setup refuses it with 403, until whoever runs the
site sets another one on Cloudflare.
Creating it ends all older host passkeys and sessions, and stands in the host's log. The host can then make an owner's
invitation for any trip; that trip's history shows it. This is also the way back after a change of the site's address.

### The host in a trip
The host isn't in the trips of the site, but can get into each of them. There are two ways, and the host chooses:

- **A visit** (`POST /api/trips/:id/visit`) opens the trip on this device with an owner's rights. The host doesn't become
  one of its people: `sessionOf` gives a person who has no row (`HOST_PERSON`, id `host`), so no list, roster or
  "who is here" names them, and nobody can change or remove them. It writes nothing into the trip's history, only into the
  host's log. What the host then changes stands in the history, by `host`; the app calls that *The site's admin*.
- **Joining** (`POST /api/trips/:id/join-link`) adds one more owner with an invitation, like any other. Everybody sees the
  name in the list of people, the history says that the host gave access, and nobody loses theirs.

A host who is in the trip as somebody other than an owner keeps the host's tools: the visit with `{manage: true}` turns
the session of that device into a visit, and remembers whose it was (`was` in `me`). It is that person's again, with the
rights they have by then, when the host presses *Go on as …* (`DELETE me/visit`), or when the visit ends in another way.
If an owner signed that person out or removed them meanwhile, the device is signed out.

A visit has the host's own passkey check, so "asked for again" works as for an owner: the app shows the passkey to the
site, then visits once more. It ends `HOST_VISIT_MS` after it was last opened, and in every trip and on every device when
the host signs out, signs another of their devices out, removes a passkey, or makes one with the setup secret. During a visit there is no code for another
phone, no passkey of the trip, no "want to go" and no meeting place of one's own, and no import, because the one who
brings a file in becomes its owner.

### What the host sees of all trips
The host's overview shows every trip in numbers without opening it. Each trip's object works them out
(`worker/trip/numbers.ts`): how many people, how many of them used it in the last seven days, owners with a passkey, devices, places, photos and bytes; the changes and
refused devices of the last seven days; when a device was last used and a document last changed; whether an import has
not finished; and its city, dates, colour and titles, for its picture in the list. No names of people, and nothing of what is written in the trip.

The Registry keeps each trip's last answer (`trips.numbers`) for three minutes and then asks again: at most 100 trips in one
request, each for at most six seconds. It asks sooner when the host has opened or joined a trip, or made an invitation for its
owner, and keeps what the page about one trip has just heard. The city, dates, colour and titles are newer still: a trip tells the
Registry when its settings change. A trip that doesn't answer keeps its last numbers, marked `failed`, so that one
broken trip never hides the others. No name of a person is in what the Registry keeps.

Names come only straight from the trips, each time the host asks (`worker/trip/lately.ts`), and nothing of it is kept:
- **the page about one trip:** its people;
- **what happened:** the newest rows of the history of all trips, and the host's own log, in one list. The trips used last
  are asked first, 100 at once, and further ones for as long as they may have something newer than the oldest row
  found: at most 500 of them, and for about eight seconds. (When a trip was used last is known from its numbers, so on
  a site with more than 100 trips what happened in the last three minutes can be missing.) Who did what to what, and
  when. What a change was, and which device it came from, is only in the trip's own history;
- **a search for a person:** those with that name, in all trips.

A deleted trip answers none of these.

### Who is asking, asked again
Reading a request's body takes as long as the sender likes. Meanwhile the person may have been removed, signed out, or
given another role. So a handler that waits (`await`) looks up the caller again after the last wait, in the same stretch
of code as the write, with no wait between them:

| In | Function |
|---|---|
| routes that write documents or photos, and your own language | `callerNow` (`worker/http.ts`) |
| an owner's routes | `ownerCheck` (`worker/trip/people.ts`), mostly through `ownerRoute` (`worker/http.ts`) |
| passkeys | `signedInNow` (`worker/routes/passkeys.ts`) |
| the import | `importer` (`worker/routes/import.ts`) |
| the connector | `stillHere` (`worker/mcp/common.ts`) |

## Life of a trip
`meta.status` is one of `active`, `archived` and `deleted`. The trip's object is the truth; the Registry keeps a copy
for the list. So a change goes to the trip first, then to the Registry, and repeating it does no harm. Once a day the
trip tells the Registry its name, status and look (`report`), so a message between them that got lost is put right. A trip
that is not on the list, and not in the trash, is put back on it then. A new trip is listed first and then made. When
the making was cut off, the same request again (`x-op-id`) finishes it; or the host deletes it from the list.

- **Archived:** everything can be read, no document can be changed (403 `read_only`). People can still leave, choose
  their language, add a phone, use passkeys and fetch photos, and owners can still take access away: sign out a device,
  remove a person, cancel an invitation, sign everyone out. Giving access waits until the trip is active again:
  a group link says so and brings nobody new in, while an invitation of someone who is among the people already works. The
  exact list is `WORKS_WHEN_LOCKED` in `worker/trip/object.ts`. An owner can archive the trip and make it active again
  (`POST status`), and so can the host; deleting is the host's alone.
- **An import is running:** the same, plus the import itself.
- **Deleted:** the API answers 410 `trip_deleted`, and phones remove their copy. `/join` answers its usual "doesn't
  work" page, and `/t/<id>/` leads to `/`. The host can bring the trip back for `TRASH_DAYS`. After that the daily
  clean-up erases it, with photos and history.
- **Epoch:** changes when an import finishes or is cancelled. Then phones fetch everything again. Edits they have not
  sent yet stay.

**The daily clean-up.** An object has one alarm. `worker/trip/object.ts` owns it, and no other file calls `setAlarm`,
because a second one would replace the first. Once a day it runs the functions in `PURGES`: known `x-op-id`s that are
too old, sign-in history over 90 days, ended sessions and invitations, expired pins, and photos that nothing has used
for `LIMITS.opDays` (as long as an edit that names a photo may still wait on a phone).

## Import and export
A whole trip is one zip file. `lib/archive.ts` describes it, writes it and reads it. It holds the documents, photos,
people (names, roles, languages) and the history. It never holds invitations, sessions, passkeys, sign-in history or
pins.

**The import goes into an empty trip**, in steps that can all be repeated, so that one that stopped can go on:
`begin` → `docs` → `history` → photos → `finish`. The routes are in [API.md](API.md#the-steps-of-an-import).

- **Checked before it starts:** every photo's hash, and whether there is room. From `begin` on, the trip takes no edits.
- **One owner.** The new trip has an owner, and so has the archive. They become one person: the signed-in owner takes
  the id, name and language of the archive's owner, so that stays, marks, comments and history still belong to them. Their
  sessions, passkeys and invitations move along.
- **The others come without a way in**, and each needs an invitation. Another owner comes as an editor, because an owner
  needs a passkey. An assistant comes as a removed person, because it needs a new token.
- **The history keeps its ids.** What happened in the new trip before is moved behind it. `seq` counts only documents.
  Ids and versions go up to `LIMITS.number`.
- **The same file again:** while the trip has places, nothing is sent, and the answer is that of the first time, with
  `alreadyImported`. When the places are gone, it can be imported again.
- **Giving up:** `{step: "cancel"}`, in the app *Start with an empty trip*. What the import brought goes, and what it
  replaced comes back. `importTrip` does this by itself when the server refuses something in the file. Cancelling in the
  app also ends the script's token, so that a script that still runs can't begin again.

**The script's token** (the app calls it the *import key*). `scripts/import-trip.mjs` has no passkey. So an owner makes
a token for it (`POST import/token`, only while the trip has no places, or to finish an import that is running). It
opens only this trip's import, for one import, for `LIMITS.importMs`. It can finish the import that it began, and never
starts a second one.

## Limits
In `lib/limits.ts` unless another file is named.

| Name | Value | What it limits |
|---|---|---|
| `LIMITS.tripBytes` | 750 MB | One trip: photos, history and documents together (507 `quota`) |
| `LIMITS.versions` | 10, then 3 | How many of the newest versions of each document stay when a full trip drops old ones |
| `LIMITS.docChars` | 200,000 characters | One document, as JSON |
| `LIMITS.requestBytes` | 250,000 bytes | The body of one edit |
| `LIMITS.photoBytes` | 1,800,000 bytes | One photo |
| `LIMITS.thumbBytes` | 200,000 bytes | Its small version |
| `LIMITS.opDays` | 30 days | How long an `x-op-id` is remembered, and a photo that nothing uses is kept |
| `LIMITS.devices` | 1 to 5, normally 3 | Devices of one person |
| `LIMITS.inviteDays` | 1 to 30, normally 7 | Days an invitation works |
| `LIMITS.challengeMs` | 5 minutes | The time to answer a passkey question |
| `LIMITS.freshMs` | 5 minutes | How long a passkey check counts as fresh |
| `LIMITS.importMs` | 60 minutes | The import token, and the time to fetch the rest of an export |
| `LIMITS.idleDays` | 0 days | `idleDays` of a trip that doesn't set it. 0: never |
| `LIMITS.note` | 80 characters | The note on a pin |
| `LIMITS.comment` | 1,000 characters | One comment |
| `LIMITS.number` | 1,000,000,000,000 | The highest history id and version in an archive |
| `CODE` | 8 characters, 10 minutes | An "add a phone" code |
| `HOST_VISIT_MS` (`worker/trip/sessions.ts`) | 12 hours | How long the host can look at a trip before opening it again |
| `MAX_PASSKEYS` (`worker/passkeys.ts`) | 10 | Passkeys of one owner, or of the host |
| `GROUP_USES` (`worker/trip/invites.ts`) | 1 to 200, normally 20 | People who can join with one group link |
| `TRASH_DAYS` (`worker/trip/object.ts`) | 30 days | How long a deleted trip can be brought back |
| `HOURS` (`worker/routes/meet.ts`) | 1 to 12, normally 3 | Hours a pin stays |
| `RATES.device` (`worker/trip/rates.ts`) | 600 a minute, 5,000 a day | Changes from one device: every request of the trip's API that is not a GET or `POST pack` |
| `RATES.assistant` (the same) | 600 a minute, 5,000 a day | Tool calls of one assistant. `upsert_places` counts each place it is sent |
| `NEW_TRIPS` (`worker/mcp/tools/create.ts`) | 30 a day | Trips that one assistant of the site may make |
| `MAX_ASSISTANTS` (`worker/host/assistants.ts`) | 5 | Assistants of the site |
| `RATES.search` (the same) | 60 a minute, 1,000 a day | Requests for the history with `q`, `who` or `kind`, because each may read all of it |
| `RATES.read` (the same) | 600 a minute, 20,000 a day | What one device asks for: every GET of the trip's API, but for single photos |
| `TRIES.setup` (`worker/host/sign-in.ts`) | 10 in 15 minutes | Wrong setup secrets from one internet address |
| `TRIES.code` (the same) | 10 in 10 minutes | Wrong "add a phone" codes |
| `TRIES.passkey` (the same) | 60 in 10 minutes | Requests for signing in with a passkey. One sign-in makes two (options and answer), so this is 30 sign-ins that fail or are given up |

- Over a rate the answer is 429 `rate_limited`. The app keeps the edit and sends it later. The rates protect the free
  plan's daily limits, which all trips of a site share.
- `TRIES` are counted per internet address, as a hash; for IPv6 per network. A right answer is taken back from the
  count; the wrong ones before it stay.

**A full trip.** `bytes` counts what a trip holds. When a write would go over the limit, the oldest versions in the
history first lose their snapshots (`inBudget` in `worker/trip/db.ts`): of each document the newest 10 stay, or 3 when
that is not enough. Who changed what, and when, always stays. If that frees too little, or less than 1 MB, the answer is
507 `quota`. Deletes always pass. An owner can then make room (`POST admin/free-space`): deleted places, all older
versions, and the photos that only they name go for good.

## Database tables
Each object has its own SQLite database. The statements are `TABLES_SQL` (a trip) and `REGISTRY_SQL` in `lib/tables.ts`.
They are migration 1; the tables below also have the columns that later ones added. A change of the tables is a new entry in `worker/trip/migrations.ts`, or in `worker/registry.ts`,
never a change of an old one, because sites that are online have already run it. An object brings itself up to date on
its first request.

**Rolling back the Worker.** Older code refuses data that a newer migration has changed, so as not to damage it. A
migration that only adds something can say `{sql, worksFrom: n}`: then the code from version `n` on goes on working
(`meta.oldest_schema`, `runMigrations`). Say so only when that code names the columns in its INSERTs and ignores the new ones.

An object without tables is a trip that doesn't exist: it answers 404 and writes nothing.

Times are in ms. Secrets are stored only as hashes (`token_hash`, `code_hash`).

### A trip

| Table | Columns | What |
|---|---|---|
| `meta` | `k`, `v` | Single values: [below](#meta-single-values-of-a-trip) |
| `docs` | `col`, `id`, `data`, `version`, `updated_at`, `deleted`, `seq` | One row per [document](#documents). A deleted one stays, with `deleted` 1 and its data (a pin's data goes), because phones have to hear of it |
| `activity` | `id`, `at`, `who_id`, `who`, `action`, `col`, `doc_id`, `name`, `changes`, `version`, `data` | The [history](#the-history). `data` is the snapshot |
| `blobs` | `id`, `type`, `size`, `created_at`, `data` | Photos: `<id>`, and `<id>-s` for the small one. `data` is the last column, because SQLite can only read a column after it through the whole photo. List photos without reading `data` |
| `people` | `id`, `name`, `role`, `token_hash`, `max_devices`, `lang`, `created_at`, `revoked_at`, `owner_until` | `token_hash`: assistants only; for one of the whole site its own id, which no token fits. `revoked_at`: removed. `owner_until`: until then they become an owner by creating a passkey |
| `sessions` | `id`, `token_hash`, `person_id`, `device`, `created_at`, `last_seen`, `revoked_at`, `passkey_at`, `enroll` | Signed-in devices. `passkey_at`: the last passkey check. `enroll` 1: came with an owner's invitation, and may create the passkey |
| `invites` | `id`, `token_hash`, `person_id`, `role`, `enroll`, `created_at`, `expires_at`, `max_uses`, `uses`, `revoked_at` | A personal one has `person_id`, the group link has `role` |
| `ops` | `op_id`, `at`, `result` | Edits already done, by `x-op-id`. `result` is `{action, col, id}`, not a copy of the document |
| `passkeys` | `id`, `person_id`, `handle`, `public_key`, `alg`, `counter`, `label`, `created_at`, `last_used` | Public keys. `alg`: -7 (ES256) or -257 (RS256) |
| `challenges` | `challenge`, `purpose`, `session_id`, `expires_at` | Passkey questions that wait for an answer. `purpose`: `create:<handle>` or `confirm`. Also `code:<personId>`: which session made that person's code |

### Meta: single values of a trip
All are stored as text.

| Key | Value | Written by, and until when |
|---|---|---|
| `schema_version` | number | How many migrations have run |
| `oldest_schema` | number | The oldest version of the code that still works with this data. Written with `schema_version` |
| `epoch` | random id | Made with the trip. New when an import finishes or is cancelled |
| `host_lang` | language code | The language the host chose in this trip, who has no row in `people` |
| `status` | `active`, `archived` or `deleted` | The host; an owner all but `deleted` |
| `deleted_at` | time | Set when the trip is deleted, removed when it is brought back |
| `erasing` | time | Set just before the trip is erased for good. From then on it can't be brought back |
| `seq` | number | The last change of a document. Uploads and sign-ins don't count |
| `bytes` | number | What the trip holds, for `LIMITS.tripBytes` |
| `importing` | JSON: `{key, seq, last, mark, moved, photos, again?, before?}` | From an import's `begin` to its `finish` or `cancel`. `key` is the archive's fingerprint; the rest is what cancelling needs (`Running` in `worker/routes/import.ts`) |
| `imported` | JSON: `{key, at, result}` | The last import that finished. Lets the same file be recognised |
| `was:<col>/<id>` | JSON: a row of `docs` | A document that a running import replaced, such as the settings. Goes with `finish` or `cancel` |
| `import_token` | JSON: `{hash, person, until, used?}` | The script's token. Goes when an owner cancels the import, or signs everyone out; otherwise in the daily clean-up after `until` |
| `exporting` | JSON: `{session, until}` | Which session may fetch the rest of an export without a new passkey check. Goes in the daily clean-up after `until` |
| `rate:<kind> day <who>` | JSON: `{n, until}` | How often a device or assistant asked today, noted once every 100. Goes in the daily clean-up after `until` |
| `used:<person id>` | time | When an assistant's address was used last, noted at most every 15 minutes. Goes when the assistant gets a new address or is removed |

### The history
A row says who (`who_id`, `who`) did what (`action`) to which document (`col`, `doc_id`), when, and `changes`:
`{<field>: [before, after]}`.

| `col` | `action` |
|---|---|
| `places`, `trip`, `marks`, `comments`, `i18n`, `meet` | `create`, `update`, `delete`, `restore`. A pin's rows have no coordinates and no snapshot |
| `trip` | `import`: an import began. `cleanup`: an owner made room. `archive`, `reopen`: an owner archived it, or made it active again |
| `blobs` | `upload` |
| `people` (only owners see these) | `invite` (someone was added), `joined`, `rename`, `update`, `role`, `passkey`, `new-link`, `end-link`, `revoke`, `unrevoke`, `signin`, `signout`, `blocked` (too many devices), `lockdown` (everyone signed out) |

A search in the history uses `instr`, not `LIKE`: Cloudflare allows only 50 bytes in a `LIKE` pattern.

### The Registry

| Table | Columns | What |
|---|---|---|
| `meta` | `k`, `v` | `schema_version` and `oldest_schema` as in a trip, and `setup_used`: the hash of the setup secret that made the host's passkey. `made_by:<trip id>`: the assistant of the site that made this trip. `all_trips:<assistant id>`: it may work on every trip |
| `trips` | `id`, `name`, `status`, `created_at`, `deleted_at`, `numbers`, `numbers_at` | The list of trips. A copy: the trip's object is the truth. `numbers`: JSON, [what it last said about itself](#what-the-host-sees-of-all-trips), and when it was asked |
| `slugs` | `slug`, `trip_id`, `current` | Page addresses. `current` 0: an old one, which leads to the trip until another trip takes it |
| `codes` | `code_hash`, `trip_id`, `person_id`, `expires_at` | "Add a phone" codes, so that a code can be typed without saying which trip |
| `sessions` | `id`, `token_hash`, `created_at`, `last_seen`, `revoked_at`, `passkey_at`, `enroll`, `device` | The host's devices. `device`: as in a trip, "iPhone · Safari" |
| `log` | `id`, `at`, `action`, `detail`, `trip_id` | The host's sign-ins and recoveries, trips made, opened, joined, archived and deleted. The newest 5,000 |
| `tries` | `k`, `n`, `reset_at` | Counts for `TRIES`. `k` holds a hash, not the internet address |
| `passkeys`, `challenges` | as in a trip | The host's (`person_id` is `host`), and the challenges for signing in with only a passkey (`purpose`: `signin`) |
| `tokens` | `id`, `token_hash`, `name`, `created_at`, `last_used`, `revoked_at` | The assistants of the whole site. `revoked_at` is not used: a removed one is deleted |

## Read but no longer written
Old data can hold these, from the history or an import. New writes never do.

| Old | Now |
|---|---|
| `reels` of a place: codes of Instagram posts | `links`. `reels` is still accepted and shown |
| `by: "claude"` | `by: "assistant"`. Changed when it is written; `byAssistant` knows both |
| `cat: "trip"` | `cat: "stay"`. Still accepted |
| `id`, `_check`, `fav`, `sugg`, `approx` of a place (`REMOVED_FIELDS`) | Nothing. Dropped by a restore |
| `name` and `tr` in the settings | Nothing. Ignored |
