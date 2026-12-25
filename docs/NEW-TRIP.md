# From nothing to a shared map

Step by step, for someone who has never used Cloudflare. It takes about a quarter of an hour, and costs nothing.
Only want to look first? `npm run demo` ([README](../README.md#try-it-on-your-computer-no-account)).

**Three words.** The *host* runs the site and makes its trips. The *owner* of a trip manages that trip. The first owner
is usually the host, but doesn't have to be. A *passkey* is your fingerprint, face or PIN used instead of a password.

## 1. Put the site online (once)
Choose one of the two ways.

**A. The button** in the [README](../README.md#with-the-button). You need a Cloudflare and a GitHub account, and no
command line.
- *Name:* part of your address for good.
- *SETUP_SECRET:* a password of 20 characters or more from your password manager. Keep it there.
- Your copy of the code lands in your GitHub account. Cloudflare builds the site from it, now and after every change to
  it.

**B. From your computer.** You need a Cloudflare account, [Node.js](https://nodejs.org) 22.19 or newer, and git.
```sh
git clone https://github.com/koren850/tripopotamus.git
cd tripopotamus
npm run setup
```
`npm run setup` fetches what it needs (some minutes, the first time), signs you in to Cloudflare in the browser, builds
the app, makes the setup secret and sends everything. It ends with your address and the secret, shown once. If you
belong to several Cloudflare accounts, it asks which one. On a new account it also asks to register a *workers.dev
subdomain*: answer yes and choose any name, it is the middle part of your address. It also asks what the
site is to be called: the first part of the address.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/setup-terminal-still.webp">
    <img src="shots/setup-terminal.webp" width="640" alt="A terminal: npm run setup asks for a name, signs in to Cloudflare, builds the app and sends it. It ends with Your site is ready, the address, the setup secret, which is covered here, and what to do next">
  </picture>
</p>
<p align="center"><sub>What <code>npm run setup</code> prints. For this recording a stand-in took the place of Cloudflare, and the address is invented</sub></p>

**Settle the address now.** Passkeys, sign-ins and apps on home screens belong to one address. To use a domain of your
own that is on Cloudflare: dashboard → Workers & Pages → your site → Settings → Domains & Routes → Add. Do it before
anyone joins.

## 2. Your passkey (once)
Open `https://<your address>/setup`, paste the setup secret, press **Continue**, then **Create your passkey**.
**You should see** a button, **Make your first trip**. From now on your passkey opens this page.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/setup-still.webp">
    <img src="shots/setup.webp" width="300" alt="On a phone: the address with /setup at the end is open, the setup secret is pasted and Continue pressed, then Create your passkey, then Make your first trip. The app asks where the trip goes">
  </picture>
</p>
<p align="center"><sub>From the setup secret to your first trip</sub></p>

Add a second passkey on another device under **Passkeys and log of this site**, on the page with all your trips. The setup
secret has done its work: it opens nothing any more. If you lose all your passkeys, set
[a new one](OPERATIONS.md#the-host).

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

Then you create a passkey once more: each trip has its own. **You should see** the map, and a list of first steps.

Everything can be changed later under **⋯ → Settings**:

<p align="center">
  <img src="shots/settings-phone.webp" width="240" alt="The settings of a trip: name and dates, colour and address, map area, map style, categories and filters, languages, people, devices, history">
</p>
<p align="center"><sub>The settings of a trip, for its owners</sub></p>

## 4. Fill it
- **Where you stay:** **+**, category *Stay*, with who sleeps there. If you move during the trip, add each stay with its
  dates.
- **Places:** **+**, then search, **Here**, **Drop pin**, or paste a Google Maps link.
- **From a file:** **+ → Import places from a file** takes GeoJSON, KML, KMZ, GPX waypoints or a spreadsheet saved as
  CSV. From Google My Maps: the map's menu, *Export to KML/KMZ*. You see the list before anything is added.
- **Trip info** (the **⋯** button at the top of the list): flights, bookings, to-dos.
- **With Claude:** [below](#7-let-claude-help).

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/add-place-still.webp">
    <img src="shots/add-place.webp" width="300" alt="On a phone: the plus button, a search for a castle, the first result chosen, the category Sights, Save. The place is open, with its pin on the map">
  </picture>
</p>
<p align="center"><sub>Adding a place</sub></p>

<p align="center">
  <img src="shots/import-phone.webp" width="240" alt="A file with six places: one is on the map already and isn’t ticked. Each group of the file gets a category, and the button says Add 5 places">
</p>
<p align="center"><sub>Places from a file: you see the list before anything is added</sub></p>

## 5. Invite the others
<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/invite-still.webp">
    <img src="shots/invite.webp" width="300" alt="On the owner’s phone: the menu, People, Invite someone, a name, Make their invitation. It can be sent with WhatsApp, SMS or Share, or scanned. On the friend’s phone: Join the trip, and the map opens">
  </picture>
</p>
<p align="center"><sub>Inviting one person, and what they do with it</sub></p>

The **⋯** button at the top of the list → **People**.
- **One person:** *Invite someone* at the top, their name, what they may do, then **Share** or let them scan the code. It works
  once, for 7 days (you can choose 1 to 30). Looking at the link doesn't use it up; pressing **Join the trip** does.
- **A group:** *Make a group link*, with what they may do, an end, and a largest number of people. Turn it off when all
  are in.

What your friends see when they open the link:

<p align="center">
  <img src="shots/join-phone.webp" width="240" alt="A page that says: You’re invited, Leo. Lisbon with friends. This signs in this device, the link works once. Below it the button Join the trip">
</p>
<p align="center"><sub>No account and no password</sub></p>

Then set who sleeps where, so that everyone's distances start at their own door.

## 6. On each phone, before you leave
<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/offline-still.webp">
    <img src="shots/offline.webp" width="300" alt="On a phone: Save map offline, then Save, and the button gets a tick. Without a connection the map and the places are still there, and a place is marked as done. The badge says Offline: will sync, and back online it says Live">
  </picture>
</p>
<p align="center"><sub>Saving the map, and a change made without a connection</sub></p>

- Add the app to the home screen. iPhone: Share → Add to Home Screen. It then asks once for a code: get it in the
  browser under **⋯ → People → Add a phone**. Android: ⋮ → Install app.
- On Wi-Fi, photos are saved by themselves. Press **Save map offline** for the map, and wait for the tick.
- Turn on airplane mode and open the app. **You should see** the list, the pins and the map.

The same person on another phone or computer:

<p align="center">
  <img src="shots/code-phone.webp" width="760" alt="Left a computer: People, Add a phone, with a code of eight letters and digits. Right a phone, where that code is typed under I have a code">
</p>
<p align="center"><sub>A code signs in one more device. It works once, for 10 minutes</sub></p>

## 7. Let Claude help
1. **People → Add an assistant…**, name it, copy its address. Keep the address private: whoever has it can read and
   change the places.
2. In Claude: **Settings → Connectors → Add custom connector**, name it after the trip, paste the address.
3. In a new chat with that connector on, say who you are, when you go and what you like. For example:

> Read our trip first. We are Anna, Ben and Noor, in Lisbon from 10 to 15 April. Noor is vegetarian. We like small places and
> viewpoints. Suggest a map area and fill in the trip info. Then add 20 places with a photo from Wikimedia Commons, each checked:
> open on our dates, the pin in the right spot. Say honestly how sure you are.

<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="shots/claude-still.webp">
    <img src="shots/claude.webp" width="300" alt="On the owner’s phone: People, Add an assistant, the name Claude, Make its address, Copy. The address is a key and is covered here. Then three new places appear in the list, one of them opened: it is marked as the assistant’s pick">
  </picture>
</p>
<p align="center"><sub>Connecting Claude. (Its own screens are not shown; here a script sent the places the same way)</sub></p>

To let it change settings (dates, map area, categories, languages) or delete places, allow that under **People → What
assistants may also do**. Tips for a good map, for you and for Claude: [BUILD-A-MAP.md](BUILD-A-MAP.md).

## 8. After the trip
- **Keep it:** Settings → Export saves the whole trip as one file, photos included. It can be brought into any
  Tripopotamus site.
- **Archive it:** everyone can still look, nobody can change anything.
- **Delete it:** for 30 days the host can bring it back, then it is erased.

Archiving and deleting are the host’s, on the page with all trips:

<p align="center">
  <img src="shots/host-menu-phone.webp" width="240" alt="The menu of a trip on the page with all trips: Settings, Copy as a new trip, Export as a file, Archive, The owner can’t get in, Delete">
</p>
<p align="center"><sub>The ⋯ button beside a trip, as the host sees it</sub></p>

## When something goes wrong
| What you see | What to do |
|---|---|
| "Setup is closed" on `/setup` | The page says why: no setup secret, or one shorter than 20 characters. In the Cloudflare dashboard: Workers & Pages → your site → Settings → Variables and Secrets. Or on a computer: `npx wrangler secret put SETUP_SECRET` |
| `/setup` works, but the app itself doesn't open | On `/setup`, under *If the app itself does not open*, you can make a trip with only a name |
| `npm run setup` stopped halfway | Do what it says at the end. If it shows a setup secret, save it, then `npm run deploy` finishes the job |
| `npm run setup` says the site is there already, but you never saw its secret | Choose a new one of 20 characters or more with `npx wrangler secret put SETUP_SECRET`, then `npm run deploy` |
| The new address doesn't open, or shows a certificate error | A new address needs a few minutes |
| "This link doesn't work any more" | It was used or is too old. On a device that is signed in: **Add a phone**. Otherwise the owner makes a new invitation |
| "You're signed in on as many devices as allowed" | Sign out an old one under People, or ask the owner to allow one more |
| An owner lost every passkey | Another owner makes them a new invitation. No other owner? The host does: on the page with all trips, the trip's menu → *The owner can't get in* |
| The host lost every passkey | Set a new setup secret with `npx wrangler secret put SETUP_SECRET` (the old one worked once), then open `/setup` with it |
| The map is grey, but the list works | OpenFreeMap can't be reached. A map you saved keeps working |
| "This trip isn't complete yet" | A copy or an import stopped half-way, and nothing can be changed until it is decided. Its owner finishes it, or presses *Start with an empty trip* ([more](OPERATIONS.md#backups)) |
| "This trip has no space left" | An owner makes room: Settings → *Numbers and storage* → **Make room…** ([what it removes](OPERATIONS.md#a-trip-that-is-full)) |
| "Someone else changed this while you were editing" | Two owners changed the same setting. Nothing was overwritten: choose *Save mine* or *Take theirs* |
| "Not saved" | Someone changed the same text, or you may no longer edit. Your version is kept there: copy it, or use it instead |
| Everything stops with an error until the next day | The free plan's daily limit was reached ([limits](OPERATIONS.md#free-plan-limits)). It starts again at 00:00 UTC |
| Parts of the app are in English | Those texts are not translated yet: [HOW-TO → Languages](HOW-TO.md#languages) |
