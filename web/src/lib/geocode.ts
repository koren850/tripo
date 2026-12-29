// Place search: a name or address → places with their positions. Call it when the user submits, never while they type
// (the public server is for light use). The server is set in lib/geo.ts (GEOCODER); setGeocoder swaps the provider.
import type { LatLng } from "../../../lib/geo.ts";
import { isBusy, photonUrl, placesFound, type Found } from "../../../lib/photon.ts";
export type { Found };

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
  const lang = (globalThis.document?.documentElement.lang || "").split("-")[0];
  let res: Response;
  try {
    res = await fetch(photonUrl(q, { near, lang }), { signal: AbortSignal.timeout(10_000) });
  } catch {
    throw new GeocodeError(globalThis.navigator?.onLine === false ? "offline" : "failed");
  }
  if (!res.ok) throw new GeocodeError(isBusy(res.status) ? "busy" : "failed");
  const found = placesFound(await res.json().catch(() => null));
  if (!found) throw new GeocodeError("failed");
  return found;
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
