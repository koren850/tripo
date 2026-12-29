// Translations. English text is the key: t("Want to go"). The code holds only English. Which other languages there are, and
// a dictionary for each (English → text), belongs to the trip and lives in its database (docs i18n/<code>: { name, strings }).
// A text that dictionary lacks comes from the app's ready-made one (packs.ts), and only then stays English.
// Placeholders: t("{n} min walk", { n: 5 }). Plurals: tn(n, "{n} device", "{n} devices"); a dictionary value for a
// plural key lists the language's forms separated by "|" in Intl.PluralRules order: zero|one|two|few|many|other (those it has).
// Place and brief text: Place.tr = { ru: { about: "…" }, … }; see field() below.
import { useApp } from "../data/store";
import { HERE, local } from "../data/here";
import { own } from "../lib/own";
import { hasPack, newPack, savedPack } from "./packs";
import { TR_FIELDS, isLangCode, isRtl, ownName } from "../../../lib/shared.ts";
export { ownName };

/** "en", a language this trip has, or one that comes with the app: two letters, some with a region ("pt-BR"). */
export type Lang = string;
/** name: the language in itself, "Português". */
export type LangInfo = { code: string; name: string };
/** Always there, and not a document of the trip. */
export const EN: LangInfo = { code: "en", name: "English" };
/** Whether it looks like a language code. */
export const isLang = (l: unknown): l is Lang => isLangCode(l);
// The text fields of a place (and the brief) that have translations.
export { TR_FIELDS };

/* ---------- the language now, and its texts ---------- */
let dictionary: Record<string, string> = {}; // the trip's own
let readyMade: Record<string, string> = {}; // the app's (packs.ts)
const text = (key: string) => own(dictionary, key) || own(readyMade, key);
let current: Lang = "en";
let plural = new Intl.PluralRules("en");
/** The page's language, direction (right to left for Hebrew, Arabic…) and script. Called again when the trip's
 *  languages arrive, because the script is read from the language's own name ("Русский" is not Latin). */
export function markPage() {
  const html = document.documentElement;
  html.lang = current;
  html.dir = isRtl(current) ? "rtl" : "ltr";
  // Headings use a Latin-only display font; other scripts get the body font (see styles/tokens.css).
  html.dataset.script =
    current !== "en" && /[^\u0000-\u024F\u1E00-\u1EFF\s\p{P}]/u.test(langName(current)) ? "other" : "latin";
}
/** The name the trip gives a language ("Русский"); the browser's until the trip's languages are known, or without a trip. */
const langName = (code: string) => useApp.getState().langs.find((x) => x.code === code)?.name || ownName(code);
let source: (lang: string) => Record<string, string> | null = () => null;
/** publish.ts tells us where the trip's dictionaries are (its local copy of the database). */
export const dictSource = (f: typeof source) => {
  source = f;
};

/** Puts the values in: "{n} km" with {n: 5} is "5 km". Hebrew writes a small word such as "in" onto the next one, with a
 *  hyphen (־) only before digits and other alphabets, so before a Hebrew value the template's hyphen goes. */
export const fill = (template: string, values?: Record<string, string | number>) =>
  values
    ? template.replace(/(־?)\{(\w+)\}/g, (all, hyphen, name) => {
        if (!(name in values)) return all;
        const value = String(values[name]);
        return (/^\u200f?[א-ת]/.test(value) ? "" : hyphen) + value;
      })
    : template;
/** Marks English text that is shown later through t() (in tables, maps, ternaries), so the build lists it for translation. */
export const tk = <S extends string>(en: S): S => en;
/** A text of the app in the person's language; the English when there is no translation. v: what stands for {name} in it. */
export function t(en: string, v?: Record<string, string | number>) {
  return fill(text(en) || en, v);
}
/** The order of the forms in a dictionary. */
const ORDER: Intl.LDMLPluralRule[] = ["zero", "one", "two", "few", "many", "other"];
/** The same for a text with a number: the English one and other, and the right form in each language. {n} is the number. */
export function tn(n: number, one: string, other: string, v?: Record<string, string | number>) {
  const key = `${one}|${other}`;
  const translated = text(key);
  const values = { n, ...v };
  if (!translated) return fill(n === 1 ? one : other, values);
  const forms = translated.split("|");
  // The language's own forms (Hebrew: one, two, other); a dictionary with another number of them was written for the common four.
  const its = ORDER.filter((form) => plural.resolvedOptions().pluralCategories.includes(form));
  const order = forms.length === its.length ? its : ["one", "few", "many", "other"];
  const last = forms.length - 1;
  const i = order.indexOf(plural.select(n));
  return fill(forms[i < 0 ? last : Math.min(i, last)], values);
}
/** The language now. In a component use useT or useLangKey as well, so that it is drawn again when it changes. */
export const lang = () => current;
/** The same, for dates, times and numbers (Intl). Always with the digits 0-9 and a clock of 24 hours: the texts, opening hours
 *  and typed numbers have those, and Bengali or Arabic would otherwise mix two kinds on one screen. */
export const locale = () => (current === "en" ? "en-GB" : `${current}-u-hc-h23-nu-latn`);

/* ---------- switching ---------- */
/** Goes up with each switch, so that an answer for an earlier one is left aside. */
let turns = 0;
/** The next dictTick: the texts are others now, so what shows them is drawn again. */
const nextTick = () => useApp.getState().dictTick + 1;
/** Switch language. The dictionary comes from the trip's data (or this phone's saved copy, for an instant start). byPerson:
 *  they chose it themselves, so this device keeps it: for the pages without a trip, and for the trips where they never chose
 *  one (followLang in data/language.ts). */
export async function setLang(chosen: Lang, byPerson = false) {
  let l = isLang(chosen) ? chosen : "en";
  const turn = ++turns;
  const kept = l === "en" ? null : await savedPack(l);
  if (turn !== turns) return; // another language was chosen meanwhile
  const saved = l === "en" ? null : source(l) || readCache(l);
  if (!saved && !hasPack(l) && !HERE.id) l = "en"; // a page without a trip, in a language there are no texts for
  readyMade = kept || {};
  current = l;
  plural = new Intl.PluralRules(l);
  dictionary = saved || {};
  markPage();
  if (byPerson)
    try {
      localStorage.setItem(CHOSEN, l);
    } catch {}
  useApp.setState({ lang: l, dictTick: nextTick() });
  if (l !== "en") getPack(l);
}
/** The ready-made texts this phone doesn't have yet. Nothing waits for them. Without a connection it is tried again with
 *  the next one; and while there are none at all every half minute, because a phone on a hotel's Wi-Fi says that it is online. */
async function getPack(l: Lang) {
  const turn = turns;
  const got = await newPack(l);
  if (turn !== turns) return;
  if (got) {
    readyMade = got;
    useApp.setState({ dictTick: nextTick() });
    return;
  }
  if (!hasPack(l)) return;
  const none = !Object.keys(readyMade).length;
  if (!none && navigator.onLine) return;
  const again = () => {
    clearTimeout(timer);
    removeEventListener("online", again);
    if (turn === turns) getPack(l);
  };
  const timer = none ? setTimeout(again, 30_000) : undefined;
  addEventListener("online", again);
}
/** The texts this trip had last time. The pages before a trip is open take those of any trip on this phone. */
const readCache = (l: string) => {
  const ofAnyTrip = () => {
    const key = Object.keys(localStorage).find((k) => k.startsWith("tm.") && k.endsWith(`.dict.${l}`));
    return localStorage.getItem(key || "");
  };
  try {
    const kept = HERE.id ? local.get(`dict.${l}`) : ofAnyTrip();
    return kept ? (JSON.parse(kept) as Record<string, string>) : null;
  } catch {
    return null;
  }
};
/** New or changed dictionary for the current language arrived: use it (and keep a copy for the next start). */
export function dictChanged(strings: Record<string, string> | null) {
  if (current === "en" || !strings) return;
  dictionary = strings;
  local.set(`dict.${current}`, JSON.stringify(strings));
  useApp.setState({ dictTick: nextTick() });
}
/** Where this phone keeps the language that the person chose on it. */
const CHOSEN = "pt.chosenLang";
/** Until December 2026 any language that a trip was shown in was kept, chosen or not: good for a start, but no wish of theirs. */
const LAST = "pt.lang";
/** The language that was chosen on this phone, in a trip or on the home page; null: none was. */
export const deviceLang = () => keptLang(CHOSEN);
function keptLang(key: string): Lang | null {
  try {
    const kept = localStorage.getItem(key);
    return isLang(kept) ? kept : null;
  } catch {
    return null;
  }
}
/** The language to start with, before the trip's data is read: the one chosen on this phone. When there is none, a
 *  trip starts in English (the person's language arrives with its data), and a page without a trip in the browser's. */
export function bootLang(): Lang {
  const chosen = deviceLang() ?? keptLang(LAST);
  if (chosen) return chosen;
  return HERE.id ? "en" : browserLang();
}
/** The language they would rather read: the one chosen on this phone, else the browser's. */
export const wishedLang = (): Lang => deviceLang() ?? browserLang();
/** The first of the browser's languages that the app has texts for; English is one of them. */
export function browserLang(): Lang {
  for (const wanted of navigator.languages || []) {
    const [code] = wanted.toLowerCase().split("-"); // "he-IL" → "he"
    if (code === "en" || hasPack(code)) return code;
  }
  return "en";
}

/* ---------- the texts of places ---------- */
/** The language that what is written now is saved in: the current one, if the trip has it. In one that only comes with the
 *  app nobody could see a translation, so it is the text itself that is changed. original: the language of that text. */
export const textLang = (original: Lang = "en"): Lang =>
  useApp.getState().langs.some((l) => l.code === current) ? current : original;
/** A place, or the brief. */
type WithTexts = Record<string, unknown> | null | undefined;
type TextField = (typeof TR_FIELDS)[number];
/** A place's (or the brief's) text in the current language, falling back to the original. */
export const field = (p: WithTexts, name: TextField) => fieldIn(p, name, current);
/** The same in a given language: a form keeps the one it was opened in. */
export function fieldIn(p: WithTexts, name: TextField, l: Lang): string {
  if (!p) return "";
  const tr = p.tr as Record<string, Record<string, unknown>> | undefined;
  const translated = tr && Object.hasOwn(tr, l) ? tr[l]?.[name] : undefined;
  if (typeof translated === "string" && translated) return translated;
  const original = p[name];
  if (typeof original === "string") return original;
  // Never written in the original language, as the app once saved it: the text there is, rather than none. (One that was
  // taken away is "", and stays away.)
  const written = Object.values(tr || {}).map((texts) => texts?.[name]);
  return written.find((text): text is string => typeof text === "string" && !!text) ?? "";
}

/** Whether a text, seen in a language that isn't the place's own, is itself the original: nobody has written it in another
 *  one. It is saved as the original and as the translation, so that everybody sees it, and the two being the same says
 *  what language it is in when it is changed later. */
export function isOriginalIn(p: WithTexts, name: TextField, l: Lang) {
  const original = p?.[name];
  return !original || (p?.tr as Record<string, Record<string, unknown>> | undefined)?.[l]?.[name] === original;
}

/* ---------- for components ---------- */

/** Re-render on language change. Use in components: const t = useT(); */
export function useT() {
  useApp((s) => s.lang);
  useApp((s) => s.dictTick);
  return t;
}
/** Changes whenever translated text may have changed (language switch, or its dictionary arrived): use it in memo deps. */
export const useLangKey = () => useApp((s) => `${s.lang}:${s.dictTick}`);

/** "Anna and Ben" / "Anna и Ben" … */
export const names = (list: string[]) => {
  try {
    return new Intl.ListFormat(locale(), { style: "long", type: "conjunction" }).format(list);
  } catch {
    return list.join(" & ");
  }
};

/** The direction of a field for free text: that of its text, whatever language the app is in. Empty it is the page's. */
export const textDir = (text: string) => (text ? "auto" : undefined);
