// Places: their shape, categories (names shared with the server in lib/shared.js, icons here), the quick filters, stays
// (each person's home and distances from it), photo addresses and map links.
export type Place = {
  name: string; cat: string; address?: string; lat?: number | null; lng?: number | null;
  about?: string; tips?: string; hours?: string; notes?: string; note?: string; status?: string;
  confidence?: string; sources?: { title?: string; url?: string }[];
  book?: boolean; bookPri?: number; bookHow?: string; bookUrl?: string; booked?: boolean;
  by?: string; why?: string; whyFrom?: string; must?: boolean; done?: boolean; fav?: boolean;
  reels?: string[]; img?: string; gmaps?: string; verified?: string; order?: number;
  tags?: string[]; short?: string; updatedAt?: number; updatedBy?: string;
  guests?: string[]; stayType?: string;
  sub?: string;            // sub-category key (SUBS[cat])
  for?: string[];          // who it suits best (names as in the app)
  veg?: "great" | "ok" | "limited" | "no"; vegDish?: string; // how good it is for vegetarians
  rating?: number | null; ratingCount?: number | null; ratingSrc?: string | null; // public stars out of 5
  crowd?: "quiet" | "moderate" | "busy" | "packed"; crowdTimes?: string;        // how busy on our dates, and when
  tr?: Record<string, Record<string, string>>; srcLang?: string;
  [k: string]: unknown;
};

import { t, tk, names } from "../i18n";
import { TRIP } from "./trip";
import { CATEGORIES } from "../../../lib/shared.js";

/* ---------- stays: where each person sleeps (cat "stay"; "trip" is the old name) ---------- */
export const isStay = (p?: Place | null) => !!p && (p.cat === "stay" || p.cat === "trip");
export const STAY_TYPES = ["airbnb", "apartment", "hotel", "house"] as const;
const stayKind = (p: Place) => {
  const k = p.stayType || "";
  return k === "airbnb" ? "Airbnb" : k === "hotel" ? t("hotel") : k === "house" ? t("house") : k === "apartment" ? t("apartment") : t("stay");
};
/** The stay of a person: the one listing them as a guest; otherwise the first stay (by order). */
export function homeOf(places: Map<string, Place>, me: string | null): string | null {
  let first: [string, number] | null = null;
  for (const [id, p] of places) {
    if (!isStay(p)) continue;
    if (me && Array.isArray(p.guests) && p.guests.includes(me)) return id;
    const o = p.order ?? 1e9;
    if (!first || o < first[1]) first = [id, o];
  }
  return first ? first[0] : null;
}
/** "Our Airbnb" for the people staying there, "Anna and Ben’s Airbnb" for everyone else. */
export function stayLabel(p: Place, me: string | null): string {
  const g = Array.isArray(p.guests) ? p.guests.filter((x) => typeof x === "string") : [];
  const kind = stayKind(p);
  if (!g.length) return p.name;
  if (me && g.includes(me)) return g.length > 1 ? t("Our {kind}", { kind }) : t("My {kind}", { kind });
  return t("{names}’s {kind}", { names: names(g), kind });
}

/** The viewer's stay: distances are measured from here (sync sets it when places or the person change).
 *  Until a stay is known: the trip centre. */
export const HOME = { lat: TRIP.center.lat, lng: TRIP.center.lng, id: null as string | null };
export const setHome = (p: Place | undefined, id: string | null) => { if (p?.lat != null && p.lng != null) { HOME.lat = p.lat; HOME.lng = p.lng; HOME.id = id; } };

/** Category icons (SVG paths). Names and sub-categories are shared with the server: CATEGORIES in lib/shared.js. */
const ICONS: Record<string, string> = {
  food: '<path d="M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 1-3 4-3 7h3v11"/>',
  sweets: '<path d="M4 9h13v4a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3c0 1.5 1 1.5 1 3M12 3c0 1.5 1 1.5 1 3"/>',
  drinks: '<path d="M5 4h14l-7 8zM12 12v8M8 20h8"/>',
  activity: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/>',
  action: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  sight: '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12z"/><circle cx="12" cy="12" r="2.5"/>',
  museum: '<path d="M3 21h18M4 10h16M12 3l9 5H3zM6 10v8M10 10v8M14 10v8M18 10v8"/>',
  hidden: '<path d="M6 3h12l3 6-9 12L3 9zM3 9h18M9 3l3 18 3-18"/>',
  market: '<path d="M3 9l2-5h14l2 5M4 9v11h16V9M3 9h18M9 20v-6h6v6"/>',
  shopping: '<path d="M5 8h14l-1 13H6zM9 8V6a3 3 0 0 1 6 0v2"/>',
  stay: '<path d="M3 11l9-7 9 7v9H3z"/>',
};
export const CATS: Record<string, { n: string; i: string }> = Object.fromEntries(Object.entries(CATEGORIES).map(([k, c]) => [k, { n: c.name, i: ICONS[k] || ICONS.sight }]));
/** Sub-categories: a second row of chips when a category is open. Keys are stored in place.sub. */
export const SUBS: Record<string, [string, string][]> = Object.fromEntries(Object.entries(CATEGORIES).filter(([, c]) => c.subs.length).map(([k, c]) => [k, c.subs]));
export const subName = (c?: string, s?: string) => { const x = SUBS[catOf(c)]?.find(([k]) => k === s); return x ? t(x[1]) : ""; };

/* Quick filters that work across categories (derived from tags, so old places work too). */
const has = (p: Place, ...w: string[]) => (p.tags || []).some((x) => w.includes(String(x).toLowerCase()));
const INDOOR_CATS = new Set(["food", "sweets", "drinks", "museum", "action"]);
const OUTDOOR_SUBS = new Set(["xmas", "food", "flea", "streets", "statues", "gardens", "views", "nature", "winter", "landmarks"]);
export const isIndoor = (p: Place) => has(p, "indoor", "rainy day") || (!has(p, "outdoor") && (INDOOR_CATS.has(catOf(p.cat)) || ((p.cat === "shopping" || p.cat === "sight" || p.cat === "activity") && !OUTDOOR_SUBS.has(p.sub || ""))) && p.sub !== "views");
export const isFree = (p: Place) => has(p, "free");
export const isXmas = (p: Place) => has(p, "christmas", "advent", "xmas", "christmas market") || p.sub === "xmas";
export const vegOk = (p: Place) => p.veg === "great" || p.veg === "ok" || has(p, "vegetarian", "vegan");
export const notCrowded = (p: Place) => p.crowd === "quiet" || p.crowd === "moderate";
/** The "Only" quick filters, in the order shown. A filter only appears when some place of the trip passes it
 *  (a summer trip never shows "Christmas"). Keys are the on/off switches in the store (Fx). */
export const QUICK = [
  { k: "veg", emoji: "🌱", label: tk("Vegetarian"), test: vegOk },
  { k: "indoor", emoji: "☔", label: tk("Indoor"), test: isIndoor },
  { k: "free", emoji: "🆓", label: tk("Free"), test: isFree },
  { k: "xmas", emoji: "🎄", label: tk("Christmas"), test: isXmas },
  { k: "calm", emoji: "🤫", label: tk("Not crowded"), test: notCrowded },
] as const;
export type QuickKey = (typeof QUICK)[number]["k"];
export const CROWD: Record<string, [string, string]> = { quiet: [tk("Quiet"), "#2f9e44"], moderate: [tk("Moderate"), "#f08c00"], busy: [tk("Busy"), "#e8590c"], packed: [tk("Packed"), "#e03131"] };
/** A stable pastel colour per person (Claude is always purple). */
const PASTELS = ["#cfe3ff", "#ffd6e5", "#d3f9d8", "#fff3bf", "#ffe8cc", "#d0ebff", "#f3d9fa", "#c5f6fa"];
export const personColor = (n: string) => n === "Claude" ? "#eadcff" : n === "Import" ? "" : PASTELS[[...n].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PASTELS.length];
export const forWho = (p: Place) => (Array.isArray(p.for) ? p.for : []);

export const catOf = (c?: string) => (c === "trip" ? "stay" : c && Object.hasOwn(CATS, c) ? c : "sight");
export const catName = (c?: string) => t(CATS[catOf(c)].n);
export const col = (c?: string) => `var(--c-${catOf(c)})`;
export const catSvg = (c?: string, stroke = "currentColor") =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="${stroke}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CATS[catOf(c)].i}</svg>`;

export const walk = (p: Place) => {
  if (p.lat == null || p.lng == null) return null;
  const R = 6371000, r = (x: number) => (x * Math.PI) / 180;
  const dLa = r(p.lat - HOME.lat), dLo = r(p.lng - HOME.lng);
  const a = Math.sin(dLa / 2) ** 2 + Math.cos(r(HOME.lat)) * Math.cos(r(p.lat)) * Math.sin(dLo / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a)) * 1.3;
};
export const walkTxt = (m: number | null) => m == null ? "" : m < 120 ? t("next door") : m < 2800 ? t("{n} min walk", { n: Math.round(m / 80) }) : t("{km} km · public transport", { km: (m / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 }) });
export const far = (p: Place) => (walk(p) ?? 0) > 2800;

/** Only http(s) links ever reach an href (data comes from people and from Claude). */
export const safeUrl = (u?: string) => (typeof u === "string" && /^https?:\/\//i.test(u.trim()) ? u.trim() : undefined);
export const dirUrl = (p: Place) => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=${far(p) ? "transit" : "walking"}`;
export const gmapsUrl = (p: Place) => safeUrl(p.gmaps) || `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent((p.name || "") + ", " + (p.address || TRIP.city))}`;
export const reelUrl = (c: string) => `https://www.instagram.com/p/${encodeURIComponent(c)}/`;

/** Full-size and small image URLs. Uploaded photos (asset:<id>) have unique ids, so they never get stuck in a cache. */
export function imgSrc(p: Place, small = false): string {
  const i = p.img;
  if (!i || typeof i !== "string") return "";
  if (i.startsWith("asset:")) return `/_blob/${i.slice(6)}${small ? "-s" : ""}`;
  return "";
}

export const niceDate = (d?: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || "");
  if (!m) return d || "";
  return new Intl.DateTimeFormat(document.documentElement.lang === "en" ? "en-GB" : document.documentElement.lang, { day: "numeric", month: "long" }).format(new Date(+m[1], +m[2] - 1, +m[3]));
};
export const tagsOf = (p: Place) => (Array.isArray(p.tags) ? p.tags.filter((t) => typeof t === "string") : []);
