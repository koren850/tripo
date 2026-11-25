// Map tile maths shared by the offline list (/api/media) and Claude's trip-settings tool.
// Tiles use the usual web map grid (Web Mercator, z/x/y). The map shows 1024 px tiles at 512 px, so tile zoom z covers
// what the map shows at zoom z + 1.
export const MAX_OFFLINE_TILES = 1500;
const lon2x = (lng, z) => Math.floor(((lng + 180) / 360) * 2 ** z);
const lat2y = (lat, z) => { const r = (lat * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };

/** The tiles (z, x, y) of an offline area { bounds: [[s, w], [n, e]], minZoom, maxZoom }, far-out zooms first, at most MAX. */
export function offlineTiles(o) {
  const out = [], b = o?.bounds;
  if (!Array.isArray(b) || b.length !== 2) return out;
  for (let z = Math.max(1, o.minZoom ?? 12); z <= Math.min(16, o.maxZoom ?? 16); z++) {
    const x0 = lon2x(b[0][1], z), x1 = lon2x(b[1][1], z), y0 = lat2y(b[1][0], z), y1 = lat2y(b[0][0], z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) { if (out.length >= MAX_OFFLINE_TILES) return out; out.push([z, x, y]); }
  }
  return out;
}
/** How many tiles an offline area would need, without the cap (to tell Claude when it is too big). */
export function countTiles(o) {
  const b = o?.bounds; let n = 0;
  if (!Array.isArray(b)) return 0;
  for (let z = Math.max(1, o.minZoom ?? 12); z <= Math.min(16, o.maxZoom ?? 16); z++)
    n += (lon2x(b[1][1], z) - lon2x(b[0][1], z) + 1) * (lat2y(b[0][0], z) - lat2y(b[1][0], z) + 1);
  return n;
}
