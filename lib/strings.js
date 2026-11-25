// Interface translations (docs i18n/<code> = { name, strings: { "<English text>": "<translation>" } }), shared by the
// Claude connector (get_ui_strings / set_ui_strings) and the owner's Languages screen (/api/admin/strings).
import { readDoc, writeDoc } from "./store.js";
import { isLangCode } from "./shared.js";

/** Every English interface text (built from the code: dist/i18n-keys.json). */
let keysCache = null;
export async function uiKeys(env) {
  if (!keysCache) {
    const r = await env.ASSETS.fetch(new Request("https://assets/i18n-keys.json")).catch(() => null);
    const list = r && r.ok && (r.headers.get("content-type") || "").includes("json") ? await r.json().catch(() => null) : null;
    if (!Array.isArray(list)) return []; // try again next time
    keysCache = list;
  }
  return keysCache;
}

/** Merge translations into a language (an empty string removes one). A new language needs its name. Returns
 *  { ok, translated } or { error, message, status }. */
export async function setUiStrings(env, who, a, opts = {}) {
  if (!isLangCode(a?.lang) || a.lang === "en") return { error: "invalid_argument", message: "lang must be a language code other than en, e.g. de or pt-BR", status: 400 };
  const cur = (await readDoc(env, "i18n", a.lang))?.data;
  const name = typeof a.name === "string" ? a.name.trim().slice(0, 40) : "";
  if (!cur && !name) return { error: "invalid_argument", message: "a new language needs its name (in that language)", status: 400 };
  if (a.strings !== undefined && (typeof a.strings !== "object" || a.strings === null || Array.isArray(a.strings))) return { error: "invalid_argument", message: "strings: an object {English text: translation}", status: 400 };
  const strings = { ...(cur?.strings || {}) };
  for (const [k, v] of Object.entries(a.strings || {})) {
    if (typeof k !== "string" || k.length > 400 || typeof v !== "string" || v.length > 600) continue;
    if (v === "") delete strings[k]; else strings[k] = v;
  }
  const r = await writeDoc(env, who, "i18n", a.lang, { name: name || cur.name, strings }, "set", {}, opts);
  return r.error ? r : { ok: true, lang: a.lang, translated: Object.keys(strings).length };
}
