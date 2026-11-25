// Types for lib/shared.js (used by the app).
export const LANG_RE: RegExp;
export function isLangCode(l: unknown): l is string;
export const RTL: Set<string>;
export function isRtl(l: string): boolean;
export const TR_FIELDS: readonly ["name", "about", "tips", "hours", "bookHow", "why", "whyFrom", "short", "notes", "note", "text", "vegDish", "crowdTimes"];
export function acceptedLangs(header: string | null | undefined): string[];
export function bestLang(header: string | null | undefined, have: string[]): string;
export function checkTripConfig(c: unknown): string | null;
export const CATEGORIES: Record<string, { name: string; about?: string; subs: [string, string][] }>;
export const FILTER_TAGS: string[];
