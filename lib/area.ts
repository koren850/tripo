// How far a trip's map reaches: areas around points and places, and from a destination to the area of a trip. Used by the
// app and by create_trip (worker/mcp/tools/create.ts). Bounds are [[south, west], [north, east]] and never cross the 180°
// meridian (lib/trip-config.ts refuses that).
import type { Bounds, LatLng } from "./geo.ts";

const KM = 111.32; // of one degree of latitude
const round = (x: number) => Math.round(x * 1e4) / 1e4;
const clamp = ([[s, w], [n, e]]: Bounds): Bounds => [
  [round(Math.max(-85, s)), round(Math.max(-180, w))],
  [round(Math.min(85, n)), round(Math.min(180, e))],
];
/** A point, no more exact than a map needs it. */
export const point = ({ lat, lng }: LatLng): LatLng => ({ lat: round(lat), lng: round(lng) });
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
  const both: Bounds = [
    [Math.max(s, S), Math.max(w, W)],
    [Math.min(n, N), Math.min(e, E)],
  ];
  return both[0][0] < both[1][0] && both[0][1] < both[1][1] ? both : null;
};
const grow = ([[s, w], [n, e]]: Bounds, by: number) =>
  clamp([
    [s - (n - s) * by, w - (e - w) * by],
    [n + (n - s) * by, e + (e - w) * by],
  ]);
/** Its middle. */
export const middle = ([[s, w], [n, e]]: Bounds): LatLng => ({ lat: round((s + n) / 2), lng: round((w + e) / 2) });

const LAND = new Set(["state", "country"]);
// What the search calls towns and addresses. Regions, mountains, islands and lakes come as "county" or "other".
const TOWN = new Set(["city", "district", "locality", "street", "house"]);
/** From a destination that was found to the trip's map. core: the destination itself. bounds: how far the map pans.
 *  isLand: a region or country, too big to save whole on a phone. wide: a trip by car, which goes further out. */
export function reachOf(
  place: LatLng & { bounds?: Bounds; kind?: string },
  wide: boolean = false,
): { center: LatLng; core: Bounds; bounds: Bounds; isLand: boolean } {
  const center = point(place);
  const near = boxAround(center, 60);
  const own = place.bounds;
  const isLand =
    !!own &&
    (LAND.has(place.kind || "") ||
      (!TOWN.has(place.kind || "") &&
        (own[0][0] < near[0][0] || own[0][1] < near[0][1] || own[1][0] > near[1][0] || own[1][1] > near[1][1])));
  // Some towns reach far out to sea or hold islands a day away: what is near counts.
  const reach = own && (isLand ? own : common(own, near));
  const core = union(reach || boxAround(center, 5), boxAround(center, 3));
  const bounds = union(grow(core, isLand ? 0.1 : 0.35), boxAround(center, wide ? 80 : 15));
  return { center, core, bounds, isLand };
}
