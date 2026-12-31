<h1 align="center">Tripopotamus</h1>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/tripo-3d-still.png">
    <img src="docs/brand/tripo-3d.gif" width="240" alt="Tripo, a bored-looking yellow hippo toy with red headphones, one raised eyebrow and two square teeth">
  </picture>
</p>

<p align="center"><b>One map for your whole trip, shared with everyone who is going.</b><br>Free, private, and it works without signal.</p>

<p align="center">
  <a href="#what-is-it">What is it?</a> ·
  <a href="#how-does-it-work">How does it work?</a> ·
  <a href="#set-it-up">Set it up</a> ·
  <a href="#you-were-invited">I was invited</a> ·
  <a href="docs/GUIDE.md">Guide with pictures</a>
</p>

## What is it?
Planning a trip with friends usually ends in a long chat full of links. Tripopotamus puts it all on one map: the places you
want to see, where each of you sleeps, what is planned for which day, and what you have already done. Everyone opens the
same map on their own phone.

It works for one person or forty, for a city weekend, a hike, a road trip, a beach or ski week.

<p align="center">
  <img src="docs/shots/map-phone.webp" width="32%" alt="A phone with the map of a trip on top and the nearest places below it">
  <img src="docs/shots/day-phone.webp" width="32%" alt="The row of days with Today pressed. Below it the apartment for that night, then what comes next with its times">
  <img src="docs/shots/place-phone.webp" width="32%" alt="One place: how far it is to walk, who wants to go, its picture, opening hours and a tip">
</p>
<p align="center"><sub>The map and what is near · the plan for today · one place. All trips and people in the pictures are invented.</sub></p>

- **Everyone sees the same map.** Someone adds a place or ticks it off, and the others see it at once.
- **It works without signal.** Your phone keeps the places and photos, and you can save the map too: one area, up to about
  70 km across (less in the far north: about 50).
- **Friends need no app store and no account.** They open a link and press **Join the trip**.
- **Mistakes can be undone.** Changes are kept in a history, and older versions can be brought back.
- **It speaks fifteen languages,** and each person chooses their own. All but English are
  [translated by machine](translations/README.md): corrections are welcome.

<p align="center"><b><a href="docs/shots/tour.mp4">▶ Watch the tour</a></b>, a good minute, without sound · <a href="docs/GUIDE.md#the-tour">the same in words</a></p>

**Tripo or Tripopotamus?** Both. The app is called Tripopotamus, Tripo is its hippo, and `tripo` is the short name of this
repository.

## How does it work?
There is no company and no central website. **One person sets up a site of their own,** for free, and invites the others.

1. **You put your own copy online.** It runs on Cloudflare, a company that hosts websites and has a free plan.
2. **You make a trip,** and add the first places.
3. **You send your friends a link.** They press **Join the trip**, and the map is on their phone.
4. **Everyone plans together.** What one person changes, the others see at once. Without signal, changes wait on the phone
   and are sent when you are back online.

```mermaid
flowchart LR
  you["Your phone"] <--> site
  friends["Your friends' phones"] <--> site
  claude["Claude, if you like"] <--> site
  site["<b>Your site</b><br>the app and your trips,<br>on your free Cloudflare account"]
```

One site can hold many trips. Only the people you invite to a trip, and you as the one who runs the site, can open it.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/live-still.webp">
    <img src="docs/shots/live.webp" width="600" alt="Two phones with the same place open. Ben presses We've been here on his, and the same button lights up on Mia's phone">
  </picture>
</p>
<p align="center"><sub>Ben says that they have been to a place. Mia's phone shows it without a touch.</sub></p>

**Would a shared Google map do?** Often, yes: for a list of pins that all of you can edit, it is enough and there is nothing to
set up. This is for when you also want the days and times, who wants to go where, what is done, and all of it without signal.

## Set it up
It takes about a quarter of an hour, costs nothing, and needs no card. You need:
- a free [Cloudflare account](https://dash.cloudflare.com/sign-up) and a free [GitHub account](https://github.com/signup),
- a phone or computer that you unlock with a fingerprint, face or PIN,
- a password manager, to make and keep one long password.

Just curious? [Look at it on your computer first](#look-at-it-first-on-your-computer).

### 1. Put it online
[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/koren850/tripo)

1. Press the button and sign in to Cloudflare. It asks to connect your GitHub account, where your copy of the code goes. That
   copy can be private.
2. **Choose a name.** It becomes part of your address. Choose it well: changing it later means that everyone has to sign in again.
3. **For `SETUP_SECRET`,** paste a new password of 20 characters or more, and save it in your password manager.
4. Press *Create and deploy*, and wait some minutes. No address, or a red *Failed*?
   [What to do](docs/NEW-TRIP.md#at-cloudflare).

**You should see:** your address, like `https://<name>.<you>.workers.dev`. (`<you>` is the name of your Cloudflare account's
own part of workers.dev.)

<details>
<summary>Rather from the terminal, without a GitHub account?</summary>

You need [Node.js](https://nodejs.org) 22.19 or newer and [git](https://git-scm.com).
```sh
git clone https://github.com/koren850/tripo.git
cd tripo
npm run setup
```
It asks for a name, opens your browser so that you sign in to Cloudflare, and ends with "Your site is ready", your address
and the setup secret. The secret is shown only once: save it in your password manager.
</details>

### 2. Make your key and your first trip
1. Open your address **with `/setup` at the end.** (A new one can need a few minutes.) Paste the secret from step 1 and press **Continue**.
2. Press **Create your passkey**. Your device asks for your fingerprint, face or PIN. From now on that is how you sign in,
   instead of a password.
3. Press **Make your first trip**, and say where, when, and what kind of trip.
4. It asks for a passkey once more. That is right: the first is for the site, and each trip has its own.

**You should see:** the map of that place, and a short list of first steps.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/setup-still.webp">
    <img src="docs/shots/setup.webp" width="300" alt="On a phone: the address with /setup at the end is open, the setup secret is pasted and Continue pressed, then Create your passkey, then Make your first trip. The app asks where the trip goes">
  </picture>
  &nbsp;
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/first-trip-still.webp">
    <img src="docs/shots/first-trip.webp" width="300" alt="On a phone: Where to? Porto. When? Six days in April. What kind of trip? City trip. A name for the trip and yours, a passkey, and the map of Porto opens with a list of first steps">
  </picture>
</p>
<p align="center"><sub>From the setup secret to the first question · making a trip</sub></p>

### 3. Add places and invite your friends
**⋯** is the round button at the top of the list.
1. **Add where you stay,** then a few places: press **+** and search, or paste a Google Maps link.
2. **Invite:** **⋯** → **People** → **Invite someone**, and send the link. For a whole group, make one link for all.
3. **Did you set it up on a computer?** To get the trip on your phone: **⋯** → **People** → **Show a code**. Open your address on
   the phone and type the code under **I have a code**.

That's all. Stuck? [What you see, and what to do](docs/NEW-TRIP.md#when-something-goes-wrong). Every step in more detail:
[NEW-TRIP.md](docs/NEW-TRIP.md).

## Look at it first, on your computer
This opens an invented trip to Lisbon. It runs only on your computer, and needs no account.
You need [Node.js](https://nodejs.org) 22.19 or newer, [git](https://git-scm.com), and Chrome, Edge or Firefox. In a terminal
(on Windows: *Command Prompt*):
```sh
git clone https://github.com/koren850/tripo.git
cd tripo
npm run demo
```
The first time takes some minutes. Then it gives you three links: open the first, press **Join the trip**, and you are Ben. Open
the second in a private window, and you are Mia. Mark a place as done in one, and watch the other. The third is for Anna, the
owner, who also sees the settings: it asks you to make a passkey. Ctrl+C stops it.

## You were invited?
You don't have to set up anything.
1. **Open the link,** on the phone you will take with you, and press **Join the trip**.
2. **Put it on your home screen.** Android: ⋮ → *Install app*. iPhone: *Share* → *Add to Home Screen*. The new icon on an
   iPhone asks once for a code, which you get in the browser under **⋯** → **People** → **Show a code**.
3. **Before you leave, on Wi-Fi,** press **Save map offline** and then **Save**.

Everything else, with pictures: [Using a trip](docs/GUIDE.md).

## Let Claude do the work
You don't need it, but Claude can make a whole trip from one sentence:

> Make a trip to Lisbon for four friends, 10 to 15 April. We like good food and viewpoints.

It puts the places on the map, spreads them over the days, and gives you a link. Connect it once, under **Admin** → **Access** →
**Connect Claude**: [step by step](docs/GUIDE.md#make-a-trip-with-claude). It can also
[help with a trip you already have](docs/GUIDE.md#connect-claude). What Claude reads of your trips goes to Anthropic, under the
terms of your Claude account.

<p align="center">
  <img src="docs/shots/one-sentence.webp" width="98%" alt="Three phones. Connect Claude on the Admin page, with the address, whose key is covered here. The link opens a page that says: You’re invited, Anna. Lisbon in April. Then the trip is open, with eight places on the map and the days in a row above the list">
</p>

## Good to know
**What does it cost?** Nothing, on Cloudflare's free plan (as of December 2026). A group's trip stays far below its limits.
If you do reach a daily one, the site pauses until the next day, and phones go on with their own copy.
[The limits](docs/OPERATIONS.md#free-plan-limits).

**Who can see my trip?** The people you invite, and whoever runs the site. The makers of this app see nothing, and there are
no ads and no tracking. Your phone asks two outside services, one for the map and one for the place search.
[Who sees what](PRIVACY.md).

**Is it secure?** Invitations for one person work once, and owners sign in with a passkey. But it is a hobby project, and
nobody has paid for a security review. Everyone on a trip can read everything in it, so leave out door codes and passport
numbers.
[How it is protected](docs/SECURITY.md) · [found a hole?](SECURITY.md)

**Which phones?** iPhones from iOS 16.4, and phones and computers with a Chrome, Edge or Firefox from 2022 or newer. To set up a
site you need a newer one. [Exact versions](docs/GUIDE.md#phones-and-browsers).

**Does it send notifications?** No. What is new waits in the app: a yellow number on **⋯**, and **What’s new** behind it.

**Backups and updates?** Now and then save a copy: one trip with **Settings** → **Export**, or all of them with **Save a copy of
every trip…** under **Admin** → **Trips**. The version you have is in the file `package.json` of your copy. Your site does not update itself, and
updating needs git and Node.js on a computer: [how to update](docs/OPERATIONS.md#updates).

### What it is not
Not a route planner with directions (a button opens the place in your maps app), not a booking or budget app, and not a
public website where strangers sign up. It runs on Cloudflare only: not on a server of your own, and not in Docker
([why](docs/DECISIONS.md)).

## For developers
One Cloudflare Worker serves the app (React, TypeScript, Leaflet and MapLibre), the API, the live connection and the connector for
Claude. Each trip is a SQLite database of its own, in a Durable Object. Phones keep a full copy, put edits in a queue, and
the server merges them field by field, so two people can change one place without a signal. The rules for data and rights
stand once, in `lib/`, and app and server share them. Unit tests, tests of every route as every role, and tests of the app
in a real browser run without touching anything real.

Nearly all of the code was written with Claude, Anthropic's AI model, and the commits say so. What to build, the choices and
the last word are a person's. [Why it is built this way](docs/DECISIONS.md) ·
[how it fits together](docs/ARCHITECTURE.md) · [how to change it](CONTRIBUTING.md)

## More
| I want to… | |
|---|---|
| use a trip, as a friend, owner or host | [GUIDE](docs/GUIDE.md), with pictures and [four examples](docs/GUIDE.md#four-examples) |
| set up a site, or fix a problem | [NEW-TRIP](docs/NEW-TRIP.md) |
| make a really good map | [BUILD-A-MAP](docs/BUILD-A-MAP.md), and recipes in [HOW-TO](docs/HOW-TO.md) |
| look after my site | [OPERATIONS](docs/OPERATIONS.md) |
| know why it is built this way | [DECISIONS](docs/DECISIONS.md) |
| change the code | [CONTRIBUTING](CONTRIBUTING.md), then [ARCHITECTURE](docs/ARCHITECTURE.md), [CONTRACTS](docs/CONTRACTS.md), [API](docs/API.md), [CONNECTOR](docs/CONNECTOR.md), [APP](docs/APP.md), [TESTING](docs/TESTING.md); [AGENTS](AGENTS.md) for AI assistants |
| ask or report something | [Open an issue](https://github.com/koren850/tripo/issues), without names, links or pictures of a real trip |

## Licence
[AGPL-3.0](LICENSE). You may use, change and share it. If you run a changed version for others, you must offer them its
source code. Made with the work of many others: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Map data ©
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, arranged by
[OpenMapTiles](https://www.openmaptiles.org/), served by [OpenFreeMap](https://openfreemap.org).
