// Map tile maths shared by the offline list (the app and /api/media) and Claude's trip-settings tool.
// Tiles use the usual web map grid (Web Mercator, z/x/y). The map shows 1024 px tiles at 512 px, so tile zoom z covers
// what the map shows at zoom z + 1.
export const MAX_OFFLINE_TILES = 1500;
const lon2x = (lng, z) => Math.floor(((lng + 180) / 360) * 2 ** z);
// Web Mercator stops at ±85.05° (beyond it y is outside the grid or infinite).
const lat2y = (lat, z) => { const r = (Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180; return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z); };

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

/** Everything a phone keeps for offline use, as { url: version }: every place photo (small versions first, then full),
 *  then the offline area's tiles from far out to close in. The app works it out from its own copy of the trip (no
 *  request); /api/media gives the same list to scripts and tests. `imgs` are the places' `img` values. */
/** Everything a phone keeps offline: each place's main photo (small and full), the small versions of its gallery
 *  photos (gallery: place.imgs lists; the full ones are kept once looked at) and the offline map tiles. */
/** Map styles (trip/config.mapStyle): Esri's street map (default) or its topographic map (contours, trails) for nature
 *  trips. A topo tile's file name ends in "t" (/tiles/14/8848/5552t.jpg), so phones never mix up the two. */
export const MAP_STYLES = { streets: "World_Street_Map", topo: "World_Topo_Map" };
export const tileName = (z, x, y, style) => `/tiles/${z}/${x}/${y}${style === "topo" ? "t" : ""}.jpg`;
export function mediaUrls(offline, imgs, gallery = [], style) {
  const asset = (i) => typeof i === "string" && /^asset:[0-9a-f]{32}$/.test(i);
  const ids = imgs.filter(asset).map((i) => i.slice(6));
  const media = {};
  for (const id of ids) media[`/_blob/${id}-s`] = "1";
  for (const list of gallery) if (Array.isArray(list)) for (const i of list) if (asset(i)) media[`/_blob/${i.slice(6)}-s`] = "1";
  for (const id of ids) media[`/_blob/${id}`] = "1";
  for (const [z, x, y] of offlineTiles(offline)) media[tileName(z, x, y, style)] = "1";
  return media;
}
