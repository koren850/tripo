<h1 align="center">Tripopotamus</h1>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/tripo-3d-still.png">
    <img src="docs/brand/tripo-3d.gif" width="240" alt="Tripo, a bored-looking yellow hippo toy with red headphones, one raised eyebrow and two square teeth">
  </picture>
</p>

<p align="center">A friendly shared map for group trips.</p>

Tripopotamus is one private map that everyone on a trip shares: the places you want to see, where each of you sleeps,
and what is done, live on every phone, also with no signal. It works for one person or forty, for a city weekend, a
hike, a road trip, a beach or ski week. You run your own copy, free, on Cloudflare.

<p align="center">
  <a href="#try-it-on-your-computer-no-account">Try it</a> ·
  <a href="#put-it-on-your-own-free-cloudflare-account">Put it online</a> ·
  <a href="#you-were-invited">I was invited</a> ·
  <a href="#when-you-get-stuck">When you get stuck</a> ·
  <a href="#more">Guides</a> ·
  <a href="CONTRIBUTING.md">Work on the code</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/live-still.webp">
    <img src="docs/shots/live.webp" width="760" alt="Two phones with the same place open. Ben presses Mark done on his, and the button on Mia's phone changes to Done too">
  </picture>
</p>
<p align="center"><sub>Ben marks a place as done. Mia's phone shows it without a touch.</sub></p>

<p align="center">
  <img src="docs/shots/map-phone.webp" width="24%" alt="A phone with the map of a trip on top and the nearest places below it">
  <img src="docs/shots/list-phone.webp" width="24%" alt="The list of places with pictures, how far each one is, and what is booked">
  <img src="docs/shots/place-phone.webp" width="24%" alt="One place: how far it is to walk, who wants to go, its picture, opening hours and a tip">
  <img src="docs/shots/map-phone-dark.webp" width="24%" alt="The first picture again, on a phone in dark mode">
</p>
<p align="center"><sub>The map and what is near · the list · one place · the map on a phone in dark mode</sub></p>
<p align="center">
  <img src="docs/shots/map-laptop.webp" width="98%" alt="The same trip on a laptop, with the open place beside the map">
</p>
<p align="center"><sub>The same trip on a laptop. All pictures here are of the real app with invented trips: the people, the places and
their drawn photos are made up. The map is OpenStreetMap's.</sub></p>

- **Everyone sees the same map.** Someone adds a place or ticks it off, and the others see it at once.
- **Works with no signal.** Places and photos are kept on the phone, and one button saves the map too. What you change
  offline is sent when you are back.
- **Nothing to install, no account for friends.** They open a link and press Join.
- **Nothing gets lost.** Every change is in the history, and any version can be brought back.
- **Fits the trip.** Templates for a city, hiking, a road trip, the beach and skiing, which you change as you like.
- **Any language.** Each person can read the trip in their own; right-to-left languages too.
- **An assistant can help.** Connect Claude, and it looks up places and puts them on the map.

## Try it on your computer (no account)
You need [Node.js](https://nodejs.org) 22.19 or newer, [git](https://git-scm.com), and Chrome, Edge or Firefox.
Type this in a terminal:
```sh
git clone https://github.com/koren850/tripopotamus.git
cd tripopotamus
npm run demo
```
The first time it also fetches what it needs, which takes some minutes. No git? On GitHub press **Code → Download ZIP**,
unpack it, and type only the last line, in that folder.

**You should see** three short steps, then a link. Your browser opens it, or you copy it. Press **Join the trip**, and
you are Ben, on day 2 of an invented trip to Lisbon. A second link opens the same trip as Mia: put it in a private
window beside the first, change something in one, and watch the other. Ctrl+C stops it and removes its data. Your
browser may keep its own copy of the demo until you clear the site data for `localhost`.

## Put it on your own free Cloudflare account
Cloudflare is the company whose computers will run your copy. Its free plan is enough, and it asks for no card. You need
a free [Cloudflare account](https://dash.cloudflare.com/sign-up), and a phone or computer with a fingerprint, face or
PIN.

### With the button
You also need a free [GitHub](https://github.com/signup) account, where your copy of the code will live. You type no
commands for this. (To [update](#keep-it-up-to-date) it later you do.)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/koren850/tripopotamus)

1. **Press the button** and sign in. Cloudflare asks for a name and for `SETUP_SECRET`.
   - *Name:* it becomes part of your address, so choose one you will keep.
   - *Setup secret:* let your password manager make a password of 20 characters or more, and keep it there until
     step 3. It works once.
2. **Press Create and deploy.** After some minutes you see your address, like `https://<name>.<you>.workers.dev`.
3. **Open that address with `/setup` at the end**, paste the setup secret, press **Continue**, then **Create your
   passkey**. Your phone or computer asks for your fingerprint, face or PIN. That is your key from now on; there is no
   password.
4. **Press Make your first trip.**

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/setup-still.webp">
    <img src="docs/shots/setup.webp" width="300" alt="On a phone: the address with /setup at the end is open, the setup secret is pasted and Continue pressed, then Create your passkey, then Make your first trip. The app asks where the trip goes">
  </picture>
</p>
<p align="center"><sub>From the setup secret to your first trip</sub></p>

### Or from your computer
In the `tripopotamus` folder from above:
```sh
npm run setup
```
Your browser opens for you to sign in to Cloudflare. If you belong to several accounts, it asks which one; on a new
account it asks to register a *workers.dev subdomain*: answer yes and choose any name, it becomes part of your address.
**You should see** "Your site is ready", with your address and a setup secret, which is shown only once: save it in your
password manager. Then do steps 3 and 4 above.

**Settle the address first.** Passkeys, sign-ins and installed apps belong to one address, so changing the name later
means signing everyone in again. `npm run setup` asks for the name at its start.

## Your first trip
<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/first-trip-still.webp">
    <img src="docs/shots/first-trip.webp" width="300" alt="On a phone: Where to? Porto. When? Six days in April. What kind of trip? City trip. A name for the trip and yours, a passkey, and the map of Porto opens with a list of first steps">
  </picture>
</p>
<p align="center"><sub>Making a trip: four questions, a passkey, and the map is there</sub></p>

1. Press **Make your first trip** on `/setup`, or **New trip** on your address. It asks where, when, what kind of trip,
   and your name. Then you **create a passkey once more**: the first one is for the site, and each trip has its own.
   **You should see** the map of that place, and a short list of first steps.
2. **Add where you stay.** Distances are then measured from there.
3. **Add a few places** with **+**: search for a name, stand there and press **Here**, drop a pin, or paste a link from
   Google Maps. You can also bring in a whole list from a file (Google My Maps, GPX, GeoJSON or a spreadsheet).
4. **Invite the others** ([below](#invite-friends)), and press **Save map offline** on your phone.

Your address shows all your trips.

## Four examples
**A city weekend, two people.** Template *City trip*. Add your hotel and ten places. On the day, the list shows the
nearest first, and ☔ **Indoor** keeps only what works in the rain. Tick places off as you go: they turn grey.

**Five days of hiking, hut to hut.** Template *Nature & hiking*. Each trail is a pin at its start, with distance, ascent
and difficulty, and a filter for "Under 10 km". Add each hut as a stay with its nights, and everyone's home on the map
moves along. Save the map before you leave the valley. It shows paths and peaks, but no contour lines, and it does not
draw your route: **take a real hiking map as well.**

<p align="center">
  <img src="docs/shots/hike-phone.webp" width="30%" alt="The hiking template: a map with peaks, and one hut for each night">
  <img src="docs/shots/hike-place.webp" width="30%" alt="One trail with its difficulty, distance, ascent and duration">
  <img src="docs/shots/home-phone.webp" width="30%" alt="The page with all your trips: a hike and a city trip">
</p>
<p align="center"><sub>An invented hike: one hut for each night · one trail · the page with all your trips</sub></p>

**A road trip.** Template *Road trip*. Distances are driving times, and there are categories for stops, scenic drives,
fuel and charging. Add every place you sleep with its dates. The offline map covers one area of about 70 by 70 km at
most, so for a long route choose the part where you expect no signal.

**Twenty friends for a birthday week.** Make one link for the group chat, with an end date. Everyone types a name and
joins, as someone who can tick places off, write notes and say where to meet. Give two or three people **Can edit**. Set
who sleeps in which house, and each person's distances start at their own door. **Meet here** puts a pin on everyone's
map for a few hours.

## Invite friends
Press the **⋯** button at the top of the list, then **People** (while you are alone on the trip it is called **Invite
people**).
- **One person:** type their name, choose what they may do, and send them the link or show the QR code. It works once,
  for 7 days.
- **A whole group:** make a group link. Anyone who has it can join until it ends or you turn it off.

| They may | |
|---|---|
| **Look** | see everything, change nothing |
| **Join in** | also tick off what is done, write notes, share where to meet |
| **Edit** | also add and change places |
| **Own the trip** | also invite people, change the settings and delete. Needs a passkey |

Friends need no account and no password: their phone stays signed in.

## You were invited?
1. **Open the link** and press **Join the trip**. A link for one person works once, so open it on the phone you will
   take with you.
2. **Add it to your home screen.** iPhone: Share → Add to Home Screen. Android: ⋮ → Install app. On an iPhone the new
   icon asks once for a code. Get it in the browser: the **⋯** button at the top of the list → **People → Add a phone**.
3. **Press Save map offline** on the map before you leave, on Wi-Fi.

A new phone? On the old one: **⋯ → People → Add a phone**, and type the code on the new one. The old one is gone? Ask
the owner of the trip for a new invitation.

## With Claude
You can do everything by hand. But Claude is good at finding places, writing the short descriptions and translating
them.
1. In the trip: **⋯ → People → Add an assistant…**, and copy the address it gets.
2. In Claude: **Settings → Connectors → Add custom connector**, and paste it. (What this offers depends on your Claude
   plan. Other apps call it an MCP server.)
3. Ask, for example:

> We are five friends in Lisbon from 10 to 15 April. We like small places, viewpoints at sunset and good coffee, and Noor is
> vegetarian. Look at our trip, then add fifteen places near our flat that are open on those days. Check each one, and say where you
> are not sure.

What it adds is marked, and you can undo it from the history. It can add and change places and the trip info. It can
delete places or change the settings only if you allow it, and it can never manage people. Do check opening hours
yourself: an assistant can be wrong. What Claude reads of your trip goes to Anthropic, under the terms of your Claude
account.

## Privacy and security
- Your trips are on **your** Cloudflare account, and the makers of this app never see them. No ads, no tracking, no
  statistics.
- Only people you invited can open a trip. A stranger who guesses its address gets the same page as for a trip that
  doesn't exist.
- Invitations work once and expire. Owners sign in with a passkey, and are asked for it again before anything serious.
- Two outside services are asked by each phone: OpenFreeMap for the map you look at, and Photon for places you search.
  They see that, and the phone's internet address, but not your trip. More: [PRIVACY.md](PRIVACY.md).
- **Everyone on the trip can read everything in it.** Leave out door codes and passport numbers.
- It is a hobby project. Nobody has paid for a security review. How it is protected:
  [docs/SECURITY.md](docs/SECURITY.md); found a hole? [SECURITY.md](SECURITY.md).

## What it costs, and the limits
Nothing, on Cloudflare's free plan (as of December 2026). When you reach a limit of that plan, the site stops answering
until the next day (00:00 UTC). It does not start to cost money.

| Limit | What it means |
|---|---|
| 100,000 requests a day, for your whole account | A phone that opens a trip with nothing new uses about five. A group's trip stays far below it |
| 5 GB of storage in all | Photos fill it. A trip may use 250 MB, so 20 full trips; most are much smaller |
| Offline map: 3,000 tiles and 50 MB per trip | OpenFreeMap's rule. A city and its surroundings fit, a whole country does not |
| 1 to 5 devices per person | 3, unless you choose otherwise |

The map and the search are free services run by others, with no promise that they always work. A map you saved keeps
working without them, and so do the list and the pins.

## What it is not
- **Not a route planner.** No turn-by-turn directions, no GPX tracks, no timetables. A button opens the place in your
  maps app.
- **Not a booking or budget app.** It can note that something is booked, but it does not read your mail or split the
  bill.
- **Not a public website for others.** There is no sign-up: the person who runs it makes the trips.
- **Not a backup.** Now and then, use **Settings → Export** and keep the file.

## Keep it up to date
Your copy does not update itself. This needs git and Node.js on a computer, also if you used the button. In the folder
of your copy:
```sh
npm run update      # brings in the newest release and keeps your own changes
npm ci
npm run deploy      # sends it to Cloudflare. If you used the button: git push instead
```
Used the button? First get your copy: `git clone` with the address of the repository in your GitHub account. Once a
month GitHub may offer you newer libraries there, as a *pull request* by Dependabot. You can close it: every release
brings its own. To stop them, delete the file `.github/dependabot.yml` in your copy.

## When you get stuck
| What you see | What to do |
|---|---|
| `npm: command not found`, or "This needs Node.js 22.19 or newer" | Install Node.js from [nodejs.org](https://nodejs.org), then open a new terminal |
| `git: command not found` | Install [git](https://git-scm.com), or use **Code → Download ZIP** for a first look. To update later you need git |
| `npm ci` warns about "install scripts" | Nothing is wrong. Go on |
| "Not everything could be fetched" | Are you online? Then run the same command again |
| In the demo: "This link doesn't work any more" | Each link works once. Stop the demo with Ctrl+C and start it again. In Safari the sign-in is not kept: use Chrome, Edge or Firefox |
| The new address doesn't open, or shows a certificate error | A new address needs a few minutes |
| "Setup is closed" on `/setup` | The page says why: there is no setup secret, or it has fewer than 20 characters. In the Cloudflare dashboard: Workers & Pages → your site → Settings → Variables and Secrets, set `SETUP_SECRET` |
| It asks for a passkey a second time | That is right: one is for the site, and each trip has its own |
| The icon on an iPhone asks for a code | In the browser: **⋯ → People → Add a phone** |
| "This browser is too old for this page" | It needs Safari or iOS 15.4, Chrome 98, Firefox 98, or newer. The drawn map needs Safari or iOS 16.4; without it the list and the pins still work |

More, also for a site that has been running for a while: [docs/NEW-TRIP.md](docs/NEW-TRIP.md#when-something-goes-wrong).

## More
| | |
|---|---|
| [docs/NEW-TRIP.md](docs/NEW-TRIP.md) | From nothing to a shared map, step by step, with what to do when something goes wrong |
| [docs/HOW-TO.md](docs/HOW-TO.md) | How to do one particular thing |
| [docs/BUILD-A-MAP.md](docs/BUILD-A-MAP.md) | How to make a really good map: categories, fields, filters, languages |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | Running the site: people, assistants, backups, limits |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it works inside, and where to look when you want to change something |
| [docs/CONTRACTS.md](docs/CONTRACTS.md) | What a trip, a place and a role are exactly: fields, limits, rules |
| [docs/API.md](docs/API.md) | Every address of the server, for your own program |
| [docs/CONNECTOR.md](docs/CONNECTOR.md) | What an assistant can do with a trip, tool by tool |
| [docs/APP.md](docs/APP.md) | How the app keeps working without a connection, and what it stores on a phone |
| [docs/MIGRATE.md](docs/MIGRATE.md) | Moving a trip from the first version, which had one site per trip |
| [docs/TESTING.md](docs/TESTING.md) | The tests: how to run them, and what each one checks |
| [CONTRIBUTING.md](CONTRIBUTING.md), [AGENTS.md](AGENTS.md) | Working on the code, for people and for AI assistants |

## Licence
[AGPL-3.0](LICENSE). You may use, change and share it. If you run a changed version for others, you must offer them its
source code. Made with the work of many others: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Map data ©
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, arranged by
[OpenMapTiles](https://www.openmaptiles.org/), served by [OpenFreeMap](https://openfreemap.org).
