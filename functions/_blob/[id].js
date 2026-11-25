// /_blob/<id> and /_blob/<id>-s (small). Every photo lives in the trip's database (table blobs).
// Every id is unique and never reused, so responses are cached forever.
const IMMUTABLE = "private, max-age=31536000, immutable";
export async function onRequestGet({ request, env, params }) {
  const id = String(params.id || "");
  if (!/^[0-9a-f]{32}(-s)?$/.test(id)) return new Response("not found", { status: 404 });
  let row = await env.DB.prepare("SELECT type, data FROM blobs WHERE id=?1").bind(id).first();
  if (!row && id.endsWith("-s")) row = await env.DB.prepare("SELECT type, data FROM blobs WHERE id=?1").bind(id.slice(0, -2)).first();
  if (!row) return new Response("not found", { status: 404 });
  // D1 returns a BLOB column as an array of numbers: turn it back into bytes.
  return new Response(new Uint8Array(row.data), { headers: { "content-type": row.type, "Cache-Control": IMMUTABLE } });
}
