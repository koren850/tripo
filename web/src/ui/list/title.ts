// The heading of the list (also the label of the Back button on a place's page).
import { longDay } from "../../lib/days";
import { picksName } from "../../lib/picks";
import { CATS, SUBS, catName, subName } from "../../lib/places";

/** What the list says it shows: a search, a category (cat) or a part of one (sub), a day of the plan, or everything. */
export function listTitle(
  t: (s: string, v?: Record<string, string>) => string,
  q: string,
  cat: string,
  sub = "",
  day = "",
) {
  if (q) return t("Results for “{q}”", { q });
  if (sub && SUBS[cat]) return `${catName(cat)} · ${subName(cat, sub)}`;
  if (cat === "all" && day) return longDay(day);
  if (cat === "all") return t("All places");
  if (cat === "must") return picksName();
  if (cat === "book") return t("Book ahead");
  if (cat === "claude") return t("Assistant’s picks");
  return CATS[cat] ? catName(cat) : t("Places");
}
