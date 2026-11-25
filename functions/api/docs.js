// GET /api/docs?since=<seq> → docs changed after that sequence number (everything when 0), including deletions.
// &lang=<code> → translations (data.tr) are trimmed to that language, and of the app dictionaries (i18n/<code>) only that
// one comes whole (the others as just their name), so a phone only downloads its own language.
// Both reads run in one batch (one consistent snapshot), so the returned seq never runs ahead of the docs returned.
import { isLangCode } from "../../lib/shared.js";
import { tripLangs } from "../../lib/langs.js";
export async function onRequestGet({ request, env, data }) {
  const q = new URL(request.url).searchParams;
  const since = Math.max(0, Number(q.get("since")) || 0), lang = q.get("lang");
  const trim = (d) => {
    if (!d || !d.tr || !isLangCode(lang)) return d;
    const { tr, ...rest } = d;
    return tr[lang] ? { ...rest, tr: { [lang]: tr[lang] } } : rest;
  };
  const [rows, head, me, owner] = await env.DB.batch([
    env.DB.prepare("SELECT col, id, data, version, seq, deleted FROM docs WHERE seq > ?1 ORDER BY seq").bind(since),
    env.DB.prepare("SELECT COALESCE(MAX(id), 0) s FROM activity"),
    // read fresh (the login cache may be up to 10 s old right after a language change)
    env.DB.prepare("SELECT lang FROM people WHERE id = ?1").bind(data.personId || ""),
    env.DB.prepare("SELECT name FROM people WHERE role = 'owner' AND revoked_at IS NULL ORDER BY created_at LIMIT 1"),
  ]);
  const langs = await tripLangs(env);
  const saved = me.results[0]?.lang || data.lang || "en";
  const own = langs.includes(saved) ? saved : "en"; // a language the trip no longer has → English // the person's saved language: its dictionary comes whole too, so a
  // phone that switches to it (first start, or a change made on another device) has the texts before it switches
  const docs = rows.results.map((r) => ({ col: r.col, id: r.id, version: r.version, seq: r.seq, deleted: !!r.deleted, data: r.deleted ? null : r.col === "i18n" && r.id !== lang && r.id !== own ? { name: JSON.parse(r.data).name } : trim(JSON.parse(r.data)) }));
  return Response.json({ seq: Math.max(since, head.results[0].s), me: data.user, role: data.role, owner: owner.results[0]?.name || null, lang: own, device: data.sessionId || null, docs }, { headers: { "Cache-Control": "no-store" } });
}
