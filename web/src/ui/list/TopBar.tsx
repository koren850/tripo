// The top bar over the map: the search, the filter button, a chip for each category, and under them the sub-categories of
// the open one and the filters that are on. While searching, SearchHelp takes the place of that second row.
import { useMemo, type MouseEvent } from "react";
import { TRIP, tripCity } from "../../lib/trip";
import { useApp, filterCount, type Filters } from "../../data/store";
import { passesFilters } from "../../lib/visible";
import { nameOf, useMyId, useRoster } from "../../lib/roster";
import {
  byAssistant,
  QUICK,
  quickLabel,
  catOf,
  isStay,
  SUBS,
  CATS,
  catName,
  categoryColor,
  type Place,
} from "../../lib/places";
import { useT, useLangKey } from "../../i18n";
import { Icon } from "../icons";
import { chipColors } from "./colors";
import { SearchHelp } from "./SearchHelp";

/** A chip that opens a category. color and ink: its own, and that of the text on it. dot: with a dot of its colour. */
type CategoryChip = { key: string; label: string; count: number; color: string; ink?: string; dot?: boolean };

/** The chips of the first row, with how many places each holds: the special ones, then the trip's categories. */
function useCategoryChips() {
  const t = useT();
  const places = useApp((s) => s.places);
  const lang = useLangKey();
  const trip = useApp((s) => s.trip);
  const assistant = useApp((s) => s.assistant);
  return useMemo(() => {
    const all = [...places.values()].filter((p) => !isStay(p));
    const count = (fits: (p: Place) => boolean) => all.filter(fits).length;
    const special: CategoryChip[] = [
      { key: "all", label: t("All"), count: all.length, color: "var(--accent)", ink: "var(--accent-ink)" },
      {
        key: "must",
        label: "★ " + t("Wishlist"),
        count: count((p) => !!p.must),
        color: "var(--star)",
        ink: "var(--bg)",
      },
      {
        key: "book",
        label: "📅 " + t("Book ahead"),
        count: count((p) => !!p.book && !p.booked),
        color: "var(--book)",
        ink: "var(--bg)",
      },
      {
        key: "claude",
        label: "✨ " + t("Assistant’s picks"),
        count: assistant ? count(byAssistant) : 0,
        color: "var(--claude)",
        ink: "var(--bg)",
      },
    ];
    const categories = Object.keys(CATS)
      .filter((key) => key !== "stay")
      .map((key): CategoryChip => {
        const inIt = count((p) => catOf(p.cat) === key);
        return { key, label: catName(key), count: inIt, color: categoryColor(key), dot: true };
      })
      .filter((chip) => chip.count);
    return { special, categories };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, lang, trip, assistant]);
}

/** The sub-categories of the open category that have places, counted with the quick filters on. null: it has none. */
function useSubChips() {
  const t = useT();
  const places = useApp((s) => s.places);
  const cat = useApp((s) => s.cat);
  const filters = useApp((s) => s.filters);
  const hideDone = useApp((s) => s.hideDone);
  const lang = useLangKey();
  return useMemo(() => {
    if (!SUBS[cat]) return null;
    const inCat = [...places.values()].filter(
      (p) => catOf(p.cat) === cat && passesFilters(p, filters) && !(hideDone && p.done),
    );
    return {
      all: inCat.length,
      list: SUBS[cat]
        .map(([key, name]) => ({ key, label: t(name), count: inCat.filter((p) => p.sub === key).length }))
        .filter((sub) => sub.count),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cat, filters, hideDone, lang]);
}

/** Open a category, and bring its chip to the middle of the row. */
function chooseCategory(e: MouseEvent<HTMLElement>, key: string) {
  useApp.getState().setCat(key);
  e.currentTarget.scrollIntoView({
    behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
    inline: "center",
    block: "nearest",
  });
}

function openSearch() {
  useApp.setState({ searching: true });
  useApp.getState().setSnap(1);
  setTimeout(() => document.getElementById("tq")?.focus(), 0);
}
const closeSearch = () => useApp.setState({ q: "", searching: false });

/** Open or close the filters. They are above the cards, so the list goes to its top. */
function toggleFilters() {
  useApp.getState().toggleFilters();
  const s = useApp.getState();
  if (s.filtersOpen && s.view === "list")
    setTimeout(() => {
      const list = document.getElementById("scroll");
      if (list) list.scrollTop = 0;
    });
}

/** The search and the categories over the map. */
export function TopBar() {
  const t = useT();
  const cat = useApp((s) => s.cat);
  const searching = useApp((s) => s.searching);
  const q = useApp((s) => s.q);
  const filters = useApp((s) => s.filters);
  const filtersOpen = useApp((s) => s.filtersOpen && s.view === "list");
  const hiding = useApp((s) => +s.hideDone + +(s.hideClaude && s.assistant));
  const chips = useCategoryChips();
  const filtersOn = filterCount(filters) + hiding;
  const chip = ({ key, label, count, color, ink, dot }: CategoryChip) => (
    <button
      key={key}
      className="chip"
      aria-pressed={cat === key}
      style={chipColors(color, ink)}
      onClick={(e) => chooseCategory(e, key)}
    >
      {dot && <i style={{ background: color }} />}
      {label}
      {cat === key && <span className="n"> {count}</span>}
    </button>
  );
  return (
    <div className={`top${searching ? " searching" : ""}`}>
      <div className="bar">
        <button className="sbtn" id="sOpen" aria-label={t("Search places")} onClick={openSearch}>
          <Icon n="search" sw={2.2} />
        </button>
        <button
          className={`sbtn fbtn${filtersOn ? " on" : ""}`}
          id="fOpen"
          aria-expanded={filtersOpen}
          aria-label={filtersOn ? t("Filters ({n} on)", { n: String(filtersOn) }) : t("Filters")}
          onClick={toggleFilters}
        >
          <Icon n="filter" sw={2.2} />
          {filtersOn > 0 && <b className="fn">{filtersOn}</b>}
        </button>
        <div className="chips" id="chips" role="toolbar" aria-label={t("Filter places")}>
          {chips.special.filter(({ key, count }) => key === "all" || count > 0 || cat === key).map(chip)}
          <span className="chipsep" aria-hidden="true" />
          {chips.categories.map(chip)}
        </div>
        <label className="sbox">
          <Icon n="search" sw={2.2} />
          <input
            id="tq"
            type="search"
            placeholder={TRIP.city ? t("Search {city} places…", { city: tripCity() }) : t("Search places…")}
            autoComplete="off"
            aria-label={t("Search all places")}
            value={q}
            onChange={(e) => useApp.getState().setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") closeSearch();
            }}
          />
          <button type="button" id="tqx" className="sx" aria-label={t("Close search")} onClick={closeSearch}>
            {t("Cancel")}
          </button>
        </label>
      </div>
      {searching ? <SearchHelp q={q} /> : <NarrowDown />}
    </div>
  );
}

/** The second row: the open category's sub-categories, and the filters that are on, each with a press to remove it. */
function NarrowDown() {
  const t = useT();
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const filters = useApp((s) => s.filters);
  const me = useMyId();
  useApp((s) => s.trip); // the quick filters are part of the trip's settings
  useRoster(); // and one of them holds a person's name
  const subs = useSubChips();
  const pills = activePills(t, filters, me);
  if (!subs && !pills.length) return null;
  return (
    <div className="chips row2" id="subchips" role="toolbar" aria-label={t("Narrow down")}>
      {subs && (
        <button
          className="chip sm"
          aria-pressed={!sub}
          style={chipColors(categoryColor(cat))}
          onClick={() => sub && useApp.getState().setSub(sub)}
        >
          {t("All")} <span className="n">{subs.all}</span>
        </button>
      )}
      {subs?.list.map(({ key, label, count }) => (
        <button
          key={key}
          className="chip sm"
          data-sub={key}
          aria-pressed={sub === key}
          style={chipColors(categoryColor(cat))}
          onClick={() => useApp.getState().setSub(key)}
        >
          {label} <span className="n">{count}</span>
        </button>
      ))}
      {subs && pills.length > 0 && <span className="chipsep" aria-hidden="true" />}
      {pills.map(({ key, label, off }) => (
        <button
          key={key}
          className="chip sm pill"
          aria-label={t("Remove filter: {f}", { f: label })}
          onClick={() => useApp.getState().setFilters(off)}
        >
          {label} ✕
        </button>
      ))}
    </div>
  );
}

/** The quick filters that are on. off: the change that removes this one. */
function activePills(t: ReturnType<typeof useT>, filters: Filters, me: string | null) {
  const pills: { key: string; label: string; off: Record<string, string | boolean> }[] = [];
  if (filters.who) {
    const label = filters.who === me ? t("For me") : t("For {name}", { name: nameOf(filters.who) || "?" });
    pills.push({ key: "who", label, off: { who: "" } });
  }
  for (const quick of QUICK)
    if (filters[quick.key])
      pills.push({ key: quick.key, label: `${quick.emoji} ${quickLabel(quick)}`, off: { [quick.key]: false } });
  return pills;
}
