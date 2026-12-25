// Types for lib/area.js (used by the app).
import type { Bounds, LatLng } from "./geo.js";
/** A point, no more exact than a map needs it. */
export function point(at: LatLng): LatLng;
/** An area of so many km around a point. */
export function boxAround(at: LatLng, km: number): Bounds;
/** The smallest area that holds both. */
export function union(a: Bounds, b: Bounds): Bounds;
/** What both hold; null when they don't meet. */
export function common(a: Bounds, b: Bounds): Bounds | null;
/** Its middle. */
export function middle(bounds: Bounds): LatLng;
/** From a destination that was found to the trip's map. core: the destination itself. bounds: how far the map pans.
 *  isLand: a region or country, too big to save whole on a phone. wide: a trip by car, which goes further out. */
export function reachOf(
  place: LatLng & { bounds?: Bounds; kind?: string },
  wide?: boolean,
): { center: LatLng; core: Bounds; bounds: Bounds; isLand: boolean };
