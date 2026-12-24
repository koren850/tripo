// Place search: a name or address → places with their positions. Call it when the user submits, never while they type
// (the public server is for light use). The server is set in lib/geo.js (GEOCODER); setGeocoder swaps the provider.
import { GEOCODER, type Bounds, type LatLng } from "../../../lib/geo.js";

/** A place that was found. bounds: how far a town, region or country reaches (a single address has none). kind: "city",
 *  "state", "country", "house"… tag: what OpenStreetMap says it is, as "amenity=cafe", if the server tells. */
export type Found = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  bounds?: Bounds;
  kind?: string;
  tag?: string;
};
/** A search service: words, and where to look first → places. Throws GeocodeError. */
export type Geocoder = (q: string, near?: LatLng) => Promise<Found[]>;
/** Thrown by search: "offline" (no connection), "busy" (asked to slow down), "failed" (anything else). */
export class GeocodeError extends Error {
  code: "offline" | "busy" | "failed";
  constructor(code: GeocodeError["code"]) {
    super(code);
    this.code = code;
  }
}

/** One of Photon's answers. Empty: it has no name or no position. */
function foundIn(feature: any): Found[] {
  const [lng, lat] = feature?.geometry?.coordinates || [];
  const p = feature?.properties || {};
  const street = [p.street, p.housenumber].filter(Boolean).join(" ");
  const name = String(p.name || street || p.city || "");
  if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
  const town = [p.postcode, p.city].filter(Boolean).join(" ");
  const address = [street, town, p.country].filter((part) => part && part !== name).join(", ");
  const found: Found = { name, address, lat, lng };
  const [west, north, east, south] = Array.isArray(p.extent) ? p.extent.map(Number) : [];
  // (not across the 180° meridian)
  if ([south, west, north, east].every(Number.isFinite) && south < north && west < east)
    found.bounds = [
      [south, west],
      [north, east],
    ];
  if (typeof p.type === "string") found.kind = p.type;
  if (p.osm_key && p.osm_value) found.tag = `${p.osm_key}=${p.osm_value}`;
  return [found];
}
/** Photon (https://github.com/komoot/photon). */
const photon: Geocoder = async (q, near) => {
  const url = new URL(GEOCODER.url);
  // Without lang the server follows the browser's Accept-Language; a language it lacks is an error, so: the local names.
  const lang = (globalThis.document?.documentElement.lang || "").split("-")[0];
  url.search = String(
    new URLSearchParams({
      q,
      limit: "8",
      lang: GEOCODER.langs.includes(lang) ? lang : "default",
      ...(near ? { lat: String(near.lat), lon: String(near.lng) } : {}),
    }),
  );
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GeocodeError(globalThis.navigator?.onLine === false ? "offline" : "failed");
  }
  if (!res.ok) throw new GeocodeError([403, 429, 503].includes(res.status) ? "busy" : "failed");
  const data = await res.json().catch(() => null);
  if (!Array.isArray(data?.features)) throw new GeocodeError("failed");
  return data.features.flatMap(foundIn);
};

let provider = photon;
/** Use another search service (for tests). */
export const setGeocoder = (g: Geocoder) => {
  provider = g;
  kept.clear();
  restUntil = 0;
};

/* ---------- searching ---------- */
// Easy on the public server: the same question is asked once, two questions never within a second, and after "slow down"
// nothing for a minute, however often the button is pressed.
const kept = new Map<string, Found[]>();
/** How many answers are kept. */
const KEEP = 30;
let restUntil = 0;
let nextAt = 0;
/** near: results close to this point come first. Fewer than two characters find nothing (and ask nothing). */
export async function search(q: string, near?: LatLng): Promise<Found[]> {
  const words = q.trim().replace(/\s+/g, " ").slice(0, 200);
  if (words.length < 2) return [];
  const key = JSON.stringify([words.toLowerCase(), near, globalThis.document?.documentElement.lang]);
  const had = kept.get(key);
  if (had) return had;
  if (Date.now() < restUntil) throw new GeocodeError("busy");
  const wait = nextAt - Date.now();
  nextAt = Math.max(nextAt, Date.now()) + 1000;
  if (wait > 0) await new Promise((done) => setTimeout(done, wait));
  try {
    const found = await provider(words, near);
    kept.set(key, found);
    if (kept.size > KEEP) kept.delete(kept.keys().next().value!); // the oldest
    return found;
  } catch (e) {
    if (e instanceof GeocodeError && e.code === "busy") restUntil = Date.now() + 60_000;
    throw e;
  }
}
