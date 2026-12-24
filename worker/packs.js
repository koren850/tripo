// The app's ready-made translations, read from the site's own files (see web/src/i18n/packs.ts, which does it for the app).
import { packFor } from "../lib/shared.js";

/** A file of the build, as JSON. null: it isn't there (then the app page answers), or can't be read now. */
export async function assetJson(env, path) {
  const res = await env?.ASSETS?.fetch(new Request(`https://assets${path}`)).catch(() => null);
  const isJson = res?.ok && (res.headers.get("content-type") || "").includes("json");
  return isJson ? res.json().catch(() => null) : null;
}
/** The ready-made texts of a language: English → text, {} when there are none. */
export async function packOf(env, lang) {
  if (lang === "en") return {};
  const codes = await assetJson(env, "/assets/langs.json");
  const code = Array.isArray(codes) && packFor(lang, codes);
  return (code && (await assetJson(env, `/assets/lang-${code}.json`))) || {};
}
