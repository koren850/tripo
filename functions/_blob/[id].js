// /_blob/<id> and /_blob/<id>-s (small). Every photo lives in the trip's database (table blobs).
// Every id is unique and never reused, so responses are cached forever.
const IMMUTABLE = "private, max-age=31536000, immutable";
import { HEX, fromHex } from "../../lib/bytes.js";
export async function onRequestGet({ request, env, params }) {
  const id = String(params.id || "");
  if (!/^[0-9a-f]{32}(-s)?$/.test(id)) return new Response("not found", { status: 404 });
  const q = `SELECT type, ${HEX} h FROM blobs WHERE id = ?1`;
  let row = await env.DB.prepare(q).bind(id).first();
  if (!row && id.endsWith("-s")) row = await env.DB.prepare(q).bind(id.slice(0, -2)).first();
  if (!row) return new Response("not found", { status: 404 });
  return new Response(fromHex(row.h), { headers: { "content-type": row.type, "Cache-Control": IMMUTABLE } });
}
