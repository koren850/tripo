<h1 align="center">Tripopotamus</h1>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/brand/tripo-3d-still.png">
    <img src="docs/brand/tripo-3d.gif" width="240" alt="Tripo, a bored-looking yellow hippo toy with red headphones, one raised eyebrow and two square teeth">
  </picture>
</p>

<p align="center">A friendly shared map for group trips.</p>

Tripopotamus is a free, open-source trip map: one private map that everyone on a trip shares, with the places you want
to see, where each of you sleeps, and what is done, live on every phone, also with no signal. It works for one person or
forty, for a city weekend, a hike, a road trip, a beach or ski week. You run your own copy, free, on Cloudflare.

<p align="center">
  <a href="docs/GUIDE.md"><b>How to use it, with pictures</b></a> ·
  <a href="#try-it-on-your-computer-no-account">Try it</a> ·
  <a href="#put-it-on-your-own-free-cloudflare-account">Put it online</a> ·
  <a href="#you-were-invited">I was invited</a> ·
  <a href="#when-you-get-stuck">Help</a> ·
  <a href="#all-guides">All guides</a>
</p>

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/live-still.webp">
    <img src="docs/shots/live.webp" width="760" alt="Two phones with the same place open. Ben presses Mark done on his, and the button on Mia's phone changes to Done too">
  </picture>
</p>
<p align="center"><sub>Ben marks a place as done. Mia's phone shows it without a touch.</sub></p>

<p align="center">
  <a href="docs/shots/tour.mp4"><img src="docs/shots/tour-still.webp" width="760" alt="The first picture of the film: a phone with the map of an invented trip to Lisbon, and beside it the words The whole trip on one map"></a>
</p>
<p align="center"><b><a href="docs/shots/tour.mp4">▶ Watch the tour</a></b>, a good minute, without sound · <a href="docs/GUIDE.md#the-tour">the same in words</a></p>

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
their drawn photos are made up. The map is OpenStreetMap’s.</sub></p>

- **Everyone sees the same map.** Someone adds a place or ticks it off, and the others see it at once.
- **Works with no signal.** Places and photos are kept on the phone, and you can save the map too. What you change
  offline is sent when you are back.
- **Nothing to install, no account for friends.** They open a link and press Join.
- **A plan for each day.** Give places a day and a time, and one press shows what today brings.
- **Nothing gets lost.** Every change is in the history, and any version can be brought back.
- **Fits the trip.** Templates for a city, hiking, a road trip, the beach and skiing, which you change as you like.
- **Your language.** Fifteen are built in, from Arabic to Chinese, and you can add any other. Each person chooses their own.
- **Claude can help.** It makes a whole trip from one sentence, or adds places to yours.

## Try it on your computer (no account)
You need [Node.js](https://nodejs.org) 22.19 or newer, [git](https://git-scm.com), and Chrome, Edge or Firefox.
1. **Open a terminal.** Mac: the app *Terminal*. Windows: *Command Prompt* (PowerShell may refuse `npm`). Linux: any terminal.
2. **Type these lines,** each followed by Enter:
   ```sh
   git clone https://github.com/koren850/tripo.git
   cd tripo
   npm run demo
   ```
   The first time it also fetches what it needs, which takes some minutes.
3. **You should see:** a link. Your browser opens it, or you copy it. Press **Join the trip**, and you are Ben, on day 2 of an
   invented trip to Lisbon.
4. **See it live.** A second link opens the same trip as Mia. Put it in a private window beside the first, mark a place in
   one, and watch the other.

Ctrl+C stops it and removes its data. Your browser may keep its own copy until you clear the site data for `localhost`.

No git? On GitHub press *Code* → *Download ZIP* and unpack it. In the terminal type `cd` and a space, drag the folder in,
press Enter, and then `npm run demo`. That is good for a look, but such a copy can't be updated.

## Put it on your own free Cloudflare account
Cloudflare is the company whose computers will run your copy. Its free plan is enough, and it asks for no card. You need
a free [Cloudflare account](https://dash.cloudflare.com/sign-up), and a phone or computer with a fingerprint, face or
PIN. It takes about a quarter of an hour. Every step in detail: [NEW-TRIP.md](docs/NEW-TRIP.md).

**Choose the name well.** It becomes part of your address, and passkeys, sign-ins and installed apps belong to that address.
Changing it later means signing everyone in again.

### 1. Put it online: with the button, or from your computer
**With the button.** You also need a free [GitHub](https://github.com/signup) account, where your copy of the code will live.
You type no commands.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/koren850/tripo)

Press it and sign in. Cloudflare asks for a name, and for `SETUP_SECRET`: let your password manager make a password of 20
characters or more, and keep it there. Press *Create and deploy*. After some minutes you see your address, like
`https://<name>.<you>.workers.dev`.

**Or from your computer,** in the `tripo` folder from above:
```sh
npm run setup
```
It asks for the name, opens your browser so that you sign in to Cloudflare, and ends with "Your site is ready", your address
and a setup secret. That is shown only once: save it in your password manager.

### 2. Make your passkey, and your first trip
1. Open your address **with `/setup` at the end.** Paste the setup secret, press **Continue**.
2. Press **Create your passkey**. Your phone or computer asks for your fingerprint, face or PIN. That is your key from now
   on; there is no password.
3. Press **Make your first trip**. It asks where, when, what kind of trip, and your name. Then you create a passkey once
   more: the first one is for the site, and each trip has its own.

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

**You should see:** the map of that place, and a short list of first steps.

### 3. Open it on your phone
Did you do all this on a computer? There: **⋯** → **People** → **Show a code**. On the phone, open your address and type the
code under **I have a code**. (**⋯** is the round button at the top of the list.)

### 4. Fill it, and invite friends
1. **Add where you stay.** Distances then start there.
2. **Add a few places.** Press **+**, then search, press **I’m here**, pick the spot on the map, paste a Google Maps link, or
   [bring in a file](docs/GUIDE.md#many-places-from-a-file).
3. **Invite the others:** **⋯** → **People** → **Invite someone**, and send it with **WhatsApp**, **SMS** or **Share…**. For a
   whole group make one link. [Who may do what](docs/GUIDE.md#who-may-do-what) is your choice.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/shots/invite-still.webp">
    <img src="docs/shots/invite.webp" width="300" alt="On the owner’s phone: the menu, People, Invite someone, a name, Make their invitation. It can be sent with WhatsApp, SMS or Share, or scanned. On the friend’s phone: Join the trip, and the map opens">
  </picture>
</p>
<p align="center"><sub>Inviting one person, and what they do with it</sub></p>

## Four examples
**A city weekend, two people.** Template *City trip*. Add your hotel and ten places. On the day, the list shows the
nearest first, and **Indoor** in the filters keeps only what works in the rain. Tick places off as you go: they turn grey.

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
who sleeps in which house, and each person's distances start at their own door. **Share where to meet** puts a pin on everyone's
map for a few hours.

## You were invited?
1. **Open the link,** on the phone you will take with you, and press **Join the trip**. No account, no password.
2. **Add it to your home screen.** Android: ⋮ → *Install app*. iPhone: *Share* → *Add to Home Screen*; the new icon asks once
   for a code, which you get in the browser under **⋯** → **People** → **Show a code**.
3. **On Wi-Fi, before you leave,** press **Save map offline** and then **Save**, and wait for the tick.

Everything else, with pictures: [Using a trip](docs/GUIDE.md).

## With Claude
**A whole trip from one sentence.** Do you run the site? Press **Admin** → **Access** → **Connect Claude** once, and paste the address into
Claude as a custom connector ([step by step](docs/GUIDE.md#make-a-trip-with-claude)). Then ask:

> Make a trip to Lisbon for four friends, 10 to 15 April. We like good food and viewpoints.

Claude makes the trip, puts the places on the map, spreads them over the days, and gives you a link to open it.

<p align="center">
  <img src="docs/shots/one-sentence.webp" width="98%" alt="Three phones. Connect Claude on the Admin page, with the address, whose key is covered here. The link opens a page that says: You’re invited, Anna. Lisbon in April. Then the trip is open, with eight places on the map and the days in a row above the list">
</p>
<p align="center"><sub>Connect it once · open the link it gives you · the trip is there</sub></p>

**Help with a trip that is there.** You can do everything by hand. But Claude is good at finding places, writing short descriptions and translating them. Press
**⋯** → **People** → **Add an assistant…**, and paste the address it gets into Claude as a custom connector
([step by step](docs/GUIDE.md#connect-claude)). Then ask, for example:

> We are five friends in Lisbon from 10 to 15 April. We like small places, viewpoints at sunset and good coffee, and Noor is
> vegetarian. Look at our trip, then add fifteen places near our flat that are open on those days. Check each one, and say where you
> are not sure.

What it adds is marked, and you can undo it from the history. It can never manage people. What Claude reads of your trip
goes to Anthropic, under the terms of your Claude account.

## Phones and browsers
Phones, tablets and computers, upright or on their side. On a phone the list is a panel over the map; from 744 pixels of
width on it stands beside it.

| For | You need, or newer |
|---|---|
| Using a trip | Safari or iOS 15.4, Chrome or Edge 98, Firefox 98 |
| The drawn map | Safari or iOS 16.4. Without it the list and the pins still work |
| `/setup`, for the host | Safari or iOS 18.4, Chrome or Edge 129, Firefox 119 |

An older browser is told so. The tests run in Chromium and in WebKit, the engine of Safari. These minimums come from what the
code uses, not from trying every old phone.

## Privacy and security
- Your trips are on your own Cloudflare account, and the makers of this app never see them. No ads, no tracking, no
  statistics.
- Only people you invited, and whoever runs the site, can open a trip. A stranger who guesses its address gets the same page as for a trip that
  doesn't exist.
- Invitations work once and expire. Owners sign in with a passkey, and are asked for it again before anything serious.
- Two outside services are asked by each phone: OpenFreeMap for the map you look at, and Photon for places you search. When Claude looks places up, the site asks Photon.
  They see that, and the phone's internet address, but not your trip. More: [PRIVACY.md](PRIVACY.md).
- **Everyone on the trip can read everything in it.** Leave out door codes and passport numbers.
- It is a hobby project. Nobody has paid for a security review. How it is protected:
  [docs/SECURITY.md](docs/SECURITY.md); found a hole? [SECURITY.md](SECURITY.md).

## What it costs, and the limits
Nothing, on Cloudflare's free plan (as of December 2026). When you reach a limit of that plan, the site stops answering
until the next day (00:00 UTC); phones go on with their own copy. It does not start to cost money.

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
- **Not a backup.** Now and then, use **Settings** → **Export** and keep the file.

## Keep it up to date
Your copy does not update itself. This needs git and Node.js on a computer. It keeps your own changes.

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
Cloudflare then builds the new version by itself. GitHub may offer you newer libraries once a month, as a *pull request* by
Dependabot. You can close it: every release brings its own. To stop them, delete `.github/dependabot.yml` in your copy.

## When you get stuck
Every message and what to do is in [one table](docs/NEW-TRIP.md#when-something-goes-wrong). The three most common:
- **The demo's link doesn't work any more.** Each link works once. Stop the demo with Ctrl+C and start it again.
- **The new address doesn't open.** It needs a few minutes the first time.
- **It asks for a passkey a second time.** That is right: one is for the site, and each trip has its own.

Not there? [Open an issue](https://github.com/koren850/tripo/issues), without names, links or pictures of a real
trip.

## All guides
| | |
|---|---|
| [GUIDE](docs/GUIDE.md) | **How to use it, with pictures:** for friends, owners and hosts |
| [NEW-TRIP](docs/NEW-TRIP.md) | From nothing to a shared map, step by step, and what to do when something goes wrong |
| [BUILD-A-MAP](docs/BUILD-A-MAP.md) | Making a really good map: categories, fields, filters, languages |
| [HOW-TO](docs/HOW-TO.md) | Recipes for Claude and for the terminal |
| [OPERATIONS](docs/OPERATIONS.md) | Running the site: the host, backups, updates, limits |
| [PRIVACY](PRIVACY.md), [SECURITY](docs/SECURITY.md) | Who sees what, and how it is protected |
| [MIGRATE](docs/MIGRATE.md) | Moving a trip from the first version, which had one site per trip |

**For the code:** [CONTRIBUTING](CONTRIBUTING.md), [ARCHITECTURE](docs/ARCHITECTURE.md) (start here),
[CONTRACTS](docs/CONTRACTS.md) (the data and its rules), [API](docs/API.md), [CONNECTOR](docs/CONNECTOR.md),
[APP](docs/APP.md), [TESTING](docs/TESTING.md), and [AGENTS](AGENTS.md) for AI assistants.

## Licence
[AGPL-3.0](LICENSE). You may use, change and share it. If you run a changed version for others, you must offer them its
source code. Made with the work of many others: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Map data ©
[OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, arranged by
[OpenMapTiles](https://www.openmaptiles.org/), served by [OpenFreeMap](https://openfreemap.org).
