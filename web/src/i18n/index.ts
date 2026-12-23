// Translations. English text is the key: t("Mark done"). The code holds only English: every other language, and its
// dictionary (English → text), belongs to the trip and lives in its database (docs i18n/<code>: { name, strings }).
// Placeholders: t("{n} min walk", { n: 5 }). Plurals: tn(n, "{n} device", "{n} devices"); a dictionary value for a
// plural key lists the language's forms separated by "|" in Intl.PluralRules order: one|few|many|other.
// Place and brief text: Place.tr = { ru: { about: "…" }, … }; see field() below.
import { useApp } from "../data/store";
import { HERE, local } from "../data/here";
import { own } from "../lib/own";
import { TR_FIELDS, isLangCode, isRtl } from "../../../lib/shared.js";

export type Lang = string; // "en", or a language this trip has (two letters)
/** name: the language in itself, "Português". */
export type LangInfo = { code: string; name: string };
/** Always there, and not a document of the trip. */
export const EN: LangInfo = { code: "en", name: "English" };
/** Whether it looks like a language code. */
export const isLang = (l: unknown): l is Lang => isLangCode(l);
// The text fields of a place (and the brief) that have translations.
export { TR_FIELDS };

let dict: Record<string, string> = {};
let cur: Lang = "en";
let plural = new Intl.PluralRules("en");
/** The page's language, direction (right to left for Hebrew, Arabic…) and script. Called again when the trip's
 *  languages arrive, because the script is read from the language's own name ("Русский" is not Latin). */
export function markPage() {
  const html = document.documentElement;
  html.lang = cur;
  html.dir = isRtl(cur) ? "rtl" : "ltr";
  // Headings use a Latin-only display font; other scripts get the body font (see styles.css).
  html.dataset.script = cur !== "en" && /[^\u0000-\u024F\u1E00-\u1EFF\s\p{P}]/u.test(langName(cur)) ? "other" : "latin";
}
/** A language's name in itself ("Русский"), from the trip's languages; the code until they are known. */
const langName = (l: string) => useApp.getState().langs.find((x) => x.code === l)?.name || l;
let source: (l: string) => Record<string, string> | null = () => null;
/** sync.ts tells us where the trip's dictionaries are (its local copy of the database). */
export const dictSource = (f: typeof source) => { source = f; };

const fill = (s: string, v?: Record<string, string | number>) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m)) : s);
/** Marks English text that is shown later through t() (in tables, maps, ternaries), so the build lists it for translation. */
export const tk = <S extends string>(en: S): S => en;
/** A text of the app in the person's language; the English when there is no translation. v: what stands for {name} in it. */
export function t(en: string, v?: Record<string, string | number>) { return fill(own(dict, en) || en, v); }
/** The same for a text with a number: the English one and other, and the right form in each language. {n} is the number. */
export function tn(n: number, one: string, other: string, v?: Record<string, string | number>) {
  const key = `${one}|${other}`, val = own(dict, key);
  const vars = { n, ...v };
  if (!val) return fill(n === 1 ? one : other, vars);
  const forms = val.split("|"), cat = plural.select(n);
  const order = ["one", "few", "many", "other"], i = order.indexOf(cat);
  return fill(forms[Math.min(i < 0 ? forms.length - 1 : i, forms.length - 1)], vars);
}
/** The language now. In a component use useT or useLangKey as well, so that it is drawn again when it changes. */
export const lang = () => cur;
/** The same, for dates and numbers (Intl). */
export const locale = () => (cur === "en" ? "en-GB" : cur);

/** Switch language. The dictionary comes from the trip's data (or this phone's saved copy, for an instant start). */
export async function setLang(l: Lang) {
  if (!isLang(l)) l = "en";
  const saved = l === "en" ? null : source(l) || readCache(l);
  if (!saved && !HERE.id) l = "en"; // a page without a trip, in a language no trip here has brought texts for
  cur = l; plural = new Intl.PluralRules(l);
  dict = saved || {};
  markPage();
  if (HERE.id) try { localStorage.setItem("pt.lang", l); } catch {} // for the next trip, and the pages without one
  useApp.setState({ lang: l, dictTick: useApp.getState().dictTick + 1 });
}
/** The texts this trip had last time. The pages before a trip is open take those of any trip on this phone. */
const readCache = (l: string) => { try { const s = HERE.id ? local.get(`dict.${l}`) : localStorage.getItem(Object.keys(localStorage).find((k) => k.startsWith("tm.") && k.endsWith(`.dict.${l}`)) || ""); return s ? JSON.parse(s) as Record<string, string> : null; } catch { return null; } };
/** New or changed dictionary for the current language arrived: use it (and keep a copy for the next start). */
export function dictChanged(strings: Record<string, string> | null) {
  if (cur === "en" || !strings) return;
  dict = strings;
  local.set(`dict.${cur}`, JSON.stringify(strings));
  useApp.setState({ dictTick: useApp.getState().dictTick + 1 });
}
/** The language to start with, before the trip's data is read. */
export function bootLang(): Lang {
  let l: string | null = null;
  try { l = localStorage.getItem("pt.lang"); } catch {}
  return isLang(l) ? l : "en"; // the person's saved language arrives with the data
}

/** A place's (or the brief's) text in the current language, falling back to the original. */
export function field(p: Record<string, unknown> | null | undefined, f: (typeof TR_FIELDS)[number]): string {
  if (!p) return "";
  const tr = p.tr as Record<string, Record<string, unknown>> | undefined;
  const v = tr && Object.hasOwn(tr, cur) ? tr[cur]?.[f] : undefined;
  return typeof v === "string" && v ? v : typeof p[f] === "string" ? (p[f] as string) : "";
}

/** Re-render on language change. Use in components: const t = useT(); */
export function useT() { useApp((s) => s.lang); useApp((s) => s.dictTick); return t; }
/** Changes whenever translated text may have changed (language switch, or its dictionary arrived): use it in memo deps. */
export const useLangKey = () => useApp((s) => `${s.lang}:${s.dictTick}`);

/** "Anna and Ben" / "Anna и Ben" … */
export const names = (list: string[]) => {
  try { return new Intl.ListFormat(locale(), { style: "long", type: "conjunction" }).format(list); } catch { return list.join(" & "); }
};
