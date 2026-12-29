// What "save offline" would save: which area, which tiles of it, and a guess of how big that is.
import { OFFLINE, tileRange, type Bounds } from "../../../lib/geo.ts";

/** What would be saved. estBytes: a guess of its size. */
export type Area = { bounds: Bounds; tiles: number; estBytes: number };
/** One tile of the map. */
export type Tile = [z: number, x: number, y: number];
/** The tiles to save at one zoom, from x0 to x1 and y0 to y1, and the middle of the area. Up to zoom 13 with one more tile
 *  all round, so that the screen beyond the area's edge isn't blank (at zoom 14 the map then shows the tile of zoom 13, a
 *  little simpler). */
function tilesAt(bounds: Bounds, z: number) {
  const { x0, x1, y0, y1 } = tileRange(bounds, z);
  const more = z < OFFLINE.maxZoom ? 1 : 0;
  const last = 2 ** z - 1;
  return {
    x0: Math.max(0, x0 - more),
    x1: Math.min(last, x1 + more),
    y0: Math.max(0, y0 - more),
    y1: Math.min(last, y1 + more),
    middle: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 },
  };
}
/** The zooms that are saved: 8 to 14. */
const ZOOMS = Array.from({ length: OFFLINE.maxZoom - OFFLINE.minZoom + 1 }, (_, i) => OFFLINE.minZoom + i);
/** The area's tiles, zoom by zoom, the middle first. */
export function areaTiles(bounds: Bounds): Tile[] {
  return ZOOMS.flatMap((z) => {
    const { x0, x1, y0, y1, middle } = tilesAt(bounds, z);
    const tiles: Tile[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([z, x, y]);
    const fromMiddle = ([, x, y]: Tile) => Math.hypot(x - middle.x, y - middle.y);
    return tiles.sort((a, b) => fromMiddle(a) - fromMiddle(b));
  });
}
/** How many tiles each zoom has, without listing them (an area can be a whole country). */
const tileCounts = (bounds: Bounds) =>
  ZOOMS.map((z) => {
    const { x0, x1, y0, y1 } = tilesAt(bounds, z);
    return (x1 - x0 + 1) * (y1 - y0 + 1);
  });

/* How big will it be? A zoom 14 tile is 4 KB in the hills and 600 KB in Tokyo, so counting tiles alone was wrong by up to 13
   times. Average KB of a tile at zooms 8 to 14 in a city and in the country (seven areas saved in December 2026), and
   where this area lies between them: from the tiles of it that the map has already shown, else from its size. */
const CITY_KB = [150, 160, 110, 85, 115, 105, 370];
const COUNTRY_KB = [225, 165, 90, 50, 24, 11, 7];
const OTHER_KB = 2700; // letters and icons
const seen = new Map<string, number>(); // "z/x/y" → bytes, of tiles this map has shown
/** The map has shown this tile, "z/x/y": from its size the size of an area is guessed. */
export const tileSeen = (tile: string, bytes: number) => {
  seen.set(tile, bytes);
};
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
/** The average KB of this area's tiles at one zoom, of those that were shown; null when none was. */
function averageSeen(bounds: Bounds, zoom: number) {
  const { x0, x1, y0, y1 } = tileRange(bounds, zoom);
  const sizes: number[] = [];
  for (const [tile, bytes] of seen) {
    const [z, x, y] = tile.split("/").map(Number);
    if (z === zoom && x >= x0 && x <= x1 && y >= y0 && y <= y1) sizes.push(bytes / 1000);
  }
  return sizes.length ? sum(sizes) / sizes.length : null;
}
/** Where the area lies between the country (0) and a city (1, or a little more). lastCount: its tiles at zoom 14. */
function density(bounds: Bounds, lastCount: number) {
  // The zooms that tell most come first.
  for (const zoom of [13, 12, 14, 11]) {
    const average = averageSeen(bounds, zoom);
    if (average === null) continue;
    const country = COUNTRY_KB[zoom - OFFLINE.minZoom];
    const city = CITY_KB[zoom - OFFLINE.minZoom];
    return Math.max(0, Math.min(1.2, Math.log(Math.max(1, average) / country) / Math.log(city / country)));
  }
  return Math.max(0, Math.min(1, 1 - Math.log10(lastCount / 40)));
}
/** The bytes of an area. counts: its tiles at each zoom. */
function estimate(bounds: Bounds, counts: number[]) {
  const dense = density(bounds, counts[counts.length - 1]);
  const tilesKb = counts.map((count, i) => count * COUNTRY_KB[i] * (CITY_KB[i] / COUNTRY_KB[i]) ** dense);
  // × 0.7: what is on screen first is the middle, the densest part. Measured: between 25% too low and 50% too high.
  const kb = OTHER_KB + 0.7 * sum(tilesKb);
  return Math.min(OFFLINE.maxBytes, Math.round(1000 * kb)); // saving stops there
}

type At = { lat?: number | null; lng?: number | null };
/** A box around the places, and about a kilometre more; undefined without any. */
function boundsAround(places: Iterable<At>): Bounds | undefined {
  const spots = [...places].filter(
    (p): p is { lat: number; lng: number } => typeof p.lat === "number" && typeof p.lng === "number",
  );
  if (!spots.length) return undefined;
  const lats = spots.map((p) => p.lat);
  const lngs = spots.map((p) => p.lng);
  const more = 0.01;
  return [
    [Math.min(...lats) - more, Math.min(...lngs) - more],
    [Math.max(...lats) + more, Math.max(...lngs) + more],
  ];
}
/** What "Save for offline" would save. One area for now (config.offline, else a box around the places); none for a trip
 *  with neither. More than OFFLINE.maxTiles tiles: too big to save. */
export function planAreas(places: Iterable<At>, config: { offline?: { bounds: Bounds } | null }): Area[] {
  const bounds = config.offline?.bounds || boundsAround(places);
  if (!bounds) return [];
  const counts = tileCounts(bounds);
  return [{ bounds, tiles: sum(counts), estBytes: estimate(bounds, counts) }];
}
/** Whether what is saved still covers the area (the trip's settings may have changed since). */
export function covers(saved: { bounds: Bounds }, area: { bounds: Bounds }) {
  const [[south, west], [north, east]] = saved.bounds;
  const [[s, w], [n, e]] = area.bounds;
  return s >= south && w >= west && n <= north && e <= east;
}
