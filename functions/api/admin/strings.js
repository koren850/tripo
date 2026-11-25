// The owner's Languages screen.
// GET  /api/admin/strings?lang=<code> → { lang, name, strings, keys } (keys: every English interface text)
// POST /api/admin/strings {lang, name?, strings} → merged in (an empty translation removes it; a new code adds a language)
import { readDoc } from "../../../lib/store.js";
import { isLangCode } from "../../../lib/shared.js";
import { uiKeys, setUiStrings } from "../../../lib/strings.js";

export async function onRequestGet({ request, env, data }) {
  if (data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  const lang = new URL(request.url).searchParams.get("lang");
  if (!isLangCode(lang) || lang === "en") return Response.json({ error: "invalid_argument" }, { status: 400 });
  const d = (await readDoc(env, "i18n", lang))?.data || {};
  return Response.json({ lang, name: d.name || null, strings: d.strings || {}, keys: await uiKeys(env) }, { headers: { "Cache-Control": "no-store" } });
}
export async function onRequestPost(ctx) {
  const { request, env, data } = ctx;
  if (data.role !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 400_000) return Response.json({ error: "too_large" }, { status: 413 });
  const b = await request.json().catch(() => null);
  const r = await setUiStrings(env, data.user, b, { defer: (p) => ctx.waitUntil(p) });
  return Response.json(r, { status: r.status || 200 });
}
