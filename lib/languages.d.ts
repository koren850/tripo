// Types for lib/languages.js.
export const LANG_RE: RegExp;
/** Whether it looks like a language code (not whether there is such a language). */
export function isLangCode(l: unknown): l is string;
/** A language's name in itself: "Slovenčina". The code when nobody knows it. */
export function ownName(code: string): string;
/** Languages written right to left (the app turns its layout around for them). */
export const RTL: Set<string>;
/** Whether a language is written right to left. */
export function isRtl(l: string): boolean;
/** The ready-made translation for a language, out of the codes there are; undefined when there is none. */
export function packFor(l: string, codes: string[]): string | undefined;
/** Text fields of a place (and the brief: text) that have translations in data.tr[<code>]. */
export const TR_FIELDS: readonly [
  "name",
  "about",
  "tips",
  "hours",
  "bookHow",
  "why",
  "whyFrom",
  "short",
  "notes",
  "note",
  "text",
  "vegDish",
  "crowdTimes",
];
/** The visitor's languages from an Accept-Language header, best first ("pt-BR,pt;q=0.9,en" → ["pt-BR", "pt", "en"]). */
export function acceptedLangs(header: string | null | undefined): string[];
/** Pick the best of `have` for the visitor: exact match first ("pt-BR"), then the base language ("pt"). */
export function bestLang(header: string | null | undefined, have: string[]): string;
