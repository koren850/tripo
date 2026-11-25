// Languages belong to the trip: English (the code's language) plus every dictionary in the trip's database
// (docs i18n/<code> = { name: "Русский", strings: { "<English text>": "<translation>" } }).
import { isLangCode } from "./shared.js";
/** English texts the server itself shows (the build adds them to the list of texts to translate). */
export const SERVER_KEYS = ["This map is private", "Open the personal link you were sent to sign in.", "This link has expired",
  "Ask {owner} for a new link.", "You’re signed out on this device", "Open your personal link again. If it no longer works, ask {owner} for a new one.",
  "This link is already in use on its devices", "For safety, each link works on a limited number of devices. Ask {owner} to sign out an old device or allow one more."];

// Kept for a minute per server instance: the private page and language checks would otherwise read them on every request.
const memo = new Map(); // key → { v, exp }
async function cached(key, fn) {
  const hit = memo.get(key);
  if (hit && hit.exp > Date.now()) return hit.v;
  const v = await fn();
  memo.set(key, { v, exp: Date.now() + 60_000 });
  return v;
}

/** "en" plus the codes of the trip's dictionaries. fresh: read now (for decisions); otherwise up to a minute old
 *  (only the private page, which unknown visitors can load often). */
export function tripLangs(env, { fresh = true } = {}) {
  const read = async () => {
    const { results } = await env.DB.prepare("SELECT id FROM docs WHERE col = 'i18n' AND deleted = 0").all();
    return ["en", ...results.map((r) => r.id).filter((id) => isLangCode(id) && id !== "en")];
  };
  return fresh ? read() : cached("langs", read);
}
/** Some English strings in this language (for server-made pages), or the English itself. */
export async function serverStrings(env, lang, keys) {
  if (!isLangCode(lang) || lang === "en") return keys;
  const s = await cached(`strings:${lang}:${keys.join("|")}`, async () => {
    const row = await env.DB.prepare("SELECT json_extract(data, '$.strings') s FROM docs WHERE col = 'i18n' AND id = ?1 AND deleted = 0").bind(lang).first().catch(() => null);
    try { return JSON.parse(row?.s || "{}"); } catch { return {}; }
  });
  return keys.map((k) => (typeof s[k] === "string" && s[k]) || k);
}
