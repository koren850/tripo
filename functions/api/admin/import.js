// POST /api/admin/import — owner only. Bring a trip's media into its database (used when setting up or moving a trip):
//   { kind: "blob", id: "<32 hex>[-s]", type: "image/jpeg", data: "<base64>" }   a photo (keeps its id)
//   { kind: "tile", z, x, y, data: "<base64>" }                                 a map tile
//   { kind: "have" }   → { blobs: [ids], tiles: ["z/x/y"] }: what is already there, so a re-run sends only what's missing
// Existing items are left as they are; a blob with replace: true takes the new bytes (scripts/optimize-media.mjs: the same
// picture, smaller. Phones that saved the old file keep it, which is fine: it shows the same).
const MAX = 1_900_000;
export async function onRequestPost({ request, env, data }) {
  if (data.role !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const b = await request.json().catch(() => null);
  if (b?.kind === "have") {
    const [blobs, tiles] = await env.DB.batch([env.DB.prepare("SELECT id FROM blobs"), env.DB.prepare("SELECT z, x, y FROM tiles")]);
    return Response.json({ blobs: blobs.results.map((r) => r.id), tiles: tiles.results.map((r) => `${r.z}/${r.x}/${r.y}`) });
  }
  if (!b || typeof b.data !== "string") return Response.json({ error: "invalid_argument" }, { status: 400 });
  let bytes;
  try { bytes = Uint8Array.from(atob(b.data), (c) => c.charCodeAt(0)); } catch { return Response.json({ error: "invalid_argument" }, { status: 400 }); }
  if (!bytes.length || bytes.length > MAX) return Response.json({ error: "too_large" }, { status: 413 });
  if (b.kind === "blob") {
    if (!/^[0-9a-f]{32}(-s)?$/.test(String(b.id)) || !/^image\/(jpeg|png|webp)$/.test(String(b.type))) return Response.json({ error: "invalid_argument" }, { status: 400 });
    const r = await env.DB.prepare(b.replace === true
      ? "INSERT INTO blobs (id, type, data, created_at) VALUES (?1, ?2, ?3, ?4) ON CONFLICT(id) DO UPDATE SET type = excluded.type, data = excluded.data"
      : "INSERT OR IGNORE INTO blobs (id, type, data, created_at) VALUES (?1, ?2, ?3, ?4)").bind(b.id, b.type, bytes, Date.now()).run();
    return Response.json({ ok: true, added: r.meta.changes });
  }
  if (b.kind === "tile") {
    const [z, x, y] = [b.z, b.x, b.y].map(Number);
    if (![z, x, y].every(Number.isInteger) || z < 1 || z > 16) return Response.json({ error: "invalid_argument" }, { status: 400 });
    const r = await env.DB.prepare("INSERT OR IGNORE INTO tiles (z, x, y, data, created_at) VALUES (?1, ?2, ?3, ?4, ?5)").bind(z, x, y, bytes, Date.now()).run();
    return Response.json({ ok: true, added: r.meta.changes });
  }
  return Response.json({ error: "invalid_argument" }, { status: 400 });
}
