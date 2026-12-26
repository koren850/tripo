// The row under the search box: ideas while it is empty (only those that find something in this trip), and the categories
// whose name fits while something is typed.
import { useMemo } from "react";
import { useApp } from "../../data/store";
import { CATS, SUBS, TRIP_IDEAS, catName, categoryColor, subName } from "../../lib/places";
import { OPEN, asksForOpen, useOffersOpen } from "../../lib/now";
import { parseQuery, score } from "../../lib/search";
import { tk, useLangKey, useT } from "../../i18n";
import { Icon } from "../icons";
import { ChipRow } from "./ChipRow";

/** The ideas for a trip that has none of its own: an emoji, and what is searched for. */
const IDEAS: [string, string][] = [
  ["☕", tk("coffee")],
  ["🍫", tk("hot chocolate")],
  ["🌇", tk("view")],
  ["🍺", tk("beer")],
  ["🥟", tk("local food")],
  ["🌱", tk("vegetarian")],
  ["☔", tk("rainy day")],
  ["🆓", tk("free")],
  ["📸", tk("photo")],
  ["🦆", tk("duck")],
  ["🍜", tk("ramen")],
];

/** For comparing: small letters without accents. */
const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");

/** The categories and sub-categories with this in their name: [category, sub-category or "", label]. */
function categoriesNamed(typed: string) {
  const hits: [string, string, string][] = [];
  for (const cat of Object.keys(CATS)) {
    if (cat === "stay") continue; // (the stays have a page of their own)
    if (plain(catName(cat)).includes(typed)) hits.push([cat, "", catName(cat)]);
    for (const [sub, name] of SUBS[cat] ?? [])
      if (plain(subName(cat, sub)).includes(typed) || plain(name).includes(typed))
        hits.push([cat, sub, `${subName(cat, sub)} · ${catName(cat)}`]);
  }
  return hits;
}

/** Someone searches for "open now": that is a filter, not a word in the places. */
export const useAsksForOpen = (q: string) => {
  const offered = useOffersOpen();
  return offered && asksForOpen(q);
};
/** From the search to the list of what is open. */
export function showOpen() {
  const { closeSearch, setFilters } = useApp.getState();
  closeSearch();
  setFilters({ [OPEN]: true });
}

/** Help for the search: ideas, or categories to jump to. */
export function SearchHelp({ q }: { q: string }) {
  const t = useT();
  const typed = plain(q.trim());
  const places = useApp((s) => s.places);
  const lang = useLangKey();
  const trip = useApp((s) => s.trip);
  const asksOpen = useAsksForOpen(q);
  const ideas = useMemo(
    () =>
      (TRIP_IDEAS ?? IDEAS).filter(([, words]) => {
        const query = parseQuery(t(words));
        for (const p of places.values()) if (score(p, query) > 0) return true;
        return false;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places, lang, trip],
  );
  if (!typed) {
    if (!ideas.length) return null;
    return (
      <ChipRow id="ideas" label={t("Search ideas")} second>
        {ideas.map(([emoji, words]) => (
          <button
            key={words}
            className="chip sm"
            onClick={() => {
              useApp.getState().setQ(t(words));
            }}
          >
            {emoji} {t(words)}
          </button>
        ))}
      </ChipRow>
    );
  }
  const hits = categoriesNamed(typed);
  if (!hits.length && !asksOpen) return null;
  return (
    <ChipRow id="jump" label={t("Open a category")} second>
      {asksOpen && (
        <button className="chip sm" data-only={OPEN} onClick={showOpen}>
          <Icon n="clock" size={16} /> {t("Open now")}
        </button>
      )}
      {hits.slice(0, 6).map(([cat, sub, label]) => (
        <button
          key={cat + sub}
          className="chip sm"
          style={{ ["--cc" as string]: categoryColor(cat) }}
          onClick={() => useApp.getState().openCat(cat, sub)}
        >
          <i style={{ background: categoryColor(cat) }} />
          {label} →
        </button>
      ))}
    </ChipRow>
  );
}
