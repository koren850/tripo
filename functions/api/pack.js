// POST /api/pack {urls: ["/_blob/<id>-s", "/tiles/14/8848/5552.jpg", …]} → many saved photos and map tiles in one
// response. Every request counts toward Cloudflare's free daily limit, so a new phone saves a whole trip for offline
// use in about a hundred requests instead of a couple of thousand.
// Answer: 4 bytes (big-endian length of the list), the list as JSON [{u, type, n}], then the files one after another
// (n bytes each). A file the trip doesn't have stored ({u, n: -1}, e.g. a tile never drawn yet) is fetched by its own
// address. Answers stop at about 1 MB, so a pack lost on bad mobile internet costs little; urls missing from the list
// are asked for again in the next pack.
import { HEX, fromHex } from "../../lib/bytes.js";
const MAX_URLS = 40, MAX_BYTES = 1_000_000;
const BLOB = /^\/_blob\/([0-9a-f]{32})(-s)?$/, TILE = /^\/tiles\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})t?\.jpg$/; // (t: topo style, lib/tiles.js)

/** The table row behind a url. A photo's small version falls back to the photo itself (as /_blob does). */
function row(u) {
  const b = BLOB.exec(u);
  if (b) return { type: "type", from: "FROM blobs WHERE id IN (?1, ?2) ORDER BY id = ?1 DESC LIMIT 1", args: [b[1] + (b[2] || ""), b[1]] };
  const [, z, x, y] = TILE.exec(u).map(Number);
  return { type: "'image/jpeg'", from: "FROM tiles WHERE z = ?1 AND x = ?2 AND y = ?3", args: [z, x, y] };
}

export async function onRequestPost({ request, env }) {
  if (Number(request.headers.get("content-length") || 0) > 8_000) return Response.json({ error: "too_large" }, { status: 413 });
  const { urls } = await request.json().catch(() => ({}));
  if (!Array.isArray(urls) || !urls.length || urls.length > MAX_URLS || !urls.every((u) => typeof u === "string" && (BLOB.test(u) || TILE.test(u))))
    return Response.json({ error: "bad_request" }, { status: 400 });
  const rows = urls.map(row);
  const select = (cols, list) => env.DB.batch(list.map((r) => env.DB.prepare(`SELECT ${cols(r)} ${r.from}`).bind(...r.args)));

  // First the sizes (cheap), then only the files that fit in this answer.
  const sizes = (await select(() => "length(data) n", rows)).map((r) => r.results[0]?.n ?? -1);
  /** @type {{ u: string, n: number, type?: string }[]} */
  const head = urls.flatMap((u, i) => (sizes[i] < 0 ? [{ u, n: -1 }] : []));
  const take = [];
  for (let i = 0, total = 0; i < urls.length; i++) {
    if (sizes[i] < 0) continue;
    if (take.length && total + sizes[i] > MAX_BYTES) break;
    take.push(i); total += sizes[i];
  }
  const files = take.length ? await select((r) => `${r.type} type, ${HEX} h`, take.map((i) => rows[i])) : [];
  const parts = [];
  take.forEach((i, k) => {
    const f = files[k].results[0];
    if (!f) { head.push({ u: urls[i], n: -1 }); return; } // deleted in the meantime
    const bytes = fromHex(f.h);
    head.push({ u: urls[i], type: f.type, n: bytes.byteLength });
    parts.push(bytes);
  });

  const json = new TextEncoder().encode(JSON.stringify(head));
  const out = new Uint8Array(4 + json.byteLength + parts.reduce((s, p) => s + p.byteLength, 0));
  new DataView(out.buffer).setUint32(0, json.byteLength);
  out.set(json, 4);
  let o = 4 + json.byteLength;
  for (const p of parts) { out.set(p, o); o += p.byteLength; }
  return new Response(out, { headers: { "content-type": "application/octet-stream", "Cache-Control": "no-store" } });
}
