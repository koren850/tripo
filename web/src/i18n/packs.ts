// The app's ready-made translations (translations/<code>.json, served as /assets/lang-<code>.json) fill what a trip's own
// dictionary lacks. A phone fetches only the one of its person's language, once per change of that file, and keeps it, so
// it also works offline. Which there are, and their versions, is written in by the build (scripts/build/translations.ts).
import { own } from "../lib/own";
import { packFor } from "../../../lib/shared.js";

type Strings = Record<string, string>;
declare const __PACKS__: Record<string, string>;
/** The languages there are, and the version of each. (Not there in the unit tests.) */
const PACKS = typeof __PACKS__ === "undefined" ? {} : __PACKS__;
/** The codes of those languages. */
export const READY_MADE = Object.keys(PACKS);
const CACHE = "tm-lang";
const file = (code: string) => `/assets/lang-${code}.json`;
const urlOf = (code: string) => `${file(code)}?v=${own(PACKS, code)}`;
/** The file for a language: its own, or that of a near one. */
const codeOf = (lang: string) => packFor(lang, Object.keys(PACKS));
/** Whether there are ready-made texts for a language. */
export const hasPack = (lang: string) => !!codeOf(lang);

/** What this phone keeps for a language, also from before the app's last update: better than English. */
export async function savedPack(lang: string): Promise<Strings | null> {
  const code = codeOf(lang);
  if (!code) return null;
  try {
    const cache = await caches.open(CACHE);
    const kept = (await cache.match(urlOf(code))) || (await cache.match(file(code), { ignoreSearch: true }));
    return (await kept?.json()) ?? null;
  } catch {
    return null;
  }
}
/** This version of a language's texts, fetched and kept when the phone doesn't have it. null: it has, or can't get it now. */
export async function newPack(lang: string): Promise<Strings | null> {
  const code = codeOf(lang);
  if (!code) return null;
  const url = urlOf(code);
  const cache = await caches.open(CACHE).catch(() => null);
  try {
    if (await cache?.match(url)) return null;
    const res = await fetch(url);
    // (A file that isn't there is answered with the app page.)
    if (!res.ok || !(res.headers.get("content-type") || "").includes("json")) return null;
    const strings = (await res.clone().json()) as Strings;
    // The older ones go once the new one is stored: a full phone keeps what it has.
    await cache
      ?.put(url, res)
      .then(async () => {
        for (const kept of await cache.keys(file(code), { ignoreSearch: true }))
          if (!kept.url.endsWith(url)) await cache.delete(kept);
      })
      .catch(() => {});
    return strings;
  } catch {
    return null;
  }
}
/** The ready-made texts of a language for the screen where the owner translates: {} when there are none. */
export const packTexts = async (lang: string) => (await newPack(lang)) || (await savedPack(lang)) || {};
