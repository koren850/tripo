// GET /api/media → { media: { url: version } }: everything a phone should keep for offline use on this trip:
// the map tiles of the trip's offline area (trip/config.offline) and every place photo. The service worker downloads
// what it doesn't have yet. Tiles and uploaded photos never change under the same address, so the version is constant.
import { offlineTiles } from "../../lib/tiles.js";

export async function onRequestGet({ env }) {
  const [cfgRow, places] = await env.DB.batch([
    env.DB.prepare("SELECT data FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0"),
    env.DB.prepare("SELECT json_extract(data, '$.img') img FROM docs WHERE col = 'places' AND deleted = 0"),
  ]);
  const media = {};
  // photos first (small versions, then full), then tiles from far out to close in
  const imgs = places.results.map((r) => r.img).filter((i) => typeof i === "string" && /^asset:[0-9a-f]{32}$/.test(i)).map((i) => i.slice(6));
  for (const id of imgs) media[`/_blob/${id}-s`] = "1";
  for (const id of imgs) media[`/_blob/${id}`] = "1";
  let cfg = null;
  try { cfg = JSON.parse(cfgRow.results[0]?.data || "null"); } catch {}
  for (const [z, x, y] of offlineTiles(cfg?.offline)) media[`/tiles/${z}/${x}/${y}.jpg`] = "1";
  return Response.json({ media }, { headers: { "Cache-Control": "no-store" } });
}
