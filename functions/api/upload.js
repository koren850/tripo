// POST /api/upload (multipart: "full" image ≤1600px, optional "small" ≤256px; both resized in the browser) → { id }.
// Stored in D1; served at /_blob/<id> and /_blob/<id>-s. Ids are random, so a new photo never reuses a cached URL.
import { logStmt } from "../../lib/store.js";
const TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX = 1_800_000, MAX_S = 200_000;

const MAX_BLOBS = 3000; // ~3000 uploads ≈ 1 GB: far inside the D1 free plan

export async function onRequestPost({ request, env, data }) {
  if (data.role === "viewer") return Response.json({ error: "read_only" }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > MAX + MAX_S + 10_000) return Response.json({ error: "too_large" }, { status: 413 });
  const n = await env.DB.prepare("SELECT COUNT(*) n FROM blobs").first();
  if (n.n >= MAX_BLOBS) return Response.json({ error: "quota" }, { status: 507 });
  const form = await request.formData().catch(() => null);
  const full = form?.get("full"), small = form?.get("small");
  if (!(full instanceof File) || !TYPES.has(full.type)) return Response.json({ error: "invalid_argument" }, { status: 400 });
  if (full.size > MAX || (small instanceof File && small.size > MAX_S)) return Response.json({ error: "too_large" }, { status: 413 });
  const id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const now = Date.now();
  const stmts = [env.DB.prepare("INSERT INTO blobs (id, type, data, created_at) VALUES (?1, ?2, ?3, ?4)").bind(id, full.type, await full.arrayBuffer(), now)];
  if (small instanceof File && TYPES.has(small.type))
    stmts.push(env.DB.prepare("INSERT INTO blobs (id, type, data, created_at) VALUES (?1, ?2, ?3, ?4)").bind(id + "-s", small.type, await small.arrayBuffer(), now));
  stmts.push(logStmt(env, now, data.user, "upload", "blobs", id, "Photo upload", { size: [null, full.size] }));
  await env.DB.batch(stmts);
  return Response.json({ id });
}
