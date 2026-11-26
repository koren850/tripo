// GET /api/media → { media: { url: version } }: everything a phone keeps for offline use on this trip (the place photos
// and the map tiles of trip/config.offline). The app works this list out itself from its own copy of the trip; this
// endpoint is for scripts and tests. Tiles and photos never change under the same address, so the version is constant.
import { mediaUrls } from "../../lib/tiles.js";

export async function onRequestGet({ env }) {
  const [cfgRow, places] = await env.DB.batch([
    env.DB.prepare("SELECT data FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0"),
    env.DB.prepare("SELECT json_extract(data, '$.img') img, json_extract(data, '$.imgs') imgs FROM docs WHERE col = 'places' AND deleted = 0"),
  ]);
  let cfg = null;
  try { cfg = JSON.parse(cfgRow.results[0]?.data || "null"); } catch {}
  return Response.json({ media: mediaUrls(cfg?.offline, places.results.map((r) => r.img), places.results.map((r) => { try { return JSON.parse(r.imgs || "null"); } catch { return null; } }), cfg?.mapStyle) }, { headers: { "Cache-Control": "no-store" } });
}
