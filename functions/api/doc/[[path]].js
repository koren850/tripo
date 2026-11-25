// PUT = replace, PATCH = merge fields, DELETE = remove. Path: /api/doc/places/<id>, /api/doc/trip/brief or /api/doc/trip/config (owner).
import { writeDoc } from "../../../lib/store.js";
const ALLOWED = new Set(["places", "trip"]);
const ID = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;

function target(params) {
  const p = params.path || [];
  if (p.length !== 2 || !ALLOWED.has(p[0]) || !ID.test(p[1])) return null;
  if (p[0] === "trip" && !["brief", "config"].includes(p[1])) return null; // the trip's only docs
  return { col: p[0], id: p[1] };
}
async function handle(ctx, mode) {
  const { request, env, params, data } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  const t = target(params); if (!t) return Response.json({ error: "bad_path" }, { status: 400 });
  let body = null;
  if (data.role === "viewer") return Response.json({ error: "read_only" }, { status: 403 });
  // Trip settings change the map for everyone: only the owner (or Claude, through its own tools).
  if (t.col === "trip" && t.id === "config" && data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  // Deleting is the owner's (editors change and add; anything deleted can be brought back from the history).
  if (mode === "delete" && data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  if (mode !== "delete") {
    if (Number(request.headers.get("content-length") || 0) > 250_000) return Response.json({ error: "too_large" }, { status: 413 });
    body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return Response.json({ error: "invalid_argument" }, { status: 400 });
  }
  const r = await writeDoc(env, data.user, t.col, t.id, body, mode, {}, { defer: waitUntil });
  return Response.json(r, { status: r.status || 200 });
}
export const onRequestPut = (ctx) => handle(ctx, "set");
export const onRequestPatch = (ctx) => handle(ctx, "patch");
export const onRequestDelete = (ctx) => handle(ctx, "delete");
