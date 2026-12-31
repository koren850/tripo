# From nothing to a shared map

Step by step, for someone who has never used Cloudflare. It takes about a quarter of an hour, and costs nothing.
Only want to look first? `npm run demo` ([README](../README.md#look-at-it-first-on-your-computer)). The trip is there and you
want to know how to use it? [GUIDE.md](GUIDE.md).

**Three words.** The *host* runs the site and makes its trips. The app calls them the *admin*. The *owner* of a trip manages that trip. The first owner
is usually the host, but doesn't have to be. A *passkey* is your fingerprint, face or PIN used instead of a password.

## 1. Put the site online (once)
**Settle the address first.** The name you choose becomes part of it. Passkeys, sign-ins and apps on home screens belong to
one address, so changing it later means signing everyone in again. Then choose one of two ways.

**A. The button,** in the [README](../README.md#1-put-it-online). You need a Cloudflare
and a GitHub account, and no command line. (Only [updating](OPERATIONS.md#updates) later needs one.)
- *Name:* part of your address for good.
- *SETUP_SECRET:* a password of 20 characters or more from your password manager. Keep it there.
- Your copy of the code lands in your GitHub account. Cloudflare builds the site from it, now and after every change to
  it.
- *A new Cloudflare account?* Open *Workers & Pages* in the [dashboard](https://dash.cloudflare.com) once before you press the button: that
  gives your account its own part of workers.dev, the middle of your address.
- Something else than an address at the end? [At Cloudflare](#at-cloudflare).

**B. From your computer.** You need a Cloudflare account, [Node.js](https://nodejs.org) 22.19 or newer, and git.
```sh
git clone https://github.com/koren850/tripo.git
cd tripo
npm run setup
```
(Terminal? On a Mac the app *Terminal*, on Windows *Command Prompt*.) What it does, one after another:
1. It fetches what it needs: some minutes, the first time.
2. It asks what the site is to be called.
3. Your browser opens for you to sign in to Cloudflare. If you belong to several accounts, it asks which one.
4. It builds the app, makes the setup secret and sends everything. On a new account it asks to register a *workers.dev
   subdomain*: answer yes and choose any name, it is the middle part of your address.
5. **You should see:** "Your site is ready", your address and the setup secret. That is shown once: save it in your password
   manager.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/setup-terminal-still.webp">
    <img src="shots/setup-terminal.webp" width="640" alt="A terminal: npm run setup asks for a name, signs in to Cloudflare, builds the app and sends it. It ends with Your site is ready, the address, the setup secret, which is covered here, and what to do next">
  </picture>
</p>
<p align="center"><sub>What <code>npm run setup</code> prints. For this recording a stand-in took the place of Cloudflare, and the address is invented</sub></p>

**A domain of your own?** It has to be on Cloudflare: dashboard → *Workers & Pages* → your site → *Settings* → *Domains &
Routes* → *Add*. Do it now, before the first passkey.

## 2. Your passkey (once)
1. Open `https://<your address>/setup`. (A new address can need a few minutes.)
2. Paste the setup secret, press **Continue**.
3. Press **Create your passkey**.

**You should see:** a button, **Make your first trip**. (Claude can do that too: [how](GUIDE.md#make-a-trip-with-claude).) From now on your passkey opens this page, and no page for visitors links
to it: bookmark it.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/setup-still.webp">
    <img src="shots/setup.webp" width="300" alt="On a phone: the address with /setup at the end is open, the setup secret is pasted and Continue pressed, then Create your passkey, then Make your first trip. The app asks where the trip goes">
  </picture>
</p>
<p align="center"><sub>From the setup secret to your first trip</sub></p>

**Make a second passkey,** on another device, so that a lost phone doesn't lock you out: on the page with all your trips, at
the top, **Admin** → **Add a passkey…**. The setup secret has done its work: it opens nothing any more.

## 3. Make the trip
<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/first-trip-still.webp">
    <img src="shots/first-trip.webp" width="300" alt="On a phone: Where to? Porto. When? Six days in April. What kind of trip? City trip. A name for the trip and yours, a passkey, and the map of Porto opens with a list of first steps">
  </picture>
</p>
<p align="center"><sub>Making a trip: four questions, a passkey, and the map is there</sub></p>

Press **Make your first trip** on `/setup`, or **New trip** on your address.
1. **Where to?** A town, a region or a country. The map opens there.
2. **When?** The days, if you know them.
3. **What kind of trip?** City, nature and hiking, road trip, beach, ski. This chooses the categories, filters and
   distances. You can change all of it later.
4. **A name, and yours.** Someone else will own the trip? Tick that, and you get an invitation to send them.

Then you create a passkey once more: each trip has its own. **You should see:** the map, and a list of first steps.

**On a computer until now?** Open the trip on your phone too: **⋯** → **People** → **Show a code**, open your address on the
phone, and type it under **I have a code**.

## 4. Fill it, invite the others, go
The list of first steps in the app leads you through it. Each is a section with a picture in the guide:
1. [Add where you stay](GUIDE.md#where-you-sleep), and [some places](GUIDE.md#add-a-place), also
   [from a file](GUIDE.md#many-places-from-a-file) or [with Claude](GUIDE.md#connect-claude).
2. [Invite one person](GUIDE.md#invite-one-person) or [a group](GUIDE.md#invite-a-group). Then set under **People** who
   **Stays at** which place, so that everyone's distances start at their own door.
3. On each phone: [the home screen](GUIDE.md#put-it-on-your-home-screen) and [the offline map](GUIDE.md#take-the-trip-with-you).
4. [Fit the settings](GUIDE.md#make-it-fit) to your trip. [BUILD-A-MAP.md](BUILD-A-MAP.md) says what makes a map good.

## 5. After the trip
- **Keep it:** [Export](GUIDE.md#keep-a-copy) saves the whole trip as one file, photos included.
- **Archive it:** an owner, under **⋯** → **Settings** → **Archive or delete**. Everyone can still look at it, and an owner can
  make it active again.
- **Delete it:** only the host can, [on the page with all trips](GUIDE.md#archive-delete-help-an-owner). It can be brought
  back for 30 days.

## When something goes wrong

### On your computer
| What you see | What to do |
|---|---|
| `npm: command not found`, or "This needs Node.js 22.19 or newer" | Install Node.js from [nodejs.org](https://nodejs.org), then open a new terminal |
| Windows: "running scripts is disabled on this system" | That is PowerShell. Use *Command Prompt* |
| `git: command not found` | Install [git](https://git-scm.com), or use *Code* → *Download ZIP* for a first look. To update later you need git |
| `npm ci` warns about "install scripts" | Nothing is wrong. Go on |
| "Not everything could be fetched" | Are you online? Then run the same command again |
| In the demo: "This link doesn’t work any more" | Each link works once. Stop the demo with Ctrl+C and start it again |
| In the demo, Safari doesn't stay signed in | It doesn't keep the sign-in on a local address: use Chrome, Edge or Firefox |
| `npm run setup` stopped halfway | Do what it says at the end. If it shows a setup secret, save it, then `npm run deploy` finishes the job |
| `npm run setup` says the site is there already, but you never saw its secret | Choose a new one of 20 characters or more with `npx wrangler secret put SETUP_SECRET`, then `npm run deploy` |

### At Cloudflare
After the button. The words are Cloudflare's, and may change.
| What you see | What to do |
|---|---|
| Your GitHub account is not in the list, or can't be connected | On GitHub, under [*Settings* → *Applications*](https://github.com/settings/installations), see whether *Cloudflare Workers and Pages* is there and may use your repositories. Then press the button again |
| A repository of this name exists already | An earlier try made it. Delete it on GitHub, or choose another name |
| The build says *Failed* | *Workers & Pages* → your site → *Deployments* → *View build history* → the build. Its last lines say why. Often it was only the network: **⋯** beside the build → *Retry build* |
| It is built, but there is no address | *Workers & Pages* → your site → *Settings* → *Domains & Routes*: turn *workers.dev* on. If your account has no part of workers.dev yet, it asks for a name |
| `/setup` says "Setup is closed" | The secret was left out or is too short. [Set one](#a-new-setup-secret) |
| Nothing of this helps | Take [the other way](#1-put-the-site-online-once), from your computer. It says at each step what is wrong |

### Getting in
| What you see | What to do |
|---|---|
| The new address doesn't open, or shows a certificate error | A new address needs a few minutes |
| "Setup is closed" on `/setup` | The page says why: no setup secret, or one shorter than 20 characters. [Set one](#a-new-setup-secret) |
| It asks for a passkey a second time | That is right: one is for the site, and each trip has its own |
| `/setup` works, but the app itself doesn't open | On `/setup`, under **If the app itself does not open**, you can make a trip with only a name |
| `/setup`: "This browser is too old for passkeys" | It needs a [newer one](GUIDE.md#phones-and-browsers) than the trips do. Any of your devices will do |
| "This browser is too old for this page" | Update it, or open the link on another device ([what is needed](GUIDE.md#phones-and-browsers)) |
| "This link doesn’t work any more" | It was used or is too old. On a device that is signed in: **⋯** → **People** → **Show a code**. Otherwise the owner makes a new invitation |
| "This browser doesn’t keep the sign-in" | Allow cookies for the site, or open the link in another browser. It still works |
| The icon on an iPhone asks for a code | In the browser: **⋯** → **People** → **Show a code** |
| "You’re signed in on as many devices as allowed" | Sign out an old one under **People**, or ask the owner to allow one more |
| An owner lost every passkey | Another owner makes them a new invitation. No other owner? The host does: [the trip's menu](GUIDE.md#archive-delete-help-an-owner), **Let the owner back in** |
| The host lost every passkey | [Set a new setup secret](#a-new-setup-secret), then use it on `/setup`. The new passkey replaces all older ones |

### In a trip
| What you see | What to do |
|---|---|
| The map is grey, but the list works | OpenFreeMap can't be reached. A map you saved keeps working |
| "1 change not saved" | Someone changed the same text, or you may no longer edit. Press it. Your version is kept there: copy it, or press **Keep both** or **Use mine instead** |
| "Someone else changed this while you were editing" | Two owners changed the same setting. Nothing was overwritten: choose **Save mine** or **Take theirs** |
| **This trip isn’t complete yet** | A copy or an import stopped half-way, and nothing can be changed until it is decided. Its owner finishes it, or presses **Start with an empty trip** ([more](OPERATIONS.md#backups)) |
| "This trip has no space left" | An owner makes room: **Settings** → **Stats and storage** → **Make room…** ([what it removes](OPERATIONS.md#a-trip-that-is-full)) |
| Everything stops with an error until the next day | The free plan's daily limit was reached ([limits](OPERATIONS.md#free-plan-limits)). It starts again at 00:00 UTC. Phones go on with their own copy |
| Parts of the app are in English | Those texts are not translated yet: [Languages](HOW-TO.md#languages) |

### A new setup secret
It has to have 20 characters or more; let your password manager make it. It works once, for one passkey.
- **In the browser:** the [Cloudflare dashboard](https://dash.cloudflare.com) → *Workers & Pages* → your site → *Settings* →
  *Variables and Secrets* → `SETUP_SECRET` (type: *Secret*).
- **Or on a computer,** in the folder of your copy: `npx wrangler secret put SETUP_SECRET`

Then open `/setup`, paste it and create a passkey. It replaces the host's older passkeys and signs out the host's other
devices. The trips and their owners are not touched.
