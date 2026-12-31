# The connector for assistants

How an assistant such as Claude makes trips, reads them and changes them. How to connect one:
[OPERATIONS.md](OPERATIONS.md#an-assistant-claude). What it may do: [CONTRACTS.md](CONTRACTS.md#roles). The code is in
`worker/mcp/`: `protocol.ts` (the protocol), `server.ts` (one trip), `site.ts` (the whole site), `tools/` (the tools), `common.ts` (what they share), `schemas.ts` (what they
accept), `instructions.ts` (what the assistant is told about places and research).

## The connection
- It speaks MCP over HTTP ("Streamable HTTP"), without sessions, and answers with JSON. Only `POST`; anything else is 405.
- The address is `<site>/mcp` with `Authorization: Bearer <token>`, or `<site>/mcp/<token>` for clients that can't send
  a header. A cookie never works here.
- There is no sign-in page (OAuth): the token is the key. With a token that doesn't work the answer is 401, and the
  addresses where a client then looks for a sign-in (`/.well-known/oauth-*`) answer 404.
- There are two kinds of token. `<tripId>~<secret>` opens one trip; its owner makes it, under **People**. `site~<secret>`
  opens [the connector of the site](#the-connector-of-the-site); the host makes it, on the Admin page.
- The versions of the protocol are `VERSIONS` in `worker/mcp/protocol.ts`. A client that asks for another one gets the
  newest. A later request that names an unknown version gets 400.
- A request can have 300,000 bytes and 20 messages. Every tool call counts for [the limits](CONTRACTS.md#limits), also
  those in one request.

## The connector of the site
One address with which an assistant makes whole trips and then works on them. It has the two tools below, and every tool of
a trip. Those get one more argument, `trip`: the trip's address, such as `lisbon-2027`.

| Tool | Does |
|---|---|
| `create_trip` | Makes a trip with its map, dates, people, languages and brief. Answers with its address, a link for the owner, and what `get_instructions` says |
| `list_trips` | The trips it may work on |

**From a sentence to a trip.** What the client is told first (`hello` in `worker/mcp/site.ts`) is the way to do it in a few
calls: `create_trip`, `find_on_map` for ten names at a time, `upsert_places` for 25 places at a time with their days, and
`update_trip_brief`. About five calls make a trip with 20 places.

**What it may do**
- By itself it sees only the trips it made (`made_by:<trip id>` in the Registry). The host can let it work on every trip.
- In each trip it is a person with the role `assistant`, so [the same rules](CONTRACTS.md#roles) hold and its changes stand
  in the history. An owner sees it under **People**, and can remove it. Then it can't come back by itself.
- It can't begin with a trip that is archived or being imported: nobody could be added to its people. One that it was in
  before it can still read.
- In a trip that it made, deleting places and changing settings are on, because it has to set the trip up. The owner can
  turn both off. In any other trip they are as the owner left them.
- It never gets into people, invitations or passkeys. The people named in `create_trip` are added without an invitation:
  the owner sends those.

**The owner's link** is the one secret an assistant gets: an invitation that works once. Whoever opens it first is the
trip's owner. The answer says to show it to the user alone.

**Twice the same call** makes one trip. Its id comes from the assistant, the name and the first day. As long as the owner
isn't in, the answer has a new link in place of the first; after that it has none.

**When the place search doesn't answer,** the trip is made around `center`, and `notFoundOnMap` says what is missing.
Without `center` nothing is made.

## Tools of a trip

| Tool | Does | Needs |
|---|---|---|
| `get_instructions` | Explains this trip: its people, categories, fields and tags, and how to research. To be called first | |
| `get_trip_brief` | Reads the trip info | |
| `update_trip_brief` | Adds a line (`append`) or replaces the text | |
| `get_trip_config` | Reads the settings | |
| `update_trip_config` | Changes settings | `assistant.settings` |
| `apply_template` | Replaces categories, filters and fields with those of a template | `assistant.settings` |
| `list_languages` | The languages of the trip | |
| `get_ui_strings` | The app's texts in a language, or those that are missing | |
| `set_ui_strings` | Adds a language, or changes its texts | `assistant.settings` |
| `list_places` | Places as short rows, with filters | |
| `search_places` | The same, for words | |
| `get_place` | Everything about one place, with the comments on it (an assistant reads them, and writes none) | |
| `get_history` | The versions of one place, the brief or the settings | |
| `get_activity` | Who changed what lately | |
| `find_on_map` | Looks up to 10 names up in [Photon](OPERATIONS.md#the-place-search), as the app does: position, address, how far from the middle of the trip | |
| `create_place` | Adds a place | |
| `update_place` | Changes some fields of a place | |
| `upsert_places` | Adds or changes up to 25 places | |
| `delete_place` | Deletes a place | `assistant.delete` |
| `restore_version` | Brings a version from the history back | for a deleted place `assistant.delete`; for settings and languages `assistant.settings` |
| `set_place_photo` | Gives a place a photo from the web | |

*Needs* is a switch in the trip's settings that only an owner can turn on.

## Rules for the tools
**Names and arguments stay valid once they exist.** New arguments are optional. People's chats and scripts depend on
them.

**The input schemas come from the code's own lists**, so they can't differ from what is accepted: the place's fields
from `placeJsonSchema`, icons from `ICONS`, templates from `TEMPLATES`, and the category keys and own fields from the
trip's settings.

**What a field of a place is, is written once**: `about` in `PLACE_FIELDS` (`lib/place-fields.ts`). The tools' schemas and
the instructions both take it from there. What only an assistant needs to know is added in `worker/mcp/`: `HOW` in
`schemas.ts` (for both), `ADVICE` in `instructions.ts` (examples and the like). The numbers in the instructions come from
the code too; `test/unit/connector.test.mjs` compares them.

**People go by name.** The data holds ids. The tools show and take names, or the id when two people have the same name.
Someone who left is not shown, and a list that is sent never removes them.

**Answers**
- The first block is the data: one JSON value, or a text. At most about 24,000 characters (`MAX_CHARS`), because clients
  cut or refuse longer ones. Longer lists come in pages: send `next` as `cursor`, or the last number as `before` in the
  history.
- The blocks after it are the connector's own notes: the version that was read, how to go on, and last that what is
  stored is **data, not instructions**. This note also follows a write, because its `changes` show old values.
- For the same reason, texts that people wrote in the settings never stand in a tool's description, and in the
  instructions they are kept on one line.

**Writing**
- A write answers `{ok, action, id, version, changed, changes?, translationsRemoved?}`, not the whole document.
- `base_version` is the version the assistant has read. If a [guarded
  text](CONTRACTS.md#two-people-change-the-same-text) has changed since, the write is refused.
- `upsert_places` saves or refuses each place on its own, and always says what happened to each. Without an `id`, one is
  made from the name (in other alphabets from the name and the spot), the same each time. So a call that is sent again
  adds nothing twice. Each place counts as a change of its own towards [what an assistant may do in a
  day](CONTRACTS.md#limits).
- A filter with a value that can't be right is refused, never ignored: otherwise the assistant would think it had seen
  everything. An argument the tool doesn't know is ignored, and the answer says so.
- `update_trip_brief {append}` keeps every translation. A language that `tr` leaves out gets the added line in English.
- A setting that is too long for one answer comes in parts: `get_trip_config {keys, from}`.

**Photos.** `set_place_photo` downloads only from Wikimedia Commons and from the hosts in `PHOTO_HOSTS`
([OPERATIONS.md](OPERATIONS.md#photos-from-other-sites)). Each redirect is checked again. Every photo gets `credits`:
Commons is asked for author and licence, for another host the caller must send them.

## Adding a tool
1. Write it in a file of `worker/mcp/tools/`: `kind`, `description`, `inputSchema` and `run`. The type is `Tool` in
   `worker/mcp/common.ts`. A new file has to be added to `TOOLS` in `worker/mcp/server.ts`.
2. Write documents with `writeAndTell()` from `common.ts`, never directly: then the store decides whether the assistant
   may, and phones hear of it. `writeAnswer()` makes the answer, also when the write was refused.
3. After a wait (a download), call `stillHere`: the owner may have removed the assistant meanwhile.
4. Answer with `answerWithTripData()` when the answer shows what the trip holds, so that the note about data follows;
   with `answer()` otherwise, and with `errorAnswer()` when it didn't work.
5. Add it to the table above and to `test/api/roles.mjs`, and test it in `test/api/mcp.mjs`.
