# Decisions

The big choices in how Tripopotamus is built: for each, what was picked, what else was possible, what the choice gives, and
what it costs. How the parts work is in [ARCHITECTURE.md](ARCHITECTURE.md); the exact rules are in [CONTRACTS.md](CONTRACTS.md).

The app has to do four things at once: a group changes the same map live, it works without signal, the trip stays private,
and one person can run it for free. The choices below are weighed against that. *Other ways* are what one could do instead;
where one of them was really used here, in the first version, it says so.

| Question | Choice |
|---|---|
| [Where does it run?](#1-one-cloudflare-worker-not-a-server-of-its-own) | One Cloudflare Worker, not a server of its own |
| [Where is the data?](#2-one-database-per-trip) | One small database per trip |
| [Who may change it, and how?](#3-one-way-to-write) | One function writes every edit, with a history |
| [What happens without signal?](#4-edits-without-a-connection-and-conflicts) | Edits wait on the phone; only long texts can conflict |
| [How do people get in?](#5-invitations-for-friends-passkeys-for-owners) | One-time invitations, and passkeys for owners |
| [How does AI fit in?](#6-a-connector-for-claude-not-a-chat-in-the-app) | A connector for the assistant people already have |
| [What draws the map?](#7-a-drawn-map-under-pins-of-our-own) | Vector tiles under our own pins |
| [Which language is the code in?](#8-typescript-for-the-app-and-the-server) | TypeScript, for app, server and shared rules |

## 1. One Cloudflare Worker, not a server of its own
**Choice:** one Worker serves the app, the API, the live connections and the connector.

**Other ways:** a Node.js server with a database such as Postgres, on a rented machine or a hosting service. Or what the
first version had: a Cloudflare Pages project and a D1 database for each trip, and a separate Worker for live updates.

**What it gives:** whoever runs a site is a traveller, not an administrator. There is no machine to keep up to date, the free plan is
enough for a group's trip, and one button or command puts it online. In the first version every new trip meant creating
databases and a project in the terminal. Now it is a form in the app.

**The cost:** the server depends on Cloudflare. Durable Objects, which hold the data, have no drop-in replacement
elsewhere, so moving away means rewriting the storage and the live connections. The free plan also has
[daily limits](OPERATIONS.md#free-plan-limits): over one, the site rests until the next day, and phones go on with their
own copy.

## 2. One database per trip
**Choice:** each trip is a Durable Object, a small server with its own SQLite database that does one thing at a time. One
more object, the Registry, holds the list of trips.

**Other ways:** one database for all trips, with a trip id in every row.

**What it gives:**
- A forgotten `WHERE trip_id = …` can't show one group another group's trip, because the other trip isn't in that database.
- Writes to a trip come one after another, so they need no locks.
- Live messages are sent from the place where the data is.
- A trip can be exported, archived or erased as a whole.

**The cost:** there is no single query over all trips. The admin's overview has to ask each trip, so it asks at most 40 in
one request and keeps the answers for three minutes. A change of the tables runs in every trip separately, when it is next
opened. And a trip lives in one place in the world, so a group far from it waits longer for an answer.

## 3. One way to write
**Choice:** every edit goes through one function, whether it comes from the app, a script or an assistant. In one
transaction it checks the content and the person's rights, saves the change, and adds a row to the history with a copy of
the whole document. [Three exceptions](CONTRACTS.md#writing) are written down with their reasons.

**Other ways:** each route checks and saves by itself. Or event sourcing, where the history is the only truth and the
present state is worked out from it.

**What it gives:** the rules can't differ between two ways in, which matters most when one of them is an AI assistant. Any change can
be undone, and undoing is itself a change in the history. Compared with event sourcing, reading stays simple: the present
state is simply there.

**The cost:** the copies take space. A trip may use 250 MB, and a full one drops its oldest copies first. Who changed what,
and when, always stays.

## 4. Edits without a connection, and conflicts
**Choice:** the phone keeps a copy of the trip. An edit shows at once, waits in a queue on the phone, and is sent when there
is a connection. It holds only the fields that were changed.

| Two people change… | What happens |
|---|---|
| different fields of a place | both changes count |
| different items of a list, such as tags | both changes count |
| the same short field, such as the name | the last one saved counts, the other is in the history |
| the same long text or setting | the second person sees both and chooses |

**Other ways:** let the last one win everywhere, which silently loses text. Lock a place while someone edits it, which can't
work without signal. Or use a CRDT library, a kind of data that merges by itself, down to single letters.

**What it gives:** in a trip most edits touch different things, so asking is needed only where someone's words could be lost. A CRDT
always gives a result, but two people's rewrites of one note, merged by letters, may make no sense to either. The server
also has to check rights and content, and can do that easily with an edit that says "this field, this value". Each edit has
an id, so one that is sent twice over a bad connection counts once.

**The cost:** two people can't type in the same note at once, as in Google Docs. And the queue is code of our own, with many
rare cases: closed apps, two tabs, lost answers. So a [test](TESTING.md) plays random stories of several phones and checks
after every step that no edit is lost. How it works: [from an edit to the server](APP.md#from-an-edit-to-the-server).

## 5. Invitations for friends, passkeys for owners
**Choice:** a friend opens a link that works once and presses a button. Owners, and the admin of the site, need a passkey
(fingerprint, face or PIN) as well. Neither has a password or gives an email address.

**Other ways:** accounts with email and password, sign-in with Google or Apple, or a link that keeps working, which the first
version had.

**What it gives:** a friend should be on the map in seconds, without an account. But a link gets forwarded, so it ends after one use,
and it is never enough for the rights that can delete a trip or let people in. Of a passkey the server keeps only the public
key, so a stolen database lets nobody in. There are no passwords to leak and no mails to send.

**The cost:** a passkey belongs to one web address, so a site that changes its address needs new ones. An owner who loses it
needs the admin to let them back in. And trips are not encrypted end to end: whoever runs the site
[can open them](SECURITY.md#who-can-get-in), and the app says so.

## 6. A connector for Claude, not a chat in the app
**Choice:** each site speaks MCP, an open protocol that lets an assistant use tools. Claude, or another app that speaks it,
can research places, plan days and make a whole trip.

**Other ways:** a chat inside the app that calls a language model.

**What it gives:** a chat of our own would need an API key and a bill for whoever runs the site, and that breaks "free". With a
connector people use the assistant they already have. To the server an assistant is one more person with a role: the same
rules, the same history, the same undo. It can't manage people, and deleting places is off until an owner allows it. (In a
trip it made itself, both deleting and settings start switched on.)

**The cost:** it is only for people who have such an assistant, and connecting it takes a few steps. The address holds the
key, because there is no sign-in page (OAuth), so it has to be kept secret like a password. And text on a map could try
to mislead an assistant. Its rights are limited for that reason, but [no wording can rule it out](SECURITY.md#who-can-get-in).

## 7. A drawn map under pins of our own
**Choice:** MapLibre draws the map from OpenFreeMap's vector tiles. Leaflet handles touch, and all pins are one canvas above
it.

**Other ways:** Google Maps or Mapbox, which need a key and an account. Ready-made map pictures, which the first version
used and stored in each trip's database. Or MapLibre alone, for pins too.

**What it gives:** vector tiles hold names as text, so the labels can be in the reader's language. OpenFreeMap needs no key, and a
phone may save an area for offline use. Because the pins don't depend on MapLibre, they and the list still work on a phone
that can't draw the map.

**The cost:** two map libraries have to move together, which takes some code of our own. OpenFreeMap is a free service
without a promise that it stays, so everything about it is in a few files that can be changed for another one.

## 8. TypeScript for the app and the server
**Choice:** the app, the server and the rules they share are all TypeScript. The tests and the scripts for the terminal are
JavaScript.

**Other ways:** what there was until December 2026: an app in TypeScript, and a server and shared rules in plain JavaScript,
with types in comments that the TypeScript compiler checked.

**What it gives:** the app and the server use the same rules, for example for what a place can hold or how an edit is merged. For
the shared files that meant a second, hand-written file of types next to the code, and the two had to be kept equal. Now the
types stand in the code, once, and whoever reads the project needs to know one language for both.

**The cost:** the move touched nearly every file of the server and changed nothing that people see. And types are gone when
the code runs, so whatever comes from outside is still checked by hand-written rules.

## How it was built
- **With Claude.** Nearly every commit was written together with Claude, Anthropic's AI model, and says so.
- **The rules came before the code.** The first version (November 2026) was one site per trip. For the present one, the data,
  the roles and the way of writing were written down first, in [CONTRACTS.md](CONTRACTS.md), and then built part by part. A
  unit test compares that page's tables with the code, so they can't drift apart.
- **Tried like a user would.** Besides [the tests](TESTING.md), twelve simulated travellers, each played by an AI agent, used
  the app. What confused them led to comments on places, clearer times and plainer words.
