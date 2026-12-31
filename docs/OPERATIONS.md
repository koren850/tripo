# Running a site

For the host. Making a first trip: [NEW-TRIP.md](NEW-TRIP.md). Everything done inside a trip: [GUIDE.md](GUIDE.md).

## The host
**Signed out, or on another device?** Open `/setup` and press **Sign in with your passkey**. No page for visitors links to it.
The passkey is on the devices you made one on, and wherever your password manager keeps them in sync.

The page at your site's address then shows all trips. Press one to open it: you can look at it and manage it like an owner,
and its people don't see you there. What you change stands in its history, as *The site's admin*. Going along? Press **Join the
trip** in it, and create a passkey for that trip: then you are one of its owners. On the same page you make, copy, archive and delete trips, bring one in from a
file, and help an owner who can't get in. **Admin**, at the top, has the site in numbers, what needs your attention, every trip, the log, and who has access ([what is where](GUIDE.md#the-admin-pages)). `/setup` does the most important of these too, in English only, and works even
when nothing else does.
- **A deleted trip:** it can be brought back for 30 days. **Deleted**, at the end of the page → **Bring back**. Then it is erased,
  photos and history included.
- **An owner lost their passkey:** the ⋯ button beside the trip → **Let the owner back in** gives an invitation for them. With
  it they make a new passkey, and the old ones stop working. The trip's history shows that you did it.
- **You lost yours, or somebody else may have it:** [set a new setup secret](NEW-TRIP.md#a-new-setup-secret) and use it on
  `/setup`. The new passkey replaces all older ones, and ends the host's other sessions.
- **Your passkeys and devices:** **Admin** → **Access**. Have two passkeys, on two devices. Removing one signs out the host's
  other devices. A device you no longer have: **Sign out** beside it. That also closes the trips you opened as the admin.
- **What happened:** **Admin** → **Log** has what people do in the trips and what was done as the host, in one list. Of the
  latter it keeps the last 5,000 things. When a trip is erased, its name and
  those of its people go from the log too. (Lines from before December 2026 were kept by the trip's name: if it was renamed
  before the site was updated, the old name stays in them.)
- **Overview** gets its numbers from the trips themselves. They can be 3 minutes old. A trip that doesn't answer is shown with what it
  said last.

## People, invitations and devices
How to invite, change what someone may do, and sign out a phone: [GUIDE.md](GUIDE.md#for-owners). What each role may do
exactly: [SECURITY.md](SECURITY.md#who-can-get-in). What an owner should know besides:
- An invitation works once, for 1 to 30 days. The group link has an end and a largest number of people.
- Each person may use 3 devices, or 1 to 5 if you say so. A new one needs no owner: the person makes a code on the old one.
- A device stays signed in for up to a year after it was last used. **Settings** → **Devices** can sign out unused ones sooner.
- A removed person can be brought back, under **Removed people**. What they added stays either way.
- **A phone or a link may be in the wrong hands?** **People** → **Sign everyone out…**

## An assistant (Claude)
How to connect one: [GUIDE.md](GUIDE.md#connect-claude). Its address is `https://<site>/mcp/<token>`, shown once. Any other app that speaks MCP (Streamable HTTP) works with the same address, or with
`https://<site>/mcp` and the header `Authorization: Bearer <token>`.
- It can read the trip and add and change places and the trip info. An owner can also allow it to delete places, and to
  change settings and translations. It never manages people, invitations or passkeys.
- It works on one trip. Its changes are in the history under its name, and can be undone.
- One for the whole site makes trips too. The host connects it: **Admin** → **Access** → **Connect Claude**. By itself it sees only the
  trips it made; **Also the trips it didn’t make** lets it work on all of them. In each trip it is one of the assistants
  under **People**, where the owner can remove it. Setting a new setup secret ends all of these.
- **People** shows when its address was last used. Leaked? **New address…**: the old one stops working at once.

**From a terminal,** for bulk work: save the address or the token in a file of its own, outside this folder, and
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

### The place search
The app and the connector look places up with [Photon](https://photon.komoot.io), a free service for light use. In the
app each phone asks it. For an assistant the Worker asks, one name a second, and stops for a minute when Photon is busy. When
more than 15 seconds of names are waiting already, it answers at once that it is busy.
For your own Photon server set the variable `PHOTON_URL` (for the Worker) and `GEOCODER` in `lib/geo.ts` (for the app).

## Settings of the Worker
Variables of the Worker on Cloudflare. On your computer they stand in the file `.dev.vars`.

| Variable | Needed | What | Set it with |
|---|---|---|---|
| `SETUP_SECRET` | yes | Opens `/setup` once, for one passkey. At least 20 characters; with fewer, setup stays closed | `npm run setup`, or [by hand](NEW-TRIP.md#a-new-setup-secret) |
| `PHOTO_HOSTS` | no | More sites that assistants may take photos from ([above](#photos-from-other-sites)) | `npx wrangler secret put PHOTO_HOSTS`. (A plain variable from the dashboard is removed by the next `npm run deploy`) |
| `PHOTON_URL` | no | The address of another Photon server ([above](#the-place-search)), e.g. `https://photon.example.org/api/` | `npx wrangler secret put PHOTON_URL` |
| `PUBLIC_HOME` | no | `yes`: search engines may list the page at the site's address ([below](#letting-search-engines-find-your-site)) | `npx wrangler secret put PUBLIC_HOME` |

Everything else is a setting of a trip, in the app: [the list](CONTRACTS.md#settings).

## Letting search engines find your site
Nothing of a site is listed by search engines, until you say so. Then they, and AI assistants that search the web, may
list one page: the one at your site's address, which says what the app does and how to get in. **Trips are never
listed,** whatever you choose here.
```sh
npx wrangler secret put PUBLIC_HOME        # type: yes
```
With it the site also has `/sitemap.xml` and `/llms.txt`. Without it `/robots.txt` asks the crawlers of AI assistants to
stay away completely; with it they may read that one page, and never an invitation. To be listed sooner, add the address in
[Google Search Console](https://search.google.com/search-console) and
[Bing Webmaster Tools](https://www.bing.com/webmasters). To stop it: `npx wrangler secret delete PUBLIC_HOME`.

## Backups
Cloudflare keeps the data safe, but not from mistakes, or from an account that gets lost.
- **One change:** the history, "Put it back to how it was on" a day.
- **All trips at once:** **Admin** → **Trips** → **Save a copy of every trip…** saves one file each. Do it now and then, and before an
  update. The page says when you last did, on this device.
- **A whole trip:** **Settings** → **Export** saves one file with places, photos, people's names and the history. It holds no
  invitations, passkeys or sign-ins. Bring it into any site with **Import a trip**. **The file is as private as the
  trip.**
- **From a script:** `node scripts/import-trip.mjs <site> <file.zip> <token file>` fills an empty trip. How to get its
  one-time token: [MIGRATE.md](MIGRATE.md#5-the-owners-first-sign-in-and-the-import-key).
- **A copy or an import that stopped half-way:** it closes the trip for changes until it is decided. Its owner sees **This
  trip isn’t complete yet** at the top of the list: **Finish the copy** or **Choose the file** (the same one) goes on where
  it stopped; **Start with an empty trip** cancels it, and the trip is as it was before. From a terminal:
  `node scripts/import-trip.mjs <site> --cancel <token file>`.

## A trip that is full
**Settings** → **Stats and storage** shows how much of its 750 MB a trip uses. A full trip first drops the oldest versions
in its history by itself. When that is not enough, nothing can be added until an owner presses **Make room…** there,
which asks for the passkey. It removes for good: deleted places, all older versions, and the photos only they show. What
is on the map stays, and so does the list of who changed what. Export the trip first if you may want something back.

## Updates
Your copy does not update itself. This needs git and Node.js on a computer. It keeps your own changes, and the name of your site. It goes from release
to release: as long as this project has none, `npm run update` says so and changes nothing. (Your trip comes from the first
version of the app? [MIGRATE](MIGRATE.md).)

**You used `npm run setup`:** in the folder of your copy,
```sh
npm run update
npm ci
npm run deploy
```
**You used the button:** the first time, get your copy with the address of the repository in *your* GitHub account:
```sh
git clone https://github.com/<you>/<name>.git
cd <name>
```
Then, each time, in that folder:
```sh
npm run update
npm ci
git push
```
`git push` may ask you to sign in to GitHub: with [Git Credential Manager](https://github.com/git-ecosystem/git-credential-manager) or
[GitHub Desktop](https://desktop.github.com) that is a window in your browser, not a password. Cloudflare then builds the new version by itself. GitHub may offer you newer libraries once a month, as a *pull request* by
Dependabot. You can close it: every release brings its own. To stop them, delete `.github/dependabot.yml` in your copy.

If you and the new version changed the same lines, `npm run update` changes nothing and says where.

Phones get the new version by themselves: they fetch it in the background and use it the next time the app opens. Tables
are changed when a trip is first opened. For up to a minute after a deploy Cloudflare answers with files of the old and
of the new version in turns. Who opens the site for the first time just then may see "Getting the newest version…" for
some seconds: the page loads itself again. Phones that have the app already notice nothing. There is no going back to an
older version after a change of the tables, so export what matters first. The release notes say when that is.

## On a computer that isn't only yours
`npm run setup` and `npx wrangler` sign that computer in to Cloudflare, with more rights than this site needs: Cloudflare's own
page lists them. Whoever uses your account on that computer can then change your site. `npx wrangler logout` ends it. The site
goes on, and the next update asks you to sign in again.

## Closing your site
There is no company to tell. In this order:
1. **Tell the others,** and let everyone who wants a copy have one: an owner can [export](#backups) a trip.
2. **Save a copy of every trip…** for yourself, and open one of the files to see that it is whole.
3. **Delete the site.** This can't be undone, and every trip goes with it: `npx wrangler delete` in the folder of your copy, or
   in the [Cloudflare dashboard](https://dash.cloudflare.com) → *Workers & Pages* → your site → *Settings* → *Delete*.
4. **You used the button?** Your GitHub account also has a copy of the code. It holds no trips. Delete it there if you like.

Phones keep their copy of a trip until the app is removed from them, or its website data deleted. The address is free again
in your account only: nobody else gets it.

**Somebody else is to run it?** They [set up a site](NEW-TRIP.md) of their own, and bring each file in with **Import a trip**. The
address is a new one, so everybody needs a new invitation. Then close yours.

## Free-plan limits
For the whole Cloudflare account, per day until 00:00 UTC (as of December 2026:
[Workers](https://developers.cloudflare.com/workers/platform/limits/), [Durable
Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/)):

| Limit | What uses it |
|---|---|
| 100,000 Worker requests, 100,000 object requests | Opening a trip: a few. A new phone also fetches the photos, many in one request. Pages and code files cost nothing |
| 13,000 GB-s of object time | An object counts while it works, and sleeps while phones are only connected |
| 5 million rows read, 100,000 rows written | A change writes a few rows. Importing a big trip writes thousands: one with 1,000 places and its history about 8,500, a twelfth of the day |
| 5 GB stored, in all | Photos. 750 MB per trip at most, shown under **Settings** → **Stats and storage**. So six trips full to the brim with photos, or hundreds of usual ones. **Admin** says when four fifths are used. More: [a full trip](#a-trip-that-is-full) |

So that one phone or assistant can't use up a day for everyone, each may only do so much in a minute and in a day
(`RATES`): [all limits of the app](CONTRACTS.md#limits).

**Strangers count too.** Whoever keeps loading the site's own address can use up the day's requests without being signed in.
Nothing leaks by that: the site rests until 00:00 UTC.

Over a daily limit the site answers with errors until the next day; phones go on with their own copy and send their
edits later. Nothing is charged on the free plan.
