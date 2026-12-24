// Search: the query is split into words (with synonyms, e.g. "rain" → indoor places) and matched against each place's
// name, keywords, category, texts and translations. score() ranks keyword hits first.
import {
  FIELDS,
  fieldText,
  CATS,
  catName,
  tagsOf,
  subName,
  vegOk,
  forWho,
  isIndoor,
  isFree,
  type Place,
} from "./places";
import { namesOf } from "./roster";
import { own } from "./own";
import { t } from "../i18n";

const norm = (t?: string) => (t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const SYN: Record<string, string[]> = {
  coffee: ["coffee", "cafe", "espresso"],
  cafe: ["cafe", "coffee"],
  drink: ["drinks", "bar", "cocktail", "beer", "wine"],
  bar: ["bar", "drinks", "pub"],
  pub: ["pub", "beer"],
  beer: ["beer", "pub", "brewery", "pilsner"],
  cocktail: ["cocktail"],
  sweet: ["sweets", "dessert", "cake", "pastry", "chocolate"],
  dessert: ["dessert", "sweets", "cake", "pastry"],
  cake: ["cake", "dessert", "pastry"],
  view: ["view", "viewpoint", "rooftop", "panorama", "lookout"],
  views: ["view", "viewpoint", "rooftop"],
  rooftop: ["rooftop", "terrace", "view"],
  vegetarian: ["vegetarian", "vegan", "veggie"],
  veggie: ["vegetarian", "vegan", "veggie"],
  vegan: ["vegan", "vegetarian"],
  indoor: ["indoor", "rainy day"],
  asian: ["asian", "korean", "japanese", "chinese", "vietnamese", "thai", "sushi", "ramen", "noodle"],
  meat: ["meat", "steak", "bbq", "grill", "butcher", "burger", "duck", "schnitzel"],
  cheap: ["cheap", "budget", "free"],
  kids: ["kids", "family"],
  christmas: ["christmas", "xmas", "advent", "mulled"],
  xmas: ["christmas", "xmas"],
  museum: ["museum", "gallery", "exhibition"],
  church: ["church", "basilica", "cathedral", "chapel"],
  breakfast: ["breakfast", "brunch"],
  brunch: ["brunch", "breakfast"],
  night: ["nightlife", "club", "late night"],
  party: ["nightlife", "club", "dance", "party"],
  romantic: ["romantic", "date night"],
  date: ["romantic", "date night"],
  eat: ["food"],
  restaurant: ["food", "restaurant"],
  dinner: ["dinner", "food"],
  lunch: ["lunch", "food"],
  icecream: ["ice cream", "gelato"],
  gelato: ["gelato", "ice cream"],
  pizza: ["pizza"],
  italian: ["italian", "pizza", "pasta", "focaccia"],
  shop: ["shopping", "shop", "store"],
  action: ["action", "fun", "extreme", "adrenaline"],
  extreme: ["action", "extreme", "adrenaline"],
  fun: ["action", "fun"],
  shopping: ["shopping", "shop", "store", "mall"],
  free: ["free"],
  rain: ["rainy day", "indoor"],
  rainy: ["rainy day", "indoor"],
};

/** What was typed, ready to compare. words: for each word, everything that counts as it (singular, other words for the same). */
export type Query = { raw: string; words: string[][] };
/** Make one from what was typed. */
export function parseQuery(q: string): Query {
  const words = norm(q)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => {
      const st = w.length > 3 ? w.replace(/(ies)$/, "y").replace(/(es|s)$/, "") : w;
      return [...new Set([w, st, ...(own(SYN, w) || own(SYN, st) || []).map(norm)])];
    });
  return { raw: norm(q).trim(), words };
}

/** 0 = no match. Keyword (tag) hits rank highest, then name, then any text. */
export function score(p: Place, q: Query): number {
  if (!q.words.length) return 1;
  // Every language is searched, so "кофе", "káva" and "coffee" all find the same café.
  const tr = p.tr && typeof p.tr === "object" ? Object.values(p.tr) : [];
  const name = norm([p.name, ...tr.map((x) => x?.name)].join(" | "));
  const tags = tagsOf(p).map(norm);
  const tagTxt = tags.join(" | ");
  const cn = CATS[p.cat] ? catName(p.cat) : "";
  const sn = subName(p.cat, p.sub);
  const extra = [
    sn,
    p.sub,
    p.vegDish,
    ...tr.map((x) => x?.vegDish),
    vegOk(p) ? "vegetarian veggie " + t("Vegetarian") : "",
    isIndoor(p) ? "indoor rainy day " + t("Indoor") : "",
    isFree(p) ? "free " + t("Free") : "",
    ...namesOf(forWho(p)),
    ...FIELDS.map((f) => (f.type === "text" || f.type === "choice" ? fieldText(f, p.extra?.[f.key]) : "")),
  ].join(" ");
  const hay = norm(
    [
      p.about,
      p.address,
      p.tips,
      p.notes,
      p.hours,
      ...(Array.isArray(p.links) ? p.links : []).map((l) => l?.title),
      ...tr.flatMap((x) => [x?.about, x?.tips, x?.notes, x?.hours]),
      cn,
      cn && t(cn),
      p.cat,
      p.must ? "wishlist " + t("Wishlist") : "",
      p.book ? "book booking reserve tickets " + t("Book ahead") : "",
      extra,
    ].join(" "),
  );
  let sc = 0;
  for (const vs of q.words) {
    let best = 0;
    for (const v of vs) {
      if (tags.includes(v)) best = Math.max(best, v === vs[0] || v === vs[1] ? 6 : 4);
      else if (name.includes(v)) best = Math.max(best, 5);
      else if (tagTxt.includes(v)) best = Math.max(best, 3);
      else if (hay.includes(v)) best = Math.max(best, 1);
    }
    if (!best) return 0;
    sc += best;
  }
  if (q.raw && tagTxt.includes(q.raw)) sc += 4;
  return sc;
}
/** Up to three keywords of the place that fit the search, to show why it was found. */
export function matchedTags(p: Place, q: Query) {
  if (!q.words.length) return [];
  const W = q.words.flat();
  return tagsOf(p)
    .filter((t) => W.some((v) => norm(t).includes(v)))
    .slice(0, 3);
}
