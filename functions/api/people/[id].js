// POST /api/people/<id> {action, ...}  (owner only)
//   link {signout?} → a new personal link; the old one stops working (opening it says "expired, ask the owner").
//                     Signed-in devices stay signed in, unless signout: true (then they need the new link too).
//   signout         → sign out every device of this person (they need their link again).
//   signout-device  {device} → sign out one device.
//   revoke          → remove the person: link and every device stop working at once (history keeps their name).
//   role {role}     → editor / viewer.
//   lang {lang}     → their language (en, or one of the trip's languages).
//   devices {max}   → how many devices their link may be signed in on at once (1–5). Devices already signed in stay.
import { newToken, sha256, forgetCache, retireStmt, MAX_DEVICES } from "../../../lib/people.js";
import { tripLangs } from "../../../lib/langs.js";
import { logStmt, broadcast, kick } from "../../../lib/store.js";

export async function onRequestPost(ctx) {
  const { request, env, data, params } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  if (data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  const b = await request.json().catch(() => null);
  const p = await env.DB.prepare("SELECT id, name, role, revoked_at FROM people WHERE id = ?1").bind(String(params.id)).first();
  if (!p || p.revoked_at) return Response.json({ error: "not_found" }, { status: 404 });
  const now = Date.now(), self = p.id === data.personId;
  const res = {}, stmts = [];
  switch (b?.action) {
    case "link": {
      const token = newToken();
      stmts.push(retireStmt(env, p.id, now, "new-link"));
      stmts.push(env.DB.prepare("UPDATE people SET token_hash = ?1 WHERE id = ?2").bind(await sha256(token), p.id));
      if (b.signout === true) stmts.push(env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE person_id = ?2 AND revoked_at IS NULL AND id != ?3").bind(now, p.id, data.sessionId || ""));
      stmts.push(logStmt(env, now, data.user, "new-link", "people", p.id, p.name, b.signout === true ? { signout: [null, true] } : {}));
      res.link = `${new URL(request.url).origin}/${p.role === "claude" ? "mcp" : "join"}/${token}`;
      break;
    }
    case "signout":
      stmts.push(env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE person_id = ?2 AND revoked_at IS NULL AND id != ?3").bind(now, p.id, data.sessionId || ""));
      stmts.push(logStmt(env, now, data.user, "signout", "people", p.id, p.name, {}));
      break;
    case "signout-device": {
      const d = await env.DB.prepare("SELECT id, device FROM sessions WHERE id = ?1 AND person_id = ?2 AND revoked_at IS NULL").bind(String(b.device || ""), p.id).first();
      if (!d) return Response.json({ error: "not_found" }, { status: 404 });
      if (d.id === data.sessionId) return Response.json({ error: "cant_sign_out_this_device" }, { status: 400 });
      stmts.push(env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE id = ?2").bind(now, d.id));
      stmts.push(logStmt(env, now, data.user, "signout", "people", p.id, p.name, { device: [d.device, null] }));
      break;
    }
    case "revoke":
      if (self || p.role === "owner") return Response.json({ error: "cant_remove_owner" }, { status: 400 });
      stmts.push(retireStmt(env, p.id, now, "removed"));
      stmts.push(env.DB.prepare("UPDATE people SET revoked_at = ?1 WHERE id = ?2").bind(now, p.id));
      stmts.push(env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE person_id = ?2 AND revoked_at IS NULL").bind(now, p.id));
      stmts.push(logStmt(env, now, data.user, "revoke", "people", p.id, p.name, {}));
      break;
    case "lang":
      if (!(await tripLangs(env)).includes(b.lang)) return Response.json({ error: "invalid_argument" }, { status: 400 });
      stmts.push(env.DB.prepare("UPDATE people SET lang = ?1 WHERE id = ?2").bind(b.lang, p.id));
      break;
    case "devices": {
      const n = b.max;
      if (!Number.isInteger(n) || n < MAX_DEVICES.min || n > MAX_DEVICES.max || p.role === "claude") return Response.json({ error: "invalid_argument" }, { status: 400 });
      const cur = await env.DB.prepare("SELECT max_devices m FROM people WHERE id = ?1").bind(p.id).first();
      stmts.push(env.DB.prepare("UPDATE people SET max_devices = ?1 WHERE id = ?2").bind(n, p.id));
      stmts.push(logStmt(env, now, data.user, "update", "people", p.id, p.name, { max_devices: [cur?.m ?? MAX_DEVICES.default, n] }));
      break;
    }
    case "role":
      if (!["editor", "viewer"].includes(b.role) || !["editor", "viewer"].includes(p.role)) return Response.json({ error: "invalid_argument" }, { status: 400 });
      stmts.push(env.DB.prepare("UPDATE people SET role = ?1 WHERE id = ?2").bind(b.role, p.id));
      stmts.push(logStmt(env, now, data.user, "role", "people", p.id, p.name, { role: [p.role, b.role] }));
      break;
    default:
      return Response.json({ error: "invalid_argument" }, { status: 400 });
  }
  // Devices that lose access in this change (their live connections get closed right away).
  let gone = [];
  if (b.action === "signout" || b.action === "revoke" || (b.action === "link" && b.signout === true)) {
    const { results } = await env.DB.prepare("SELECT id FROM sessions WHERE person_id = ?1 AND revoked_at IS NULL AND id != ?2").bind(p.id, b.action === "revoke" ? "" : data.sessionId || "").all();
    gone = results.map((r) => r.id);
  } else if (b.action === "signout-device") gone = [String(b.device)];
  await env.DB.batch(stmts);
  forgetCache();
  if (gone.length) waitUntil(kick(env, gone));
  waitUntil(broadcast(env, { type: "people" }));
  return Response.json({ ok: true, ...res });
}
