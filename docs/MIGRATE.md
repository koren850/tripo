# Moving a trip from the first version

The first version of this app had one Cloudflare Pages project and one D1 database per trip. This is how such a trip
moves into the one Worker of today. (Starting fresh? You don't need this page: [NEW-TRIP.md](NEW-TRIP.md).) The old site
is only read, so it keeps working until you decide otherwise. The examples use an invented trip, "Lisbon", with the
database `lisbon`, owned by Anna.

The backup, the zip, the lists and the token are as private as the trip. Keep them in one folder outside the repo:
```sh
umask 077; M=~/lisbon-move; mkdir -p $M
OLD=~/old-trip-map                                          # the folder of the first version, on your computer
```
The commands below run in the folder of this version. `$OLD/trips/lisbon.toml` is the old trip's own wrangler file,
which names its database; it exists only in the folder the old site was deployed from.

## What moves
Places (deleted ones too), stays, notes, ratings, the brief, settings, categories, filters, languages, photos, people
and the whole history with its numbers. Every older version can still be restored.

| changes | how |
|---|---|
| people in `for`, `guests` and the history | ids instead of names. A name nobody has any more becomes a removed person |
| `reels` | `links` |
| photo sources in the history | `credits` of the photo. The old version cut addresses at 200 characters; those stay in the history only |
| old versions that name a photo's file (`photos/x.jpg`) | the photo's id, when the history says which one it became |
| rows of the old importer | "Import", nobody's |
| the assistant's rights | the old connector could always delete places and change settings and languages, so `assistant {delete, settings}` is turned on if the trip had a connector. The owner can turn it off |

Not moved: map tiles, sign-ins and links, meet pins, devices per person (3 for everyone), and the fields nothing uses
any more (`id`, `_check`, `fav`, `sugg`, `approx`). Roles stay; another owner arrives as an editor, because being an
owner takes a passkey.

## 1. The new site
**Settle its address first.** Passkeys, sign-ins and installed apps belong to one address: a new Worker name or domain
later means new passkeys and invitations. `npm run setup` asks for the name and writes it to `name` in `wrangler.jsonc`.
```sh
npm ci
npm run setup                                               # asks for the name, prints the address and the setup secret
SITE=https://tripopotamus.example.workers.dev               # the address it printed
```
Save the setup secret in a password manager. It works once, for your first passkey. Then add a second passkey on another
device. If you lose them all, set a new secret at Cloudflare and open `/setup` again.

## 2. The backup
Ask everyone to open the old app once with a connection, so that no edit is still waiting on a phone.
```sh
node scripts/legacy-backup.mjs $OLD/trips/lisbon.toml lisbon $M/backup
```
It only reads, and ends with "The backup is complete." If the trip changed meanwhile, take it again into a new folder.

## 3. Stop edits on the old site
In the old app, Admin → People: set each editor to **Can only view**, and make a **New link** for Claude, which
disconnects it. The owner simply doesn't edit. Do this after the backup: the backup has everyone's real role.
```sh
node scripts/legacy-backup.mjs $OLD/trips/lisbon.toml lisbon $M/backup --check
```
"The trip has not changed": go on. (Sign-ins and changes of access don't count.) Otherwise someone edited in between:
give the editors their role back, and repeat 2 with a new folder.

## 4. The zip
```sh
node scripts/legacy-export.mjs $M/backup $M/trip.zip        # several owners: add the name of the one who will import
```
Exit code 2 means that something is not in the zip. `$M/trip.zip.refused.txt` lists each by document and field. Only
`trip/config: name` is normal: a leftover nothing reads. Understand every other line before going on.

## 5. The owner's first sign-in, and the import key
In the browser the owner will use, on a device with a fingerprint, face or PIN:
1. Open `<site>/setup`, type the setup secret, **Create your passkey**. This one is the host's.
2. Open **If the app itself does not open** and fill in the small form there: the trip's name, the owner's name (Anna)
   and the page address (`lisbon-2027`). Press **Create the trip**. An invitation appears, once, for 7 days. (Not **Make
   your first trip**: that one asks for no page address and gives no invitation.)
3. Open that link in the same browser, press **Join**, then **Create my passkey**: until she has one, Anna can only
   look.
4. The **⋯** button at the top of the list → **Settings → Bring in a trip → From a computer's command line → Make an
   import key**, and copy it. (`scripts/import-token.console.js`, pasted into the browser's console on `<site>/setup`,
   does the same without the app.)
5. Save it without showing it:
   ```sh
   pbpaste > $M/token && pbcopy < /dev/null
   ```
   (That is for a Mac. Elsewhere, paste it into a new file `token` in that folder with an editor.)

The key opens one import into this one empty trip, for an hour. An unfinished import can be finished with a new key.

## 6. The import
```sh
node scripts/import-trip.mjs $SITE $M/trip.zip $M/token
```
Each line must start with `ok`. If it stops, run the same command again: it goes on from there. The trip takes no edits
until the import is finished, and phones see it all at once. Run it once more after it finished, and it sends nothing
and says so.

Anna becomes the old trip's owner: its id, name and language, with the passkey she just made. An import writes a few
rows for every place, history row and photo, of the 100,000 a day on the free plan: an invented trip of 300 places,
2,000 history rows and 800 photo files needs less than a tenth of that. The photos take as long as your upload does.
`test/cloud/big-trip.mjs` makes such an invented trip, to rehearse with.

## 7. Check, then invite
- Open the trip: the number of places, some photos, the stays, a language, a place's history.
- Restore an older version of a place, then the latest again. Delete a place and bring it back.
- Then, in People: an invitation for each friend (it works once), and the assistant: **bring it back** and make its new
  connector address. The old links and the old connector address don't work here.
- Remove the key: `rm $M/token`.

## Going back
The old site was never changed: give the editors their role back and make Claude a new link there. Edits made on the new
site don't go back.

To try the import again, use a new trip; the wrong one can keep its data. First free its address, signed in as its
owner: **Settings → Colour and address → Page address**, e.g. `lisbon-2027-old`. Then start at step 5.2 with the same
address. (An import that only stopped needs none of this: run it again, or give it up with
`node scripts/import-trip.mjs <site> --cancel <token file>` or in the app: *Start with an empty trip*, at the top of the
list. The trip is then as it was before.)

Delete the old site and its database only when everyone has moved and the backup is somewhere safe.
