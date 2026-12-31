// The pin inside a pasted Google Maps link (or plain "lat, lng" coordinates). Short links (maps.app.goo.gl) carry none.
const NUM = "(-?\\d{1,3}(?:\\.\\d+)?)";
const SEP = "(?:,|%2C)(?:\\+|%20|\\s)*"; // the comma between lat and lng, as typed or encoded

// The second number of a q= value must end it (or be followed by a "(label)"): "12, 5th Avenue" is an address.
const END = "(?=\\s*$|[&#/]|(?:\\+|%20)*(?:\\(|%28))";

// Bare coordinates, on their own or in the path (/maps/search/lat,+lng): decimals required, so prose doesn't match.
const BARE = /(-?\d{1,3}\.\d{3,})(?:,|%2C|\s)(?:\+|%20|\s)*(-?\d{1,3}\.\d{3,})/gi;

// Most exact first: !3d…!4d is the place's own pin, q= (and friends) or the path a point asked for, @ only where the
// screen was. In the path of directions only the last stop counts, so it must be followed by the end or the @ part.
const PATTERNS = [
  new RegExp(`!3d${NUM}!4d${NUM}`, "gi"),
  new RegExp(`[?&](?:q|query|ll|destination|daddr)=(?:loc:)?(?:\\+|%20)*${NUM}${SEP}${NUM}${END}`, "gi"),
  new RegExp(`/maps/(?:search|place|dir/(?:[^/?#]*/)*)/?${NUM}${SEP}${NUM}(?=\\s*$|[?#]|/(?:$|[?#@]|data=))`, "gi"),
  new RegExp(`@${NUM},${NUM}`, "g"),
  BARE,
];

/** Directions: what is left in them besides the patterns above is where they start, or a stop on the way. */
const WAY = /\/maps\/dir\/|[?&](?:origin|saddr|daddr)=/i;

export function pinFromLink(text: string): { lat: number; lng: number } | null {
  for (const re of PATTERNS) {
    if (re === BARE && WAY.test(text)) return null;
    // A long link can carry several !3d!4d pairs; the chosen place's comes last.
    const found = [...String(text).matchAll(re)]
      .map((m) => ({ lat: Number(m[1]), lng: Number(m[2]) }))
      .filter((p) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180);
    const pin = found[found.length - 1];
    if (pin) return pin;
  }
  return null;
}

/** Whether a link leads to Google Maps itself, not only to something that looks like it. */
export function isGoogleMaps(link: string): boolean {
  try {
    const { protocol, hostname, pathname } = new URL(link);
    if (!/^https?:$/.test(protocol)) return false;
    if (hostname === "maps.app.goo.gl" || /^maps\.google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(hostname)) return true;
    const isGoogle = hostname === "goo.gl" || /^(www\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(hostname);
    return isGoogle && /^\/maps(\/|$)/.test(pathname);
  } catch {
    return false;
  }
}

/** Whether the pasted text is a link (so a missing pin is worth saying). */
export const isLink = (text: string): boolean =>
  /https?:\/\/|goo\.gl\/|maps\.google\.|google\.[a-z.]+\/maps/i.test(String(text));
