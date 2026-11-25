// POST /api/admin/lockdown {mine?, claude?}  (owner only) — "lock everything", for a link that may have leaked:
// every device is signed out (except the one doing this), and everyone gets a new link (old ones say "expired").
// mine: also a new link for yourself; claude: also a new Claude connector address (then update it in claude.ai).
// The trip's first owner keeps their link and devices when another admin does this. Returns the new links.
import { newToken, sha256, forgetCache, retireStmt, firstOwnerId } from "../../../lib/people.js";
import { logStmt, broadcast, kick } from "../../../lib/store.js";

export async function onRequestPost(ctx) {
  const { request, env, data } = ctx;
  if (data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  const b = (await request.json().catch(() => null)) || {};
  const now = Date.now(), origin = new URL(request.url).origin, first = await firstOwnerId(env);
  const keep = (p) => (p.id === data.personId ? b.mine !== true : p.role === "claude" ? b.claude !== true : p.id === first);
  const { results: people } = await env.DB.prepare("SELECT id, name, role FROM people WHERE revoked_at IS NULL ORDER BY created_at").all();
  const stmts = [], links = [];
  for (const p of people) {
    if (keep(p)) continue;
    const token = newToken();
    stmts.push(retireStmt(env, p.id, now, "new-link"));
    stmts.push(env.DB.prepare("UPDATE people SET token_hash = ?1 WHERE id = ?2").bind(await sha256(token), p.id));
    links.push({ id: p.id, name: p.name, role: p.role, link: `${origin}/${p.role === "claude" ? "mcp" : "join"}/${token}` });
  }
  // Sign out every device but this one (and the first owner's, when someone else locks).
  const { results: gone } = await env.DB.prepare(
    "SELECT id FROM sessions WHERE revoked_at IS NULL AND id != ?1 AND person_id != ?2").bind(data.sessionId || "", data.personId === first ? "" : first || "").all();
  stmts.push(env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE revoked_at IS NULL AND id != ?2 AND person_id != ?3").bind(now, data.sessionId || "", data.personId === first ? "" : first || ""));
  stmts.push(logStmt(env, now, data.user, "lockdown", "people", "all", "everyone", { links: [null, links.length], devices: [null, gone.length] }));
  await env.DB.batch(stmts);
  forgetCache();
  if (gone.length) ctx.waitUntil(kick(env, gone.map((r) => r.id)));
  ctx.waitUntil(broadcast(env, { type: "people" }));
  return Response.json({ ok: true, links, signedOut: gone.length });
}
