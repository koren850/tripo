// How to ask Photon (https://github.com/komoot/photon), the place search, and how to read its answers. The app asks when
// someone presses search (web/src/lib/geocode.ts), the Worker for an assistant (worker/find.js). Types: lib/photon.d.ts.
import { GEOCODER } from "./geo.js";

/** The address to ask. near: what is close to this point comes first. lang: names in that language, if the server has it;
 *  otherwise the local ones (always say which: without it the server takes the browser's, and one it lacks is an error).
 *  @param {string} words @param {{near?: import("./geo.js").LatLng, lang?: string, limit?: number, server?: string}} [o] server: another Photon */
export function photonUrl(words, { near, lang = "", limit = 8, server = GEOCODER.url } = {}) {
  const url = new URL(server);
  url.search = String(
    new URLSearchParams({
      q: words,
      limit: String(limit),
      lang: GEOCODER.langs.includes(lang) ? lang : "default",
      ...(near ? { lat: String(near.lat), lon: String(near.lng) } : {}),
    }),
  );
  return url;
}

/** One of Photon's answers as a list of one place. Empty: it has no name or no position. */
function foundIn(feature) {
  const [lng, lat] = feature?.geometry?.coordinates || [];
  const p = feature?.properties || {};
  const street = [p.street, p.housenumber].filter(Boolean).join(" ");
  const name = String(p.name || street || p.city || "");
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const town = [p.postcode, p.city].filter(Boolean).join(" ");
  const address = [street, town, p.country].filter((part) => part && part !== name).join(", ");
  /** @type {import("./photon.js").Found} */
  const found = { name, address, lat, lng };
  const [west, north, east, south] = Array.isArray(p.extent) ? p.extent.map(Number) : [];
  // (not across the 180° meridian)
  if ([south, west, north, east].every(Number.isFinite) && south < north && west < east)
    found.bounds = [
      [south, west],
      [north, east],
    ];
  if (typeof p.type === "string") found.kind = p.type;
  if (typeof p.state === "string" && p.state !== name) found.region = p.state;
  if (p.osm_key && p.osm_value) found.tag = `${p.osm_key}=${p.osm_value}`;
  return [found];
}
/** The places in Photon's answer, or null when it isn't one. */
export const placesFound = (data) => (Array.isArray(data?.features) ? data.features.flatMap(foundIn) : null);
/** Whether this status means: not so fast, ask again later. */
export const isBusy = (status) => [403, 429, 503].includes(status);
