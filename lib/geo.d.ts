// Types for lib/geo.js (used by the app).
export type Bounds = [[number, number], [number, number]]; // [[south, west], [north, east]]
/** A point on the map, in degrees. */
export type LatLng = { lat: number; lng: number };
/** Vector map: OpenFreeMap (terms: https://openfreemap.org/tos/). Styles, tiles, glyphs and sprites all come from here. */
export const TILE_HOST: string;
/** Place search (web/src/lib/geocode.ts). Photon's public server is for light use only, and only when the user submits.
 *  To use another Photon server, change url (and nothing else). langs: what the public server translates into. */
export const GEOCODER: { url: string; langs: string[] };
/** "Save for offline": started by the user, never more than this. Not below zoom 8: those tiles carry names in about 80
 *  languages, and zooms 0 to 9 alone passed 50 MB. */
export const OFFLINE: { minZoom: number; maxZoom: number; maxTiles: 3000; maxBytes: 50_000_000; parallel: 4 };
/** Straight-line distance in metres between two {lat, lng} points. */
export function distanceM(a: LatLng, b: LatLng): number;
/** bounds are [[south, west], [north, east]] everywhere (they never cross the 180° meridian). */
export function inBounds(lat: number, lng: number, bounds: Bounds): boolean;
/** The tiles of one zoom level that cover bounds: x0…x1 and y0…y1 (inclusive). */
export function tileRange(bounds: Bounds, z: number): { x0: number; x1: number; y0: number; y1: number };
/** How many tiles cover bounds from minZoom to maxZoom. */
export function countTiles(bounds: Bounds, minZoom?: number, maxZoom?: number): number;
