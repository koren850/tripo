// Types for lib/geo.js (used by the app).
export type Bounds = [[number, number], [number, number]]; // [[south, west], [north, east]]
export type LatLng = { lat: number; lng: number };
export const TILE_HOST: string;
export const GEOCODER: { url: string; langs: string[] };
export const OFFLINE: { minZoom: number; maxZoom: number; maxTiles: 3000; maxBytes: 50_000_000; parallel: 4 };
export function distanceM(a: LatLng, b: LatLng): number;
export function inBounds(lat: number, lng: number, bounds: Bounds): boolean;
export function tileRange(bounds: Bounds, z: number): { x0: number; x1: number; y0: number; y1: number };
export function countTiles(bounds: Bounds, minZoom?: number, maxZoom?: number): number;
