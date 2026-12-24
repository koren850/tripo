// From a destination to the trip's map: how far it pans, and what "Save map offline" saves. Bounds are
// [[south, west], [north, east]] and never cross the 180° meridian (lib/shared.js refuses that).
import { OFFLINE, inBounds, type Bounds, type LatLng } from "../../../../lib/geo.js";
import type { Found } from "../../lib/geocode";
import { planAreas } from "../../map/offline";

const KM = 111.32; // of one degree of latitude
const round = (x: number) => Math.round(x * 1e4) / 1e4;
const clamp = ([[s, w], [n, e]]: Bounds): Bounds => [
  [round(Math.max(-85, s)), round(Math.max(-180, w))],
  [round(Math.min(85, n)), round(Math.min(180, e))],
];
/** An area of so many km around a point. */
export const boxAround = ({ lat, lng }: LatLng, km: number): Bounds => {
  const dLat = km / KM;
  const dLng = km / (KM * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
  return clamp([
    [lat - dLat, lng - dLng],
    [lat + dLat, lng + dLng],
  ]);
};
/** The smallest area that holds both. */
export const union = ([[s, w], [n, e]]: Bounds, [[S, W], [N, E]]: Bounds): Bounds => [
  [Math.min(s, S), Math.min(w, W)],
  [Math.max(n, N), Math.max(e, E)],
];
/** What both hold; null when they don't meet. */
export const common = ([[s, w], [n, e]]: Bounds, [[S, W], [N, E]]: Bounds): Bounds | null => {
  const b: Bounds = [
    [Math.max(s, S), Math.max(w, W)],
    [Math.min(n, N), Math.min(e, E)],
  ];
  return b[0][0] < b[1][0] && b[0][1] < b[1][1] ? b : null;
};
const grow = ([[s, w], [n, e]]: Bounds, by: number): Bounds =>
  clamp([
    [s - (n - s) * by, w - (e - w) * by],
    [n + (n - s) * by, e + (e - w) * by],
  ]);
/** Its middle. */
export const middle = ([[s, w], [n, e]]: Bounds): LatLng => ({ lat: round((s + n) / 2), lng: round((w + e) / 2) });

/** About how big the saved map of this area is, and whether it may be saved at all. */
export function offlineSize(bounds: Bounds) {
  const [a] = planAreas([], { offline: { bounds } });
  return { bytes: a.estBytes, fits: a.tiles <= OFFLINE.maxTiles };
}
const COMFY = 25_000_000; // a first suggestion, which people download on a phone
const LAND = new Set(["state", "country"]);
// What the search calls towns and addresses. Regions, mountains, islands and lakes come as "county" or "other".
const TOWN = new Set(["city", "district", "locality", "street", "house"]);
/** wide: a trip by car, which goes further out. */
export function areaOf(
  place: Pick<Found, "lat" | "lng" | "bounds" | "kind">,
  wide = false,
): { center: LatLng; bounds: Bounds; offline?: { bounds: Bounds } } {
  const at = { lat: round(place.lat), lng: round(place.lng) };
  const near = boxAround(at, 60);
  const b = place.bounds;
  const land =
    !!b &&
    (LAND.has(place.kind || "") ||
      (!TOWN.has(place.kind || "") &&
        (b[0][0] < near[0][0] || b[0][1] < near[0][1] || b[1][0] > near[1][0] || b[1][1] > near[1][1])));
  // Some towns reach far out to sea or hold islands a day away: what is near counts.
  const reach = b && (land ? b : common(b, near));
  const core = union(reach || boxAround(at, 5), boxAround(at, 3));
  const bounds = union(grow(core, land ? 0.1 : 0.35), boxAround(at, wide ? 80 : 15));
  if (land) return { center: at, bounds }; // too big to save whole: the app then saves the part with places in it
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
