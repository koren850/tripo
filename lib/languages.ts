// Languages: their codes, which way they are written, which one a visitor gets, and which texts have translations.

/** A language code: "en", "pt", or with a region, "pt-BR". */
export const LANG_RE: RegExp = /^[a-z]{2,3}(-[A-Z]{2})?$/;
/** Whether it looks like a language code (not whether there is such a language). */
export const isLangCode = (l: unknown): l is string => typeof l === "string" && LANG_RE.test(l);

/** A language's name in itself: "Slovenčina". The code when nobody knows it. */
export function ownName(code: string): string {
  try {
    const name = new Intl.DisplayNames([code], { type: "language" }).of(code) || code;
    return name[0].toLocaleUpperCase(code) + name.slice(1);
  } catch {
    return code;
  }
}

/** Languages written right to left (the app turns its layout around for them). */
export const RTL: Set<string> = new Set(["ar", "he", "fa", "ur", "yi"]);
/** Whether a language is written right to left. */
export const isRtl = (l: string): boolean => RTL.has(String(l).split("-")[0]);
/** Which of the ready-made translations (their codes) serves a language: its own, or that of the language without
 *  its region. */
export const packFor = (l: string, codes: string[]): string | undefined =>
  [l, String(l).split("-")[0]].find((c) => codes.includes(c));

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
] = [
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
export function acceptedLangs(header: string | null | undefined): string[] {
  return String(header || "")
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { tag: tag.trim(), q: q === undefined ? 1 : Number(q) || 0 };
    })
    .filter((x) => x.tag && x.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((x) =>
      x.tag
        .replace(/^([a-z]+)-([a-z]+)$/i, (m, a, b) => `${a.toLowerCase()}-${b.toUpperCase()}`)
        .replace(/^[A-Z]+$/, (m) => m.toLowerCase()),
    );
}

/** Pick the best of `have` for the visitor: exact match first ("pt-BR"), then the base language ("pt"). */
export function bestLang(header: string | null | undefined, have: string[]): string {
  for (const tag of acceptedLangs(header)) {
    if (have.includes(tag)) return tag;
    const base = tag.split("-")[0];
    if (have.includes(base)) return base;
  }
  return "en";
}
