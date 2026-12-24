// The heading of the list (also the label of the Back button on a place's page).
import { CATS, SUBS, catName, subName } from "../../lib/places";

/** What the list says it shows: a search, a category (cat) or a part of one (sub), or everything. */
export function listTitle(t: (s: string, v?: Record<string, string>) => string, q: string, cat: string, sub = "") {
  if (q) return t("Results for “{q}”", { q });
  if (sub && SUBS[cat]) return `${catName(cat)} · ${subName(cat, sub)}`;
  if (cat === "all") return t("All places");
  if (cat === "must") return t("Our wishlist");
  if (cat === "book") return t("Book ahead");
  if (cat === "claude") return t("Assistant’s picks");
  return CATS[cat] ? catName(cat) : t("Places");
}
