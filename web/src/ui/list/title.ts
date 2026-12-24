// The heading of the list (also the label of the Back button on a place's page).
import { CATS, SUBS, catName, subName } from "../../lib/places";

/** What the list says it shows. */
export const listTitle = (t: (s: string, v?: Record<string, string>) => string, q: string, cat: string, sub = "") =>
  q
    ? t("Results for “{q}”", { q })
    : sub && SUBS[cat]
      ? `${catName(cat)} · ${subName(cat, sub)}`
      : cat === "all"
        ? t("All places")
        : cat === "must"
          ? t("Our wishlist")
          : cat === "book"
            ? t("Book ahead")
            : cat === "claude"
              ? t("Assistant’s picks")
              : CATS[cat]
                ? catName(cat)
                : t("Places");
