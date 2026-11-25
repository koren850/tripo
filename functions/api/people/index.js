// GET /api/people → owner: everyone with their signed-in devices; others: names and roles only.
// POST /api/people {name, role: "editor" | "viewer" (default: viewer), lang, max_devices (1–5, default 2)} (owner only) → { person, link }. The link is shown once; only its hash is stored.
import { listPeople, newToken, sha256, validName, forgetCache, MAX_DEVICES } from "../../../lib/people.js";
import { logStmt, broadcast } from "../../../lib/store.js";
import { tripLangs } from "../../../lib/langs.js";

export async function onRequestGet({ env, data }) {
  return Response.json(await listPeople(env, data.role === "owner"), { headers: { "Cache-Control": "no-store" } });
}

export async function onRequestPost(ctx) {
  const { request, env, data } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  if (data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  const b = await request.json().catch(() => null);
  const name = String(b?.name || "").trim(), role = b?.role === "editor" ? "editor" : "viewer",
    max = Number.isInteger(b?.max_devices) && b.max_devices >= MAX_DEVICES.min && b.max_devices <= MAX_DEVICES.max ? b.max_devices : MAX_DEVICES.default, lang = (await tripLangs(env)).includes(b?.lang) ? b.lang : "en";
  if (!validName(name) || /^(claude|import)$/i.test(name)) return Response.json({ error: "bad_name" }, { status: 400 });
  const taken = await env.DB.prepare("SELECT 1 FROM people WHERE lower(name) = lower(?1) AND revoked_at IS NULL").bind(name).first();
  if (taken) return Response.json({ error: "name_taken" }, { status: 409 });
  const token = newToken(), id = crypto.randomUUID(), now = Date.now();
  await env.DB.batch([
    env.DB.prepare("INSERT INTO people (id, name, role, token_hash, created_at, created_by, lang, max_devices) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)").bind(id, name, role, await sha256(token), now, data.user, lang, max),
    logStmt(env, now, data.user, "invite", "people", id, name, { role: [null, role], lang: [null, lang], max_devices: [null, max] }),
  ]);
  forgetCache();
  waitUntil(broadcast(env, { type: "people" }));
  return Response.json({ person: { id, name, role, lang, max_devices: max }, link: `${new URL(request.url).origin}/join/${token}` });
}
