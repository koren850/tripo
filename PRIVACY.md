# Who sees what

For everyone who uses a Tripopotamus site, and for whoever runs one. There is no company behind it: each site is run by
the person who put it on their own Cloudflare account, the *host* (in the app: the *admin*). The makers of this software get nothing from any
site: no data, no statistics.

## What a trip holds
What people put in: places, notes, comments with the name of who wrote them, photos, where each person stays, the trip info, and who changed what and when. For
each person, a name, a language, and the kind of their devices (such as "iPhone, Safari") with the times they signed in
and were last used. No email address and no phone number. Your internet address is not kept in a trip; the site only
keeps a scrambled form of it for a while when someone tries to sign in, to stop guessing.

**Everyone on the trip can read all of it**, apart from devices and sign-ins, which owners see. **The host of the
site can open and manage every trip on it.** The people of the trip don't see that the host looks, or saves a copy of it. What the host changes
stands in the trip's history, as *The site's admin*. A host who joins a trip is in its list of people like everybody else.
The host can also see what happened lately in all trips in one list, and search them for a person's name.

Outside the trips, the site keeps a list of them for the host: each trip's name and address, its city, dates and look, how
many people, places and photos it has, how much space it takes, and when it was last used. No names of people are in that list. Beside it is a log of what the
host did, such as letting an owner back in, with that person's name. When a trip is erased, both go.

## Your location
"Where am I" is worked out on the phone and stays there. Two buttons share a place because you ask them to: **I’m here**,
when you add a place, saves that spot, and **Meet here** shows a pin to everyone on the trip for the hours you choose.
Then it is no longer shown; within a day it is wiped, and it is never kept in the history.

A photo often holds the spot where it was taken. The app makes a smaller copy on your device before it sends it, without
that. Photos that come another way, such as through an assistant or in an imported trip, are kept as they are.

## Outside services
| Service | When | What it sees |
|---|---|---|
| [Cloudflare](https://www.cloudflare.com/privacypolicy/) | always | It runs the site and stores the trips, so all of it passes through its computers |
| [OpenFreeMap](https://openfreemap.org/privacy/) | you look at the map, or save it | your phone's internet address, the address of the site (not of the trip), and which parts of the map. By its own account it does not log internet addresses, except with errors or attacks |
| [Photon](https://photon.komoot.io), run by komoot | you press **Search** while adding a place, or **Add “…” as a new place** | your phone's internet address, the address of the site, the words, and about where the map is |
| Photon | an assistant looks places up | the names; the site asks, not your phone |
| Google | you press **Directions** or **Google Maps**, or paste a short Google Maps link | the place. A pasted short link is looked up by the site, so Google sees Cloudflare and not your phone |
| [Wikimedia Commons](https://foundation.wikimedia.org/wiki/Policy:Privacy_policy) | an assistant adds a photo | which picture; the site asks, not your phone |
| An assistant, such as [Claude](https://www.anthropic.com/legal/privacy) | an owner connected one, or whoever runs the site did | everything in the trip it reads, under the terms of that person's account there. It does not see devices or sign-ins |
| WhatsApp, SMS or another app | you press its button to send an invitation | the trip's name and a link that works. If it opens the link to make a preview, it gets the page: also the city, the dates, and the names of who is invited and who invites. The preview shows none of these |

Nothing else is asked: fonts and code come from the site itself. There are no ads, no trackers, and no cookies except
the ones that keep you signed in, and one that the page of an invitation sets for a day, to see that your browser keeps
cookies.

The home page starts in your browser's language. Every browser tells the sites it opens which one that is; no other service is
asked for it.

## On your phone
The app keeps a copy of the trip, its photos and the map you saved, so that it works offline. Signing out removes them;
changes that were not sent yet stay until you sign in again. A trip the host deletes disappears from your phone the
next time it connects.

## Having something removed
Ask an owner of the trip. When a person is removed, their access and devices go at once. What they added stays, with
their name. An owner can delete places, but the history keeps older versions, until an owner presses **Make room…** under
**Settings** → **Stats and storage**. That erases deleted places, older versions, and the photos only they showed. The list of who
changed what stays, with short pieces of the text. Only deleting the whole trip erases everything, 30 days later, and only
the host can do that. By its own documentation, Cloudflare can restore such a database to any
moment of [the past 30 days](https://developers.cloudflare.com/durable-objects/api/sqlite-storage-api/), so what was removed can
exist there for that long.

If you run a site for others outside your family and friends, privacy laws may ask more of you than this page.
