// The top bar over the map: the search, the filter button, a chip for each category, and under them the sub-categories of
// the open one and the filters that are on. While searching, SearchHelp takes the place of that second row.
import { useEffect, useMemo, useRef, type MouseEvent } from "react";
import { TRIP, tripCity } from "../../lib/trip";
import { useApp, filterCount, type Filters } from "../../data/store";
import { focusNext } from "../../lib/focus";
import { SNAP, isWide, still } from "../../lib/layout";
import { OPEN, useOpenPlaces } from "../../lib/now";
import { picksName } from "../../lib/picks";
import { passesFilters } from "../../lib/visible";
import { nameOf, useGroup, useMyId, useRoster } from "../../lib/roster";
import {
  byAssistant,
  QUICK,
  quickLabel,
  catOf,
  isStay,
  SUBS,
  CATS,
  catName,
  subName,
  categoryColor,
  type Place,
} from "../../lib/places";
import { useT, useLangKey } from "../../i18n";
import { Icon, named, type IconName } from "../icons";
import { ChipRow } from "./ChipRow";
import { chipColors } from "./colors";
import { SearchHelp } from "./SearchHelp";

/** A chip that opens a category. any: it holds places; count: how many of them the filters let through. color and ink: its
 *  own, and that of the text on it. dot: with a dot of its colour; icon: with a drawing instead. */
type CategoryChip = {
  key: string;
  label: string;
  any: boolean;
  count: number;
  color: string;
  ink?: string;
  dot?: boolean;
  icon?: IconName;
};

/** The places, and those of them that the filters let through. The numbers on the chips are of these, like the one in the
 *  list's heading. */
function useFiltered() {
  const places = useApp((s) => s.places);
  const filters = useApp((s) => s.filters);
  const hideDone = useApp((s) => s.hideDone);
  const hideClaude = useApp((s) => s.hideClaude && s.assistant);
  const openPlaces = useOpenPlaces(); // another text when one of them opens or closes
  return useMemo(() => {
    const all = [...places.values()].filter((p) => !isStay(p));
    const some = all.filter((p) => passesFilters(p, filters) && !(hideDone && p.done));
    return { all, some, withoutHidden: hideClaude ? some.filter((p) => !byAssistant(p)) : some };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, filters, hideDone, hideClaude, openPlaces]);
}
type Filtered = ReturnType<typeof useFiltered>;

/** The chips of the first row: the special ones, then the trip's categories. Those with no place at all are left out. */
function useCategoryChips({ all, some, withoutHidden }: Filtered) {
  const t = useT();
  const lang = useLangKey();
  const trip = useApp((s) => s.trip);
  const assistant = useApp((s) => s.assistant);
  const group = useGroup(); // (the star has another name in a group)
  return useMemo(() => {
    const count = (fits: (p: Place) => boolean) => withoutHidden.filter(fits).length;
    const isTodo = (p: Place) => !!p.book && !p.booked;
    const special: CategoryChip[] = [
      {
        key: "all",
        label: t("All"),
        any: true,
        count: withoutHidden.length,
        color: "var(--ink)",
        ink: "var(--bg)",
      },
      {
        key: "must",
        label: picksName(),
        icon: "star",
        any: all.some((p) => p.must),
        count: count((p) => !!p.must),
        color: "var(--star)",
        ink: "var(--bg)",
      },
      {
        key: "book",
        label: t("Bookings"),
        icon: "calendar",
        any: all.some((p) => !!p.book), // (also when all are booked: there one looks them up)
        count: count(isTodo),
        color: "var(--book)",
        ink: "var(--bg)",
      },
      {
        key: "claude",
        label: t("Assistant’s picks"),
        icon: "spark",
        any: assistant && all.some(byAssistant),
        count: some.filter(byAssistant).length, // (this chip shows them also when they are hidden elsewhere)
        color: "var(--claude)",
        ink: "var(--bg)",
      },
    ];
    const categories = Object.keys(CATS)
      .filter((key) => key !== "stay")
      .map((key): CategoryChip => {
        const isIn = (p: Place) => catOf(p.cat) === key;
        return {
          key,
          label: catName(key),
          any: all.some(isIn),
          count: count(isIn),
          color: categoryColor(key),
          dot: true,
        };
      })
      .filter((chip) => chip.any);
    return { special, categories };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, some, withoutHidden, lang, trip, assistant, group]);
}

/** The sub-categories of the open category that have places, counted with the filters on. null: it has none. */
function useSubChips({ withoutHidden }: Filtered) {
  const cat = useApp((s) => s.cat);
  const open = useApp((s) => s.sub);
  const lang = useLangKey();
  return useMemo(() => {
    if (!SUBS[cat]) return null;
    const inCat = withoutHidden.filter((p) => catOf(p.cat) === cat);
    return {
      all: inCat.length,
      list: SUBS[cat]
        .map(([key]) => ({ key, label: subName(cat, key), count: inCat.filter((p) => p.sub === key).length }))
        .filter(({ key, count }) => count || key === open), // (the open one stays, so that it can be left)
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [withoutHidden, cat, open, lang]);
}

/** Open a category, and bring its chip to the middle of the row. */
function chooseCategory(e: MouseEvent<HTMLElement>, key: string) {
  const { searching, cat, filters, openCat, setCat, setFilters } = useApp.getState();
  if (key === "all" && cat === "all" && filters.day && !searching) setFilters({ day: "" }); // all of them, then
  if (searching)
    openCat(key, ""); // beside the search on a wide screen: a search looks in all categories, so it ends
  else setCat(key);
  e.currentTarget.scrollIntoView({
    behavior: still() ? "auto" : "smooth",
    inline: "center",
    block: "nearest",
  });
}

function openSearch() {
  useApp.getState().openSearch();
  setTimeout(() => document.getElementById("tq")?.focus(), 0);
}
const closeSearch = () => useApp.getState().closeSearch();
/** With a keyboard beside the list, "/" goes to the search, as on many sites; not while something is typed, chosen or asked. */
function useSlash() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || e.repeat || e.defaultPrevented || !isWide()) return;
      const at = e.target as HTMLElement;
      if (at.isContentEditable || at.matches("input, select, textarea")) return;
      const { view, picking } = useApp.getState();
      if (view !== "list" && view !== "detail") return; // the search is hidden there
      if (picking || document.querySelector("dialog[open]")) return;
      e.preventDefault(); // (or the field gets the "/")
      openSearch();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
/** The search closes in many ways (Cancel, Escape, the phone's Back, a category): the focus then goes to its button. */
function useFocusAfterSearch(searching: boolean) {
  const was = useRef(searching);
  useEffect(() => {
    if (was.current && !searching) focusNext("#sOpen");
    was.current = searching;
  }, [searching]);
}
/** The keyboard opens again over a search that has a text: its results come up above it, as they do while typing. */
function typeAgain() {
  const { q, setQ } = useApp.getState();
  if (q.trim() && !isWide()) setQ(q);
}
/** Beside the map, Enter and the arrow down lead from the field to the first card of the list. (From there the arrow keys
 *  go on: arrows.ts.) */
const toFirstCard = () => document.querySelector<HTMLElement>("#scroll .card[data-id]")?.focus();
/** Enter: beside the map to what was found, and without any one goes on typing. On a phone it closes the keyboard, and the
 *  map shows again above the results. */
function finishTyping(field: HTMLInputElement) {
  if (isWide()) return field.value.trim() ? toFirstCard() : undefined;
  field.blur();
  const { q, setSnap } = useApp.getState();
  if (q.trim()) setSnap(SNAP.half);
}

/** Open or close the filters. They are above the cards, so the list goes to its top. By keyboard the focus goes along. */
function toggleFilters(byKeyboard: boolean) {
  useApp.getState().toggleFilters();
  const s = useApp.getState();
  if (!s.filtersOpen || s.view !== "list") return;
  setTimeout(() => {
    const list = document.getElementById("scroll");
    if (list) list.scrollTop = 0;
    if (byKeyboard) document.querySelector<HTMLElement>("#fpanel button")?.focus();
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
  const filtered = useFiltered();
  const chips = useCategoryChips(filtered);
  // Over a form, the settings or the trip info a press here would lead away from what one is doing. (Hidden, not taken out:
  // the rows stay where they were pushed to.)
  const away = useApp((s) => s.view !== "list" && s.view !== "detail");
  const loaded = useApp((s) => s.loaded);
  useFocusAfterSearch(searching);
  useSlash();
  // (an open day shows in the row of days, and is left there)
  const filtersOn = filterCount({ ...filters, day: "" }) + hiding;
  const chip = ({ key, label, count, color, ink, dot, icon }: CategoryChip) => (
    <button
      key={key}
      className="chip"
      aria-pressed={cat === key}
      style={chipColors(color, ink)}
      onClick={(e) => chooseCategory(e, key)}
    >
      {dot && <i style={{ ["--c" as string]: color }} />}
      {icon && <Icon n={icon} size={16} solid={icon === "star"} />}
      {label}
      {cat === key && <span className="n"> {count}</span>}
    </button>
  );
  return (
    <div
      id="topBar"
      className={`top${searching ? " searching" : ""}${away ? " away" : ""}`}
      role="region"
      aria-label={t("Search, categories and filters")}
    >
      <div className="bar">
        <button className="sbtn" id="sOpen" {...named(t("Search places"))} aria-keyshortcuts="/" onClick={openSearch}>
          <Icon n="search" sw={2.2} />
          {/* (these two show on a large screen: styles/desktop.css) */}
          <span className="say">{t("Search places")}</span>
          <kbd aria-hidden="true">/</kbd>
        </button>
        <button
          className={`sbtn fbtn${filtersOn ? " on" : ""}`}
          id="fOpen"
          hidden={loaded && !filtered.all.length && !filtersOn && !filtersOpen}
          aria-expanded={filtersOpen}
          {...named(filtersOn ? t("Filters ({n} on)", { n: String(filtersOn) }) : t("Filters"))}
          aria-controls={filtersOpen ? "fpanel" : undefined}
          onClick={(e) => toggleFilters(e.detail === 0)}
          onKeyDown={(e) => {
            if (e.key !== "Escape" || !filtersOpen) return;
            e.preventDefault(); // (it closes one thing at a time: a search stays)
            useApp.setState({ filtersOpen: false });
          }}
        >
          <Icon n="filter" sw={2.2} />
          {filtersOn > 0 && <b className="fn">{filtersOn}</b>}
        </button>
        <label className="sbox">
          <Icon n="search" sw={2.2} />
          <input
            id="tq"
            type="search"
            placeholder={TRIP.city ? t("Search {city} places…", { city: tripCity() }) : t("Search places…")}
            autoComplete="off"
            aria-label={t("Search all places")}
            value={q}
            onFocus={typeAgain}
            onChange={(e) => useApp.getState().setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") closeSearch();
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault(); // (or the card that gets the focus is pressed with it)
                finishTyping(e.currentTarget);
              }
              if (e.key === "ArrowDown" && isWide()) {
                e.preventDefault(); // (or it also scrolls the list, and goes to the second card)
                toFirstCard();
              }
            }}
          />
          <button type="button" id="tqx" className="sx" onClick={closeSearch}>
            {t("Cancel")}
          </button>
        </label>
        <ChipRow id="chips" label={t("Filter places")}>
          {loaded && (
            <>
              {chips.special.filter(({ key, any }) => any || cat === key).map(chip)}
              <span className="chipsep" aria-hidden="true" />
              {chips.categories.map(chip)}
            </>
          )}
        </ChipRow>
      </div>
      {searching ? <SearchHelp q={q} /> : <NarrowDown filtered={filtered} />}
    </div>
  );
}

/** The second row: the open category's sub-categories, and the filters that are on, each with a press to remove it. */
function NarrowDown({ filtered }: { filtered: Filtered }) {
  const t = useT();
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const filters = useApp((s) => s.filters);
  const me = useMyId();
  useApp((s) => s.trip); // the quick filters are part of the trip's settings
  useRoster(); // and one of them holds a person's name
  const subs = useSubChips(filtered);
  const pills = activePills(t, filters, me);
  if (!subs && !pills.length) return null;
  return (
    <ChipRow id="subchips" label={t("Narrow down")} second>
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
      {pills.map(({ key, label, emoji, icon, off }, i) => (
        <button
          key={key}
          className="chip sm pill"
          data-filter={key}
          aria-label={t("Remove filter: {f}", { f: label })}
          onClick={() => {
            useApp.getState().setFilters(off);
            const next = pills[i + 1] ?? pills[i - 1];
            focusNext(`.pill[data-filter="${CSS.escape(next?.key ?? "")}"]`, "#fOpen");
          }}
        >
          {icon && <Icon n={icon} size={14} />}
          {emoji} {label} <Icon n="close" size={12} sw={3} />
        </button>
      ))}
    </ChipRow>
  );
}

/** The quick filters that are on. off: the change that removes this one. */
function activePills(t: ReturnType<typeof useT>, filters: Filters, me: string | null) {
  const pills: {
    key: string;
    label: string;
    emoji?: string;
    icon?: IconName;
    off: Record<string, string | boolean>;
  }[] = [];
  if (filters.who) {
    const label = filters.who === me ? t("For me") : t("For {name}", { name: nameOf(filters.who) || "?" });
    pills.push({ key: "who", label, off: { who: "" } });
  }
  if (filters[OPEN]) pills.push({ key: OPEN, label: t("Open now"), icon: "clock", off: { [OPEN]: false } });
  for (const quick of QUICK)
    if (filters[quick.key])
      pills.push({
        key: quick.key,
        label: quickLabel(quick),
        emoji: quick.emoji,
        icon: quick.icon,
        off: { [quick.key]: false },
      });
  return pills;
}
