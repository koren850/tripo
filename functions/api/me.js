// POST /api/me {lang} → change your own language (any signed-in person). Applies to all your devices.
// DELETE /api/me     → sign out this device (scripts and tests use it, so they leave no device behind).
import { forgetCache } from "../../lib/people.js";
import { kick } from "../../lib/store.js";
import { tripLangs } from "../../lib/langs.js";

export async function onRequestPost({ request, env, data }) {
  const b = await request.json().catch(() => null);
  if (!(await tripLangs(env)).includes(b?.lang)) return Response.json({ error: "invalid_argument" }, { status: 400 });
  await env.DB.prepare("UPDATE people SET lang = ?1 WHERE id = ?2").bind(b.lang, data.personId).run();
  forgetCache();
  return Response.json({ ok: true });
}

export async function onRequestDelete(ctx) {
  const { env, data } = ctx;
  if (data.sessionId) {
    await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE id = ?2 AND revoked_at IS NULL").bind(Date.now(), data.sessionId).run();
    ctx.waitUntil(kick(env, [data.sessionId]).catch(() => {})); // its open live connection too
  }
  forgetCache();
  return Response.json({ ok: true });
}
