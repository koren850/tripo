// Search: the query is split into words (with synonyms, e.g. "rain" → indoor places) and matched against each place's
// name, keywords, category, texts and translations. score() ranks keyword hits first.
import {
  CATS,
  FIELDS,
  catName,
  fieldText,
  forWho,
  isFree,
  isIndoor,
  subName,
  tagsOf,
  vegOk,
  type Place,
} from "./places";
import { picksName } from "./picks";
import { namesOf } from "./roster";
import { own } from "./own";
import { isStay, stayKind } from "./stays";
import { t } from "../i18n";

/** Letters that a phone's keyboard may lack and that don't come apart into a plain one and a mark; and the apostrophes,
 *  which phones write in several ways. */
const PLAIN = Object.fromEntries(
  "ø=o ł=l đ=d ð=d ı=i ß=ss æ=ae œ=oe ’=' ‘=' ʼ=' `=' ´=' ׳=' “=\" ”=\" ״=\"".split(" ").map((pair) => pair.split("=")),
) as Record<string, string>;
const NOT_PLAIN = new RegExp(`[${Object.keys(PLAIN).join("")}]`, "g");
/** Accents, the points of Hebrew, and the vowel signs, hamzas and stretching line of Arabic. (Not every mark: those of Hindi
 *  or Bengali are vowels that belong to the word.) */
const MARKS = /[\u0300-\u036f\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0640\u064b-\u0655\u0670]/g;
/** Small letters without accents, so that "cafe" finds "Café", "lodz" finds "Łódź" and "احمد" finds "أَحمد". */
export const norm = (text?: string) =>
  (text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(MARKS, "")
    .replace(NOT_PLAIN, (letter) => PLAIN[letter]);
/** Other words that count as what was typed (the places' keywords are English). */
const SYNONYMS: Record<string, string[]> = {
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

/** What was typed, ready to compare. words: for each word, everything that counts as it (singular, other words for the same).
 *  The word itself comes first. */
export type Query = { raw: string; words: string[][] };
/** One of them: "pastries" → "pastry", "beaches" → "beach", "tomatoes" → "tomato", "cakes" → "cake". "glass" and short words
 *  ("bus") stay. */
function singular(word: string) {
  if (word.length <= 3) return word;
  if (word.endsWith("ies")) return word.replace(/ies$/, "y");
  if (/(ch|sh|ss|x|to|bus)es$/.test(word)) return word.replace(/es$/, "");
  return word.replace(/([^s])s$/, "$1");
}
/** Make one from what was typed. */
export function parseQuery(typed: string): Query {
  const raw = norm(typed).trim();
  const words = raw
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => {
      const one = singular(word);
      const others = own(SYNONYMS, word) || own(SYNONYMS, one) || [];
      return [...new Set([word, one, ...others.map(norm)])];
    });
  return { raw, words };
}

/** What each kind of find is worth. A word counts once, with its best find. */
const POINTS = { ownTag: 6, name: 5, otherTag: 4, partOfTag: 3, text: 1, wholePhrase: 4 };
/** Everything of a place that can be searched, as norm() text. */
type Searchable = { name: string; tags: string[]; tagText: string; text: string };

/** Collect it for one place, with the words for its marks ("booking", "free"), in English and in the reader's language. */
function searchable(p: Place): Searchable {
  // Every language is searched, so "кофе", "káva" and "coffee" all find the same café.
  const translations = p.tr && typeof p.tr === "object" ? Object.values(p.tr) : [];
  const tags = tagsOf(p).map(norm);
  const category = CATS[p.cat] ? catName(p.cat) : "";
  const text = [
    p.about,
    p.address,
    p.tips,
    p.notes,
    p.hours,
    ...(Array.isArray(p.links) ? p.links : []).map((link) => link?.title),
    ...translations.flatMap((tr) => [tr?.about, tr?.tips, tr?.notes, tr?.hours]),
    category,
    category && t(category),
    p.cat,
    p.must ? `wishlist must-see must-do ${picksName()}` : "",
    p.book ? "book booking reserve tickets " + t("Book ahead") : "",
    subName(p.cat, p.sub),
    p.sub,
    p.vegDish,
    ...translations.map((tr) => tr?.vegDish),
    vegOk(p) ? "vegetarian veggie " + t("Vegetarian") : "",
    isIndoor(p) ? "indoor rainy day " + t("Indoor") : "",
    isFree(p) ? "free " + t("Free") : "",
    ...namesOf(forWho(p)),
    ...(isStay(p) ? [p.stayType, stayKind(p), ...namesOf(p.guests)] : []),
    ...FIELDS.map((f) => (f.type === "text" || f.type === "choice" ? fieldText(f, p.extra?.[f.key]) : "")),
  ];
  return {
    name: norm([p.name, ...translations.map((tr) => tr?.name)].join(" | ")),
    tags,
    tagText: tags.join(" | "),
    text: norm(text.join(" ")),
  };
}

/** How well one typed word is found, by the best of all that counts as it; 0: not at all. */
function wordScore(word: string[], { name, tags, tagText, text }: Searchable) {
  const itself = [word[0], singular(word[0])]; // what was typed; the rest of the word's forms are other words for it
  const points = word.map((form) => {
    if (tags.includes(form)) return itself.includes(form) ? POINTS.ownTag : POINTS.otherTag;
    if (name.includes(form)) return POINTS.name;
    if (tagText.includes(form)) return POINTS.partOfTag;
    return text.includes(form) ? POINTS.text : 0;
  });
  return Math.max(...points);
}

/** 0 = no match: every word must be found. Keyword (tag) hits rank highest, then name, then any text. */
export function score(p: Place, query: Query): number {
  if (!query.words.length) return 1;
  const place = searchable(p);
  let total = 0;
  for (const word of query.words) {
    const points = wordScore(word, place);
    if (!points) return 0;
    total += points;
  }
  if (query.raw && place.tagText.includes(query.raw)) total += POINTS.wholePhrase;
  return total;
}
/** Up to three keywords of the place that fit the search, to show why it was found. */
export function matchedTags(p: Place, query: Query) {
  if (!query.words.length) return [];
  const forms = query.words.flat();
  return tagsOf(p)
    .filter((tag) => forms.some((form) => norm(tag).includes(form)))
    .slice(0, 3);
}
