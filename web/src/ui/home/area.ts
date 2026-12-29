// From a destination to the trip's map: how far it pans (lib/area.ts), and what "Save map offline" saves.
import { boxAround, reachOf, union } from "../../../../lib/area.ts";
import { OFFLINE, inBounds, type Bounds, type LatLng } from "../../../../lib/geo.ts";
import type { Found } from "../../lib/geocode";
import { planAreas } from "../../map/offline";

export { boxAround, common, middle, union } from "../../../../lib/area.ts";
const round = (x: number) => Math.round(x * 1e4) / 1e4;

/** About how big the saved map of this area is, and whether it may be saved at all. */
export function offlineSize(bounds: Bounds) {
  const [a] = planAreas([], { offline: { bounds } });
  return { bytes: a.estBytes, fits: a.tiles <= OFFLINE.maxTiles };
}
const COMFY = 25_000_000; // a first suggestion, which people download on a phone
/** wide: a trip by car, which goes further out. */
export function areaOf(
  place: Pick<Found, "lat" | "lng" | "bounds" | "kind">,
  wide = false,
): { center: LatLng; bounds: Bounds; offline?: { bounds: Bounds } } {
  const { center: at, core, bounds, isLand } = reachOf(place, wide);
  if (isLand) return { center: at, bounds }; // too big to save whole: the app then saves the part with places in it
  let off = core;
  for (let i = 0; i < 40 && (!offlineSize(off).fits || offlineSize(off).bytes > COMFY); i++) {
    const [[s, w], [n, e]] = off;
    const k = 0.88;
    off = [
      [round(at.lat - (at.lat - s) * k), round(at.lng - (at.lng - w) * k)],
      [round(at.lat + (n - at.lat) * k), round(at.lng + (e - at.lng) * k)],
    ];
  }
  return { center: at, bounds, offline: { bounds: off } };
}
/** The places (with a position) that lie outside. */
export const outside = <T extends { lat?: number | null; lng?: number | null }>(places: Iterable<T>, b: Bounds): T[] =>
  [...places].filter((p) => typeof p.lat === "number" && typeof p.lng === "number" && !inBounds(p.lat, p.lng, b));
/** Around all of these, with some air. null: none has a position. */
export function around(places: Iterable<{ lat?: number | null; lng?: number | null }>): Bounds | null {
  let b: Bounds | null = null;
  for (const p of places)
    if (typeof p.lat === "number" && typeof p.lng === "number") {
      const x = boxAround({ lat: p.lat, lng: p.lng }, 1.5);
      b = b ? union(b, x) : x;
    }
  return b;
}
