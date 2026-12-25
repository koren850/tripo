// Which of the trip's categories fits: from what OpenStreetMap calls a search result ("amenity=cafe"), or from the folder or
// type a place had in an imported file. A trip has its own categories, so each rule lists candidates ("category" or
// "category/sub-category"), and the first one this trip has is taken.
import { CATS, SUBS, catName, subName } from "../../lib/places";

const RULES: [RegExp, string[]][] = [
  [/alpine_hut|wilderness_hut|\bhuts?\b/, ["hut/hut", "stay"]],
  [
    /hotel|hostel|guest_?house|motel|apartment|chalet|camp_?(site|ing)|lodging|accommodation|airbnb|\bstays?\b/,
    ["stay"],
  ],
  [
    /cafe|café|coffee|bakery|pastry|confectionery|ice_cream|dessert|sweets/,
    ["sweets", "food/cafe", "hut/cafe", "food", "hut/food"],
  ],
  [
    /\b(wine_)?bars?\b|\bpubs?\b|biergarten|nightclub|nightlife|brewery|cocktail|drinks/,
    ["drinks", "apres/bar", "food"],
  ],
  [/restaurant|fast_?food|food_court|\bfood\b|dining|\beat/, ["food", "hut/restaurant", "hut/food"]],
  [/museum|galler|\bart\b/, ["museum", "village/museum", "stop/museum", "sight/museum", "sight"]],
  [/supermarket|convenience|groceries/, ["practical/shop", "shopping/super", "shopping"]],
  [/market/, ["market", "shopping/market", "shopping"]],
  [/fuel|charging_station/, ["practical/fuel", "practical"]],
  [/parking/, ["practical/parking", "practical"]],
  [/toilets?/, ["practical/wc", "practical"]],
  [/pharmacy/, ["shopping/pharmacy", "practical", "shopping"]],
  [/ski_?school|\bski_?rental/, ["rental"]],
  [/aerialway|cable_?car|gondola|chair_?lift|\blifts?\b/, ["lift", "practical/lift"]],
  [/piste|slope/, ["slope"]],
  [/beach/, ["beach", "nature/lake", "activity"]],
  [/viewpoint|\bviews?\b|lookout/, ["peak/view", "sight/views", "sight/view", "stop/view", "sight"]],
  [/\bpeaks?\b|summit|volcano/, ["peak/summit", "nature", "sight"]],
  [/drinking_water|waterfall|\blakes?\b|\bspring\b|natural=water/, ["water", "nature/lake", "nature", "sight"]],
  [
    /church|cathedral|chapel|place_of_worship|temple|monastery|mosque|synagogue/,
    ["sight/churches", "village/church", "stop/landmark", "sight"],
  ],
  [/playground|theme_park|\bzoo\b|aquarium|water_park/, ["kids", "fun/kids", "activity", "other"]],
  [/\btrails?\b|\bhik(e|es|ing)\b|footway|\bpath\b/, ["trail", "nature/walk", "activity/walk", "activity"]],
  [
    /\bparks?\b|garden|forest|nature|natural=/,
    ["nature", "hidden/gardens", "activity/nature", "activity/walk", "sight"],
  ],
  [/theatre|cinema|concert|arts_centre|sport|bowling|\btours?\b|activit|experience/, ["activity", "fun", "other"]],
  [/(^|[^i])shop|\bstores?\b|\bmall\b|souvenir/, ["shopping", "practical/shop", "other/town"]],
  [
    /tourism|historic|monument|castle|memorial|attraction|sight|landmark|artwork|place=/,
    ["sight", "stop/landmark", "stop", "village", "activity", "other"],
  ],
];
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").trim();

/** {cat, sub} ("" without one), or null when nothing says so. */
export function guessCat(text?: string): { cat: string; sub: string } | null {
  if (!text?.trim()) return null;
  const it = norm(text);
  // The trip's own names first, in the reader's language and in English.
  for (const cat of Object.keys(CATS))
    if ([cat, CATS[cat].name, catName(cat)].some((n) => norm(n) === it)) return { cat, sub: "" };
  for (const [cat, subs] of Object.entries(SUBS))
    for (const [sub, n] of subs) if ([n, subName(cat, sub)].some((x) => norm(x) === it)) return { cat, sub };
  for (const [re, fits] of RULES)
    if (re.test(it))
      for (const f of fits) {
        const [cat, sub = ""] = f.split("/");
        if (Object.hasOwn(CATS, cat) && (!sub || SUBS[cat]?.some(([k]) => k === sub))) return { cat, sub };
      }
  return null;
}
