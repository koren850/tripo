// Place search: a name or address → places with their positions. Call it when the user submits, never while they type
// (the public server is for light use). The server is set in lib/geo.js (GEOCODER); setGeocoder swaps the provider.
import { GEOCODER, type Bounds, type LatLng } from "../../../lib/geo.js";

/** bounds: how far a town, region or country reaches (a single address has none). kind: "city", "state", "country", "house"…
 *  tag: what OpenStreetMap says it is, as "amenity=cafe", if the server tells. */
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
  return data.features.flatMap((f: any): Found[] => {
    const [lng, lat] = f?.geometry?.coordinates || [];
    const p = f?.properties || {};
    const street = [p.street, p.housenumber].filter(Boolean).join(" ");
    const name = String(p.name || street || p.city || "");
    if (!name || !Number.isFinite(lat) || !Number.isFinite(lng)) return [];
    const parts = [street, [p.postcode, p.city].filter(Boolean).join(" "), p.country].filter((x) => x && x !== name);
    const [w, n, e, s] = Array.isArray(p.extent) ? p.extent.map(Number) : [];
    const box = [s, w, n, e].every(Number.isFinite) && s < n && w < e; // (not across the 180° meridian)
    return [
      {
        name,
        address: parts.join(", "),
        lat,
        lng,
        ...(box
          ? {
              bounds: [
                [s, w],
                [n, e],
              ] as Bounds,
            }
          : {}),
        ...(typeof p.type === "string" ? { kind: p.type } : {}),
        ...(p.osm_key && p.osm_value ? { tag: `${p.osm_key}=${p.osm_value}` } : {}),
      },
    ];
  });
};

let provider = photon;
/** Use another search service (for tests). */
export const setGeocoder = (g: Geocoder) => {
  provider = g;
  kept.clear();
  restUntil = 0;
};

// Easy on the public server: the same question is asked once, two questions never within a second, and after "slow down"
// nothing for a minute, however often the button is pressed.
const kept = new Map<string, Found[]>();
let restUntil = 0;
let next = 0;
/** near: results close to this point come first. Fewer than two characters find nothing (and ask nothing). */
export async function search(q: string, near?: LatLng): Promise<Found[]> {
  const words = q.trim().replace(/\s+/g, " ").slice(0, 200);
  if (words.length < 2) return [];
  const key = JSON.stringify([words.toLowerCase(), near, globalThis.document?.documentElement.lang]);
  const had = kept.get(key);
  if (had) return had;
  if (Date.now() < restUntil) throw new GeocodeError("busy");
  const wait = next - Date.now();
  next = Math.max(next, Date.now()) + 1000;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  try {
    const found = await provider(words, near);
    kept.set(key, found);
    if (kept.size > 30) kept.delete(kept.keys().next().value!);
    return found;
  } catch (e) {
    if (e instanceof GeocodeError && e.code === "busy") restUntil = Date.now() + 60_000;
    throw e;
  }
}
