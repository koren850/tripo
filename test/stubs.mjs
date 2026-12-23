// Stand-ins for the outside services, so that no test ever asks them: OpenFreeMap (map) and Photon (place search).
// Any other outside address is refused and listed in `escaped`, which fails the test (test/helpers.mjs).
import sharp from "sharp";
import { GEOCODER, TILE_HOST } from "../lib/geo.js";

/* ---------- one vector tile: land everywhere, water in its left half, a street across ---------- */
const varint = (n) => { const out = []; for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128); return [...out, n]; };
const bytes = (field, b) => [...varint(field * 8 + 2), ...varint(b.length), ...b], number = (field, n) => [...varint(field * 8), ...varint(n)];
const text = (field, s) => bytes(field, [...Buffer.from(s)]), zig = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
/** @param {[string, string][]} tags */
function layer(name, type, geometry, tags) {
  const feature = [...bytes(2, tags.flatMap((_, i) => [i, i])), ...number(3, type), ...bytes(4, geometry.flatMap(varint))];
  return bytes(3, [...number(15, 2), ...text(1, name), ...bytes(2, feature), ...tags.flatMap(([k]) => text(3, k)), ...tags.flatMap(([, v]) => bytes(4, text(1, v))), ...number(5, 4096)]);
}
const box = (x1, x2) => [9, zig(x1), 0, 26, zig(x2 - x1), 0, 0, zig(4096), zig(x1 - x2), 0, 15];
export const TILE = Buffer.from([
  ...layer("landcover", 3, box(0, 4096), [["class", "grass"], ["subclass", "park"]]),
  ...layer("water", 3, box(0, 2048), [["class", "lake"]]),
  ...layer("transportation", 2, [9, 0, zig(1024), 10, zig(4096), 0], [["class", "primary"]]),
]);
const sprite = await sharp({ create: { width: 2, height: 2, channels: 4, background: "#0000" } }).png().toBuffer();
const DATED = `${TILE_HOST}/planet/20270101_000000_pt`;
const TILEJSON = { tilejson: "3.0.0", tiles: [`${DATED}/{z}/{x}/{y}.pbf`], minzoom: 0, maxzoom: 14, bounds: [-180, -85.05, 180, 85.05], attribution: "OpenFreeMap",
  vector_layers: ["landcover", "water", "transportation"].map((id) => ({ id, fields: { class: "String" } })) };
const STYLE = { version: 8, sources: { openmaptiles: { type: "vector", url: `${TILE_HOST}/planet` } }, glyphs: `${TILE_HOST}/fonts/{fontstack}/{range}.pbf`, sprite: `${TILE_HOST}/sprites/ofm_f384/ofm`,
  layers: [{ id: "background", type: "background", paint: { "background-color": "#f8f4f0" } }, { id: "water", type: "fill", source: "openmaptiles", "source-layer": "water", paint: { "fill-color": "#9ebdff" } }] };

const json = (body, type = "application/json") => ({ contentType: type, body: JSON.stringify(body) });
/** @param {URL} u */
function map({ pathname: p }) {
  if (/^\/styles\//.test(p)) return json(STYLE);
  if (/^\/planet\/?$/.test(p)) return json(TILEJSON);
  if (p.startsWith("/fonts/")) return { contentType: "application/x-protobuf", body: "" }; // a file with no letters in it
  if (/\.(pbf|mvt)$/.test(p)) return { contentType: "application/x-protobuf", body: TILE };
  if (/^\/sprites\/.*\.json$/.test(p)) return json({});
  if (/\.(png|jpg|webp)$/.test(p)) return { contentType: "image/png", body: sprite };
  return { status: 404, body: "" };
}
/** What the place search finds: one invented café in Lisbon for any words, nothing for "nowhere". @param {URL} u */
function search(u) {
  const q = u.searchParams.get("q") || "";
  const features = q.includes("nowhere") ? [] : [{ type: "Feature", geometry: { type: "Point", coordinates: [-9.1412, 38.7123] },
    properties: { osm_id: 1, osm_type: "N", osm_key: "amenity", osm_value: "cafe", type: "house", name: `Café ${q}`, street: "Rua Exemplo", housenumber: "7", postcode: "1100-001", city: "Lisboa", country: "Portugal", countrycode: "PT" } }];
  return json({ type: "FeatureCollection", features });
}

/** Answer for the outside services in this browser context. Returns what was asked: {tiles, searches, escaped} (addresses).
 *  `down: true` afterwards makes them unreachable. @param {import("playwright").BrowserContext} ctx @param {string} base */
export async function stubOutside(ctx, base) {
  const seen = { tiles: [], searches: [], escaped: [], down: false }, own = new URL(base).origin;
  await ctx.route((u) => /^https?:$/.test(u.protocol) && u.origin !== own, (route) => {
    const u = new URL(route.request().url()), isMap = u.origin === new URL(TILE_HOST).origin, isSearch = u.origin === new URL(GEOCODER.url).origin;
    if (!isMap && !isSearch) { seen.escaped.push(u.href); return route.abort(); }
    if (seen.down) return route.abort("internetdisconnected");
    if (isSearch) seen.searches.push(u.href); else if (/\.(pbf|mvt)$/.test(u.pathname) && !u.pathname.startsWith("/fonts/")) seen.tiles.push(u.pathname);
    return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "cache-control": "max-age=3600" }, ...(isMap ? map(u) : search(u)) });
  });
  return seen;
}
