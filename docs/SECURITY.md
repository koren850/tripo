# Security

## Who can get in
- **People are managed in the app** (Admin, the cog button), and only the trip's **owners** (admins) can add people, make or cancel links,
  change what someone may do, sign devices out, remove someone, delete places or change trip settings. Roles: owner (admin;
  several are possible, made in Admin → People; the trip's first owner can't be changed by the others, and there is
  always at least one), editor, viewer (read-only, the default for new people; the server refuses their
  changes), and claude (the connector).
- **Device limit.** Each link may be signed in on 1–5 devices at once (default 2; `people.max_devices`). A leaked link
  can't add a device beyond that, and refused attempts are logged (History, 🔒) with device type and city.
- **Sign-ins** are logged (who, device, city), refused ones raise an alert for admins. **Lock everything** replaces every
  link and signs out every other device at once. Devices unused for `idleDays` are signed out (off unless the owner sets it).
- **Admins:** role owner; several are possible. The first owner (the trip's creator) can't be demoted, re-linked or signed
  out by other admins, and the last admin can't be demoted.
- **Old links** are remembered by hash (table `retired_links`), so opening one says "expired, ask <owner>" instead of
  "private"; a made-up link still gets the plain private page.
- **Personal links.** Each person has a link `/join/<token>` (24 random bytes). Only its SHA-256 hash is stored (table `people`),
  so a database copy reveals no working link. Making a new link cancels the old one.
- **Devices.** Opening a link creates a device session (table `sessions`): the device gets its own random token in an
  `HttpOnly; Secure; SameSite=Lax` cookie (1 year), again stored only as a hash. The owner sees each device (type, browser,
  rough location from Cloudflare, first and last seen, online now) and can sign out one device, all of a person's devices, or
  remove the person. A signed-out device is disconnected from the live feed at once, its offline copy is wiped, and it is refused
  everywhere within 10 seconds.
- Without a valid device cookie every page, photo, tile and API call answers 401 "This map is private".
- **Claude:** `/mcp/<token>` of the person with role `claude`. It can read and edit trip data only; its writes are logged under that name.
  It cannot manage people. A new connector address is made from the People screen.
- **Previews** have their own database, people and links, so a preview link never opens the real map.

## Protections
- **Cross-site requests:** every write and the WebSocket must come from the site's own origin (`Origin` / `Sec-Fetch-Site` checked);
  together with `SameSite=Lax` cookies this blocks CSRF and cross-site WebSocket hijacking.
- **Headers on every response:** strict Content-Security-Policy (scripts only from the site, no inline scripts, no eval, no framing),
  HSTS, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` (login links never leak in
  referrers), `Permissions-Policy`, `Cross-Origin-Opener-Policy`, `Cross-Origin-Resource-Policy`, and `noindex`.
- **Untrusted data:** place text is rendered by React (escaped). Links (booking, sources, Google Maps, brief) are only used if they are
  `http(s)`; the trip brief formatter builds React elements, never HTML. Images only come from the site itself (CSP `img-src 'self'`):
  outside image URLs are refused, and the connector's `set_place_photo` downloads a picture and stores it on the site instead, so
  viewing a place never contacts a third party.
- **Input limits:** document size ≤ 200 KB (checked on the merged result, in SQL), request bodies checked before parsing,
  field names validated (no `__proto__`/paths), uploads ≤ 1.8 MB (JPEG/PNG/WebP only) and at most 240 MB of photos per trip; place `extra` values must match the trip's fields,
  category icons are drawing names or a single emoji (drawn as text, never as markup).
- **History cannot be erased** from the app or the connector: nothing deletes `activity` rows.

## If a link or phone is lost
People screen → **New link** for that person (the old link stops working), and **Sign out** the lost device. Send the new link.
