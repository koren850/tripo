// GET /tiles/<z>/<x>/<y>.jpg (street map) or <y>t.jpg (topographic, trip/config.mapStyle "topo") — a map tile of this
// trip (1024 px "retina" JPEG; the map shows it at 512 px, one zoom up). Tiles are stored in the trip's database. One we
// don't have yet is drawn once by Esri (World Street Map or World Topo Map), saved, and served from here from then on
// (phones also keep them). New tiles are only drawn inside the
// trip's map area (trip/config.bounds), so nobody can fill the database with the rest of the world.
// Only signed-in people get here (_middleware.js).
import { HEX, fromHex } from "../../../../lib/bytes.js";
import { MAP_STYLES } from "../../../../lib/tiles.js";
// The trip's map style (trip/config.mapStyle: streets or topo; a topo tile's name ends in "t"). The database keeps one
// style: changing it clears the stored tiles (lib/store.js), and a tile of the other style is never drawn.
const esri = (style) => `https://services.arcgisonline.com/ArcGIS/rest/services/${MAP_STYLES[style] || MAP_STYLES.streets}/MapServer/export`;
const MAX_TILES = 2500;
const HEADERS = { "content-type": "image/jpeg", "Cache-Control": "private, max-age=2592000" };
const notFound = () => new Response("not found", { status: 404, headers: { "Cache-Control": "no-store" } });

const WORLD = 2 * Math.PI * 6378137; // Web Mercator width in metres
/** The tile's box in Web Mercator metres: [west, south, east, north]. */
function mercatorBox(z, x, y) {
  const w = WORLD / 2 ** z, west = -WORLD / 2 + x * w, north = WORLD / 2 - y * w;
  return [west, north - w, west + w, north];
}
/** The tile's box in degrees: [[south, west], [north, east]]. */
function degreeBox(z, x, y) {
  const lng = (x) => (x / 2 ** z) * 360 - 180;
  const lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** z))) * 180) / Math.PI;
  return [[lat(y + 1), lng(x)], [lat(y), lng(x + 1)]];
}
const overlaps = (a, b) => a[0][0] < b[1][0] && a[1][0] > b[0][0] && a[0][1] < b[1][1] && a[1][1] > b[0][1];

export async function onRequestGet({ params, env }) {
  const m = /^(\d{1,6})(t?)(?:\.jpg)?$/.exec(String(params.y)), style = m?.[2] ? "topo" : "streets";
  const z = Number(params.z), x = Number(params.x), y = m ? Number(m[1]) : NaN;
  if (![z, x, y].every(Number.isInteger) || z < 1 || z > 16 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return notFound();
  const row = await env.DB.prepare(`SELECT ${HEX} h FROM tiles WHERE z = ?1 AND x = ?2 AND y = ?3`).bind(z, x, y).first();
  if (row) return new Response(fromHex(row.h), { headers: HEADERS });

  // Not stored yet: only inside the trip's area (far-out zooms, which cover the whole area in a few tiles, are always fine).
  const cfg = await env.DB.prepare("SELECT json_extract(data, '$.bounds') b, json_extract(data, '$.mapStyle') s FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0").first();
  if ((cfg?.s === "topo" ? "topo" : "streets") !== style) return notFound();
  let bounds = null;
  try { bounds = JSON.parse(cfg?.b || "null"); } catch {}
  // Outside the area only the far-out world view (zoom ≤ 5, about 1,400 tiles in all), so a signed-in visitor can't fill
  // the database with the rest of the world.
  if (z > 5 && !(Array.isArray(bounds) && overlaps(degreeBox(z, x, y), bounds))) return notFound();

  const r = await fetch(`${esri(style)}?bbox=${mercatorBox(z, x, y).join(",")}&bboxSR=3857&imageSR=3857&size=1024,1024&format=jpg&dpi=192&f=image`, { cf: { cacheTtl: 86400 } });
  if (!r.ok || !(r.headers.get("content-type") || "").startsWith("image/")) return new Response("tile unavailable", { status: 502, headers: { "Cache-Control": "no-store" } });
  const buf = await r.arrayBuffer();
  // Keep only a real map picture (Esri answers some errors with a tiny image).
  // Kept: real map pictures (Esri's "no data" image is a few KB; open sea is ~10 KB), while the trip's database has room
  // (a D1 database holds 500 MB: about 2,500 tiles ≈ 220 MB, the rest for photos and data).
  let keep = buf.byteLength > 6_000 && buf.byteLength < 1_900_000;
  if (keep) keep = ((await env.DB.prepare("SELECT count(*) n FROM tiles").first().catch(() => null))?.n ?? MAX_TILES) < MAX_TILES;
  if (keep) await env.DB.prepare("INSERT OR IGNORE INTO tiles (z, x, y, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(z, x, y, buf, Date.now()).run().catch(() => {});
  // A picture we didn't keep (maybe an error image) must not stay in phones for a month either.
  return new Response(buf, { headers: keep ? HEADERS : { "content-type": "image/jpeg", "Cache-Control": "no-store" } });
}
