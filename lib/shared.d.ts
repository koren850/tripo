// Types for lib/shared.js (used by the app).
export const LANG_RE: RegExp;
export function isLangCode(l: unknown): l is string;
export const RTL: Set<string>;
export function isRtl(l: string): boolean;
export const TR_FIELDS: readonly ["name", "about", "tips", "hours", "bookHow", "why", "whyFrom", "short", "notes", "note", "text", "vegDish", "crowdTimes"];
export function acceptedLangs(header: string | null | undefined): string[];
export function bestLang(header: string | null | undefined, have: string[]): string;
export function checkTripConfig(c: unknown): string | null;
export type Sub = [string, string] | [string, string, "in" | "out"];
export const CATEGORIES: Record<string, { name: string; about?: string; indoor: boolean; subs: Sub[] }>;
export const ICON_NAMES: string[];
export const STAY_TYPES: string[];
export const FILTER_TAGS: string[];
export type TripCategory = { name: string; about?: string; icon: string; color?: string; indoor: boolean; subs: Sub[]; tr?: Record<string, { name?: string; subs?: Record<string, string> }> };
export function tripCategories(cfg: unknown): Record<string, TripCategory>;
export function tripFilters(cfg: unknown): { key: string; emoji: string; label: string; tags?: string[]; subs?: string[]; tr?: Record<string, string> }[];
export function tripTags(cfg: unknown): string[];
