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
subdomain*: answer yes and choose any name, it is the middle part of your address. To give the site another name, change
`name` in `wrangler.jsonc` first.

**Settle the address now.** Passkeys, sign-ins and apps on home screens belong to one address. To use a domain of your
own that is on Cloudflare: dashboard → Workers & Pages → your site → Settings → Domains & Routes → Add. Do it before
anyone joins.

## 2. Your passkey (once)
Open `https://<your address>/setup`, paste the setup secret, press **Continue**, then **Create your passkey**.
**You should see** a button, **Make your first trip**. From now on your passkey opens this page.

Add a second passkey on another device under **Passkeys and log of this site**, on the page with all your trips. The setup
secret has done its work: it opens nothing any more. If you lose all your passkeys, set
[a new one](OPERATIONS.md#the-host).

## 3. Make the trip
<p align="center">
  <img src="shots/new-trip-kind.webp" width="240" alt="Making a trip, step 3 of 4: What kind of trip?">
</p>

Press **Make your first trip** on `/setup`, or **New trip** on your address.
1. **Where to?** A town, a region or a country. The map opens there.
2. **When?** The days, if you know them.
3. **What kind of trip?** City, nature and hiking, road trip, beach, ski. This chooses the categories, filters and
   distances. You can change all of it later.
4. **A name, and yours.** Someone else will own the trip? Tick that, and you get an invitation to send them.

Then you create a passkey once more: each trip has its own. **You should see** the map, and a list of first steps.

## 4. Fill it
- **Where you stay:** **+**, category *Stay*, with who sleeps there. If you move during the trip, add each stay with its
  dates.
- **Places:** **+**, then search, **Here**, **Drop pin**, or paste a Google Maps link.
- **From a file:** **+ → Import places from a file** takes GeoJSON, KML, KMZ, GPX waypoints or a spreadsheet saved as
  CSV. From Google My Maps: the map's menu, *Export to KML/KMZ*. You see the list before anything is added.
- **Trip info** (the **⋯** button at the top of the list): flights, bookings, to-dos.
- **With Claude:** [below](#7-let-claude-help).

## 5. Invite the others
<p align="center">
  <img src="shots/invite-phone.webp" width="240" alt="An invitation for one person, with a QR code to scan and a link to copy">
</p>

The **⋯** button at the top of the list → **People** (while you are alone: **Invite people**).
- **One person:** *Invite someone*, their name, what they may do, then **Share** or let them scan the code. It works
  once, for 7 days (you can choose 1 to 30). Looking at the link doesn't use it up; pressing **Join the trip** does.
- **A group:** *Make a group link*, with what they may do, an end, and a largest number of people. Turn it off when all
  are in.

Then set who sleeps where, so that everyone's distances start at their own door.

## 6. On each phone, before you leave
<p align="center">
  <img src="shots/offline-phone.webp" width="240" alt="The map with a green tick: saved on this phone">
</p>

- Add the app to the home screen. iPhone: Share → Add to Home Screen. It then asks once for a code: get it in the
  browser under **⋯ → People → Add a phone**. Android: ⋮ → Install app.
- On Wi-Fi, photos are saved by themselves. Press **Save map offline** for the map, and wait for the tick.
- Turn on airplane mode and open the app. **You should see** the list, the pins and the map.

## 7. Let Claude help
1. **People → Add an assistant…**, name it, copy its address. Keep the address private: whoever has it can read and
   change the places.
2. In Claude: **Settings → Connectors → Add custom connector**, name it after the trip, paste the address.
3. In a new chat with that connector on, say who you are, when you go and what you like. For example:

> Read our trip first. We are Anna, Ben and Noor, in Lisbon from 10 to 15 April. Noor is vegetarian. We like small places and
> viewpoints. Suggest a map area and fill in the trip info. Then add 20 places with a photo from Wikimedia Commons, each checked:
> open on our dates, the pin in the right spot. Say honestly how sure you are.

To let it change settings (dates, map area, categories, languages) or delete places, allow that under **People → What
assistants may also do**. Tips for a good map, for you and for Claude: [BUILD-A-MAP.md](BUILD-A-MAP.md).

## 8. After the trip
- **Keep it:** Settings → Export saves the whole trip as one file, photos included. It can be brought into any
  Tripopotamus site.
- **Archive it:** everyone can still look, nobody can change anything.
- **Delete it:** for 30 days the host can bring it back, then it is erased.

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
