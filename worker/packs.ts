// The app's ready-made translations, read from the site's own files (see web/src/i18n/packs.ts, which does it for the app).
import type { Ctx } from "../lib/schema.ts";
import { packFor } from "../lib/shared.ts";

/** What holds the files of the build: the Worker's env. Without it (a test) there are none. */
type Files = Partial<Pick<Ctx["env"], "ASSETS">> | undefined;

/** A file of the build, as JSON. null: it isn't there (then the app page answers), or can't be read now. */
export async function assetJson(env: Files, path: string): Promise<any> {
  const res = await env?.ASSETS?.fetch(new Request(`https://assets${path}`)).catch(() => null);
  const isJson = res?.ok && (res.headers.get("content-type") || "").includes("json");
  return isJson ? res.json().catch(() => null) : null;
}
/** The codes of the languages there are ready-made texts for. */
export async function packCodes(env: Files): Promise<string[]> {
  const codes = await assetJson(env, "/assets/langs.json");
  return Array.isArray(codes) ? codes : [];
}
/** The ready-made texts of a language: English → text, {} when there are none. */
export async function packOf(env: Files, lang: string): Promise<Record<string, string>> {
  if (lang === "en") return {};
  const code = packFor(lang, await packCodes(env));
  return (code && (await assetJson(env, `/assets/lang-${code}.json`))) || {};
}
