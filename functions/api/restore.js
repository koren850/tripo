// POST /api/restore {entry} → put a doc back to the version saved in activity row `entry`.
import { restore } from "../../lib/store.js";
export async function onRequestPost(ctx) {
  const { request, env, data } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  if (data.role === "viewer") return Response.json({ error: "read_only" }, { status: 403 });
  const b = await request.json().catch(() => null);
  if (!b || !Number.isInteger(b.entry)) return Response.json({ error: "invalid_argument" }, { status: 400 });
  const r = await restore(env, data.user, b.entry, { defer: waitUntil, role: data.role });
  return Response.json(r, { status: r.status || 200 });
}
