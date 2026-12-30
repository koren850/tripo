# How it is protected

What the app does to keep a trip private, and what it can't do. To report a hole: [SECURITY.md](../SECURITY.md). Which
outside services see what: [PRIVACY.md](../PRIVACY.md). The exact rules: [CONTRACTS.md](CONTRACTS.md#signing-in).

## Who can get in
- **Nobody without a session of that trip.** Each trip has its own cookie (`__Host-`, `HttpOnly`, `Secure`,
  `SameSite=Lax`) and checks it itself. A cookie of one trip opens nothing in another.
- **An address is not a key.** `/lisbon-2027/` answers a stranger the same way whether or not that trip exists.
- **Invitations:** they work once and expire (7 days, or 1 to 30). Opening or previewing one uses nothing; the Join button
  does. The group link is off until an owner makes one, has an end and a cap, and never makes an owner.
- **The host can open every trip:** they see and manage each trip of the site, with an owner's rights, without being one of its people. The
  people of the trip don't see that; what the host changes stands in the history. Such a visit needs the host's passkey,
  ends 12 hours after it was last opened, and ends at once when the host signs out or removes a passkey. The page of an invitation, **People**
  and [PRIVACY.md](../PRIVACY.md) say so. The host can also join a trip, as an owner whom everybody sees.
- **Owners and the host need a passkey:** WebAuthn, with fingerprint, face or PIN. Until it exists, an owner can only
  look. It is asked for again, at most five minutes old, before: deleting a trip, an export, making or removing an
  owner, a new invitation for an owner, removing a person, giving someone more rights, making an assistant's address,
  making an import key, adding or removing a passkey, signing everyone out, making room, archiving the trip or making it active again.
  Adding people who can edit, and a link for a group, does not ask again: it is an owner's daily work, and nobody becomes an owner by it.
- **After a passkey is removed,** that owner's other devices stay signed in, but can only look until a passkey is checked there. To sign
  them out: **People** → the person → **Sign out** beside each.
- **Devices:** 3 per person (1 to 5). The owner sees them and can sign any of them out, which takes effect at once.
- **Assistants:** they have an address of their own that only works for the connector. They can never manage people, passkeys
  or invitations, or delete a trip. Deleting places and changing settings are off until the owner allows them.
- **Assistants of the site:** such a one is connected by the host, with a passkey. It can make trips, and works on those it made;
  on the others only if the host allows it. In a trip it made it may also delete places and change settings, until the owner
  turns that off. For a new trip it gets the owner's invitation, to hand to the user: treat that chat as private until the
  link has been used. The owner sees it under **People** and can remove it.
  It gets into no trip unseen: one that is archived, and that it was never in, stays closed to it.
- **An assistant with every trip can carry things from one to another.** What people write in a trip is told to it as
  data, not as instructions, but no wording can guarantee that a cleverly written text never misleads it. So allow every
  trip only if you trust the people in all of them. Otherwise leave it at the trips it made, or let an owner connect an
  assistant to one trip alone.

| May | Owner | Can edit | Can mark and comment | Can only view | Assistant |
|---|---|---|---|---|---|
| Add and change places | yes | yes | done and notes | no | yes |
| Delete a place, or bring one back | yes | only what they added; bring back what they deleted | no | no | if allowed |
| Trip info | yes | yes | no | no | yes |
| Settings, languages | yes | no | no | no | if allowed |
| Own "want to go", comments and meeting place | yes | yes | yes | no | no |
| People, invitations, sign-in history | yes | no | no | no | no |

`writeRefusal` in `lib/permissions.ts` is the whole rule for documents, and the store asks it for every edit. The test
`test/api/roles.mjs` calls every route and every tool as every role.

## What is stored
- Only SHA-256 hashes of invitations, sessions, codes and assistants' addresses. Of passkeys, only the public key. A
  copy of the database lets nobody in.
- Each trip is a database of its own (a Durable Object), on the host's Cloudflare account. **The host, and Cloudflare,
  can read it:** trips are not encrypted end to end.
- Sign-in history keeps the kind of device and the time, for 90 days. No city and no internet address.
- Logging is off (`observability` in `wrangler.jsonc`), because addresses in logs would hold invitations.

## Protections
- **Other websites:** everything that changes something, and the live connection, must come from the site's own pages
  (`Origin`, `Sec-Fetch-Site`), besides `SameSite` cookies.
- **Headers:** a strict Content-Security-Policy (scripts only from the site, no framing; only the map and search hosts
  may be asked). Inline styles are allowed, inline scripts are not. Also HSTS,
  `nosniff`, `X-Frame-Options`, `Permissions-Policy`, `noindex` (except the pictures of the app, and the home page if the
  host [allows it](OPERATIONS.md#letting-search-engines-find-your-site)). Files are served without running the Worker, so the
  list is in two places, and a test checks that both are equal.
- **Untrusted text:** it is shown as text, never as HTML. Links are used only if they are `http` or `https`.
- **Photos** are checked by their first bytes (JPEG, PNG, WebP) and come only from the site itself.
- **The server fetches almost nothing:** short Google Maps links, only from Google's own hosts and only for where they
  lead, and photos for the assistant from a short list of hosts.
- **Running the site:** no page for visitors leads to it. The setup secret works once, for one passkey, so afterwards only the host's
  passkey, or someone who can change the Worker on Cloudflare, gets in as the host.
- **Guessing:** wrong setup secrets, codes and passkeys are limited per internet address. Without a setup secret of 20
  characters, setup stays closed.
- **Sizes:** those of documents, requests, photos and trips are limited.
- **History:** nobody can change it from the app, and an assistant can't erase any of it. An owner who makes room erases
  old versions, after the passkey; who changed what, and when, stays.
- **A shared address:** all trips of a site are on one address. A flaw in the app that let foreign code run would reach
  all trips open on that phone. The strict policy above is the protection, and tests check that trips stay apart.

## If a link or a phone is lost
- **A phone:** **People** → the person → **Sign out** beside that device. The trip is removed from it when it next connects. **What it
  saved stays readable until then,** for someone who can unlock it.
- **An invitation:** **People** → the person → **Cancel the invitation**; the group link: **Turn it off**. An assistant's address:
  **People** → **New address…**
- **Not sure what leaked:** **People** → **Sign everyone out…**, if you like with the assistants' addresses. Owners come
  back with their passkey, the others with a new invitation.
- **The setup secret:** it makes one passkey and is worth nothing after that. If it leaked before you used it, or a host
  passkey is in wrong hands: [set a new one](NEW-TRIP.md#a-new-setup-secret), and use it on `/setup`. The new
  passkey ends all older host passkeys and sessions.
