// Map facts and maths shared by the app and the Worker: the outside map services (the Worker's security policy must
// allow exactly these), the offline limits, distances and tile counts.

export type Bounds = [[number, number], [number, number]];
// [[south, west], [north, east]]
/** A point on the map, in degrees. */
export type LatLng = { lat: number; lng: number };

/** Vector map: OpenFreeMap (terms: https://openfreemap.org/tos/). Styles, tiles, glyphs and sprites all come from
 *  here. */
export const TILE_HOST = "https://tiles.openfreemap.org";
/** Place search (web/src/lib/geocode.ts, and worker/find.ts for assistants). Photon's public server is for light use
 *  only, and only when the user submits. To use another Photon server, change url, and set the Worker's PHOTON_URL.
 *  langs: what the public server translates into. */
export const GEOCODER = {
  url: "https://photon.komoot.io/api/",
  langs: ["de", "en", "fr"],
};
/** "Save for offline": started by the user, never more than this. Not below zoom 8: those tiles carry names in about 80
 *  languages, and zooms 0 to 9 alone passed 50 MB. */
export const OFFLINE = {
  minZoom: 8,
  maxZoom: 14,
  maxTiles: 3000,
  maxBytes: 50_000_000,
  parallel: 4,
};

const rad = (x: number) => (x * Math.PI) / 180;
/** Straight-line distance in metres between two {lat, lng} points. */
export function distanceM(a: LatLng, b: LatLng): number {
  const h =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}
/** bounds are [[south, west], [north, east]] everywhere (they never cross the 180° meridian). */
export const inBounds = (lat: number, lng: number, [[s, w], [n, e]]: Bounds): boolean =>
  lat >= s && lat <= n && lng >= w && lng <= e;

// The usual web map grid (Web Mercator z/x/y). It stops at ±85.05°.
const tileX = (lng: number, z: number) => Math.min(2 ** z - 1, Math.max(0, Math.floor(((lng + 180) / 360) * 2 ** z)));
const tileY = (lat: number, z: number) => {
  const r = rad(Math.max(-85.05, Math.min(85.05, lat)));
  return Math.min(
    2 ** z - 1,
    Math.max(0, Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z)),
  );
};
/** The tiles of one zoom level that cover bounds: x0…x1 and y0…y1 (inclusive). */
export const tileRange = ([[s, w], [n, e]]: Bounds, z: number): { x0: number; x1: number; y0: number; y1: number } => ({
  x0: tileX(w, z),
  x1: tileX(e, z),
  y0: tileY(n, z),
  y1: tileY(s, z),
});
/** How many tiles cover bounds from minZoom to maxZoom. */
export function countTiles(
  bounds: Bounds,
  minZoom: number = OFFLINE.minZoom,
  maxZoom: number = OFFLINE.maxZoom,
): number {
  let n = 0;
  for (let z = minZoom; z <= maxZoom; z++) {
    const r = tileRange(bounds, z);
    n += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  }
  return n;
}
