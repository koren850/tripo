# Running a site

For the host, and for owners who want to know more. Making a first trip: [NEW-TRIP.md](NEW-TRIP.md). The tests:
[TESTING.md](TESTING.md).

## The host
The page at your site's address shows your trips. There you make, copy, archive and delete them, bring one in from a
file, and help an owner who can't get in. `/setup` does the most important of these too, and works even when nothing
else does.
- **A deleted trip** can be brought back for 30 days. Then it is erased, photos and history included.
- **An owner lost their passkey:** the trip's menu → *The owner can't get in* gives an invitation for them. With it they
  make a new passkey, and the old ones stop working. The trip's history shows that you did it.
- **You lost yours:** set a new setup secret (next line), and open `/setup` with it. The new passkey replaces all older ones, and ends other
  sessions of the host.
- **Change the setup secret:** `npx wrangler secret put SETUP_SECRET`, at least 20 characters. Each one makes one passkey.

## People, invitations and devices
All in the app: the **⋯** button at the top of the list → **People**. The same menu has Trip info, and Settings for
owners (with the history in it) or Activity for the others. Owners can:
- **invite someone** (works once, 1 to 30 days) or **make a group link** (what they may do, an end, a largest number);
- change what someone may do, their name, language, and how many devices they may use (1 to 5, normally 3);
- **sign out** one device or all of someone's, or **remove** a person. What they added stays, with their name. They can
  be brought back;
- **sign everyone out**, when a phone or a link may be in the wrong hands.

What each role may do: [SECURITY.md](SECURITY.md#who-can-get-in). A new phone needs no owner: the person makes a code on
the old one (*Add a phone*). A device stays signed in for up to a year after it was last used, unless an owner sets a
smaller number of days.

## An assistant (Claude)
**People → Add an assistant…** makes its address, shown once: `https://<site>/mcp/<token>`. In Claude: Settings →
Connectors → Add custom connector. Any other app that speaks MCP (Streamable HTTP) works with the same address, or with
`https://<site>/mcp` and the header `Authorization: Bearer <token>`.
- It can read the trip and add and change places and the trip info. An owner can also allow it to delete places, and to
  change settings and translations. It never manages people, invitations or passkeys.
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
An assistant can add photos only from Wikimedia Commons, with their author and licence. To allow more sites, set the
Worker's variable `PHOTO_HOSTS`, e.g. `images.example.org, *.example.net`. For those the assistant must send the
`credit` itself, so add only sites whose photos you may use.

## Settings of the Worker
Variables of the Worker on Cloudflare. On your computer they stand in the file `.dev.vars`.

| Variable | Needed | What | Set it with |
|---|---|---|---|
| `SETUP_SECRET` | yes | Opens `/setup`. At least 20 characters; with fewer, setup stays closed | `npm run setup`, or `npx wrangler secret put SETUP_SECRET` |
| `PHOTO_HOSTS` | no | More sites that assistants may take photos from ([above](#photos-from-other-sites)) | `npx wrangler secret put PHOTO_HOSTS`. (A plain variable from the dashboard is removed by the next `npm run deploy`) |
| `PUBLIC_HOME` | no | `yes`: search engines may list the page at the site's address ([below](#letting-search-engines-find-your-site)) | `npx wrangler secret put PUBLIC_HOME` |

Everything else is a setting of a trip, in the app: [the list](CONTRACTS.md#settings).

## Letting search engines find your site
Nothing of a site is listed by search engines, until you say so. Then they, and AI assistants that search the web, may
list one page: the one at your site's address, which says what the app does and how to get in. **Trips are never
listed**, whatever you choose here.
```sh
npx wrangler secret put PUBLIC_HOME        # type: yes
```
With it the site also has `/sitemap.xml` and `/llms.txt`. To be listed sooner, add the address in
[Google Search Console](https://search.google.com/search-console) and
[Bing Webmaster Tools](https://www.bing.com/webmasters). To stop it: `npx wrangler secret delete PUBLIC_HOME`.

## Backups
Cloudflare keeps the data safe, but not from mistakes, or from an account that gets lost.
- **One change:** the history, *Restore*.
- **A whole trip:** Settings → Export saves one file with places, photos, people's names and the history. It holds no
  invitations, passkeys or sign-ins. Bring it into any site with *Bring in a trip*. **The file is as private as the
  trip.**
- **From a script:** `node scripts/import-trip.mjs <site> <file.zip> <token file>` fills an empty trip. How to get its
  one-time token: [MIGRATE.md](MIGRATE.md#5-the-owners-first-sign-in-and-the-import-key).
- **A copy or an import that stopped half-way** closes the trip for changes until it is decided. Its owner sees *This
  trip isn't complete yet* at the top of the list: *Finish the copy* or *Choose the file* (the same one) goes on where
  it stopped; *Start with an empty trip* cancels it, and the trip is as it was before. From a terminal:
  `node scripts/import-trip.mjs <site> --cancel <token file>`.

## A trip that is full
Settings → *Numbers and storage* shows how much of its 250 MB a trip uses. A full trip first drops the oldest versions
in its history by itself. When that is not enough, nothing can be added until an owner presses **Make room…** there,
which asks for the passkey. It removes for good: deleted places, all older versions, and the photos only they show. What
is on the map stays, and so does the list of who changed what. Export the trip first if you may want something back.

## Updates
```sh
npm run update      # the newest release, with your own changes kept. If both touched the same lines, it changes nothing and says where
npm ci
npm run deploy      # or git push, when Cloudflare builds your site from GitHub (the button)
```
Phones get the new version by themselves: they fetch it in the background and use it the next time the app opens. Tables
are changed when a trip is first opened. For up to a minute after a deploy Cloudflare answers with files of the old and
of the new version in turns. Who opens the site for the first time just then may see "Getting the newest version…" for
some seconds: the page loads itself again. Phones that have the app already notice nothing. There is no going back to an
older version after a change of the tables, so export what matters first. The release notes say when that is.

## Free-plan limits
For the whole Cloudflare account, per day until 00:00 UTC (as of December 2026:
[Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable
Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)):

| Limit | What uses it |
|---|---|
| 100,000 Worker requests, 100,000 object requests | Opening a trip: a few. A new phone also fetches the photos, many in one request. Pages and code files cost nothing |
| 13,000 GB-s of object time | An object counts while it works, and sleeps while phones are only connected |
| 5 million rows read, 100,000 rows written | A change writes a few rows. Importing a big trip writes thousands: not several of them in one day |
| 5 GB stored, in all | Photos. 250 MB per trip at most, shown under Settings → *Numbers and storage*. More: [a full trip](#a-trip-that-is-full) |

So that one phone or assistant can't use up a day for everyone, each may only do so much in a minute and in a day
(`RATES`): [all limits of the app](CONTRACTS.md#limits).

Over a daily limit the site answers with errors until the next day; phones go on with their own copy and send their
edits later. Nothing is charged on the free plan.
