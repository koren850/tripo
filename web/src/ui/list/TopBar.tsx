// The top bar: search, category chips, sub-category chips, filter pills and search ideas.
import { useMemo } from "react";
import { TRIP, tripCity } from "../../lib/trip";
import { useApp, fxCount, type Fx } from "../../data/store";
import { passFx } from "../../lib/visible";
import { parseQuery, score } from "../../lib/search";
import { nameOf, useMyId, useRoster } from "../../lib/roster";
import {
  byAssistant,
  QUICK,
  TRIP_IDEAS,
  quickLabel,
  catOf,
  isStay,
  SUBS,
  CATS,
  catName,
  col,
  type Place,
} from "../../lib/places";
import { tk, useT, useLangKey } from "../../i18n";
import { Icon } from "../icons";
import { chipColors } from "./colors";

/* ---------- top bar ---------- */
/** The search and the categories over the map. */
export function TopBar() {
  const t = useT();
  const places = useApp((s) => s.places);
  const cat = useApp((s) => s.cat);
  const searching = useApp((s) => s.searching);
  const q = useApp((s) => s.q);
  const lang = useLangKey();
  const sub = useApp((s) => s.sub);
  const fx = useApp((s) => s.fx);
  const hideDone = useApp((s) => s.hideDone);
  const me = useMyId();
  const trip = useApp((s) => s.trip);
  const assistant = useApp((s) => s.assistant);
  const filtersOpen = useApp((s) => s.filtersOpen && s.view === "list");
  const hiding = useApp((s) => +s.hideDone + +(s.hideClaude && s.assistant));
  useRoster();
  const chips = useMemo(() => {
    const all = [...places.values()].filter((p) => !isStay(p));
    const n = (f: (p: Place) => boolean) => all.filter(f).length;
    const special: [string, string, number, string | null, string, string?][] = [
      ["all", t("All"), all.length, null, "var(--accent)", "var(--accent-ink)"],
      ["must", "★ " + t("Wishlist"), n((p) => !!p.must), null, "var(--star)", "var(--bg)"],
      ["book", "📅 " + t("Book ahead"), n((p) => !!p.book && !p.booked), null, "var(--book)", "var(--bg)"],
      ["claude", "✨ " + t("Assistant’s picks"), assistant ? n(byAssistant) : 0, null, "var(--claude)", "var(--bg)"],
    ];
    const cats = Object.keys(CATS)
      .filter((c) => c !== "stay" && n((p) => catOf(p.cat) === c))
      .map(
        (c) =>
          [c, catName(c), n((p) => catOf(p.cat) === c), col(c), col(c)] as [string, string, number, string, string],
      );
    return { special, cats };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, lang, trip, assistant]);
  // sub-category chips for the open category, counted with the quick filters on
  const subs = useMemo(() => {
    if (!SUBS[cat]) return null;
    const inCat = [...places.values()].filter((p) => catOf(p.cat) === cat && passFx(p, fx) && !(hideDone && p.done));
    return {
      all: inCat.length,
      list: SUBS[cat]
        .map(([k, n]) => [k, t(n), inCat.filter((p) => p.sub === k).length] as [string, string, number])
        .filter(([, , c]) => c),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cat, fx, hideDone, lang]);
  const nfx = fxCount(fx) + hiding;
  const pills = activePills(t, fx, me);
  const chip = ([k, label, c, dot, cc, on]: [string, string, number, string | null, string, string?]) => (
    <button
      key={k}
      className="chip"
      aria-pressed={cat === k}
      style={chipColors(cc, on)}
      onClick={(e) => {
        useApp.getState().setCat(k);
        (e.currentTarget as HTMLElement).scrollIntoView({
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          inline: "center",
          block: "nearest",
        });
      }}
    >
      {dot && <i style={{ background: dot }} />}
      {label}
      {cat === k && <span className="n"> {c}</span>}
    </button>
  );
  return (
    <div className={`top${searching ? " searching" : ""}`}>
      <div className="bar">
        <button
          className="sbtn"
          id="sOpen"
          aria-label={t("Search places")}
          onClick={() => {
            useApp.setState({ searching: true });
            useApp.getState().setSnap(1);
            setTimeout(() => document.getElementById("tq")?.focus(), 0);
          }}
        >
          <Icon n="search" sw={2.2} />
        </button>
        <button
          className={`sbtn fbtn${nfx ? " on" : ""}`}
          id="fOpen"
          aria-expanded={filtersOpen}
          aria-label={nfx ? t("Filters ({n} on)", { n: String(nfx) }) : t("Filters")}
          onClick={() => {
            useApp.getState().toggleFilters();
            const s = useApp.getState();
            if (s.filtersOpen && s.view === "list")
              setTimeout(() => {
                const list = document.getElementById("scroll");
                if (list) list.scrollTop = 0;
              });
          }} /* the filters are above the cards */
        >
          <Icon n="filter" sw={2.2} />
          {nfx > 0 && <b className="fn">{nfx}</b>}
        </button>
        <div className="chips" id="chips" role="toolbar" aria-label={t("Filter places")}>
          {chips.special.filter(([k, , n]) => k === "all" || n > 0 || cat === k).map(chip)}
          <span className="chipsep" aria-hidden="true" />
          {chips.cats.map(chip)}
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
              if (e.key === "Escape") useApp.setState({ q: "", searching: false });
            }}
          />
          <button
            type="button"
            id="tqx"
            className="sx"
            aria-label={t("Close search")}
            onClick={() => useApp.setState({ q: "", searching: false })}
          >
            {t("Cancel")}
          </button>
        </label>
      </div>
      {searching ? (
        <SearchHelp q={q} />
      ) : (
        (subs || pills.length > 0) && (
          <div className="chips row2" id="subchips" role="toolbar" aria-label={t("Narrow down")}>
            {subs && (
              <button
                className="chip sm"
                aria-pressed={!sub}
                style={chipColors(col(cat))}
                onClick={() => sub && useApp.getState().setSub(sub)}
              >
                {t("All")} <span className="n">{subs.all}</span>
              </button>
            )}
            {subs?.list.map(([k, n, c]) => (
              <button
                key={k}
                className="chip sm"
                data-sub={k}
                aria-pressed={sub === k}
                style={chipColors(col(cat))}
                onClick={() => useApp.getState().setSub(k)}
              >
                {n} <span className="n">{c}</span>
              </button>
            ))}
            {subs && pills.length > 0 && <span className="chipsep" aria-hidden="true" />}
            {pills.map(([k, label, off]) => (
              <button
                key={k}
                className="chip sm pill"
                aria-label={t("Remove filter: {f}", { f: label })}
                onClick={() => useApp.getState().setFx(off)}
              >
                {label} ✕
              </button>
            ))}
          </div>
        )
      )}
    </div>
  );
}

/** Labels for the quick filters that are on (shown as removable pills over the map). */
function activePills(
  t: (s: string, v?: Record<string, string>) => string,
  f: Fx,
  me: string | null,
): [string, string, Record<string, string | boolean>][] {
  const out: [string, string, Record<string, string | boolean>][] = [];
  if (f.who)
    out.push(["who", f.who === me ? t("For me") : t("For {name}", { name: nameOf(f.who) || "?" }), { who: "" }]);
  for (const q of QUICK) if (f[q.k]) out.push([q.k, `${q.emoji} ${quickLabel(q)}`, { [q.k]: false }]);
  return out;
}

/* Ideas while the search box is empty (only those that find something in this trip); jump-to-category chips while typing. */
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
function SearchHelp({ q }: { q: string }) {
  const t = useT();
  const nq = q
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  const places = useApp((s) => s.places);
  const lang = useLangKey();
  const trip = useApp((s) => s.trip);
  const ideas = useMemo(
    () =>
      (TRIP_IDEAS ?? IDEAS).filter(([, w]) => {
        const qq = parseQuery(t(w));
        for (const p of places.values()) if (score(p, qq) > 0) return true;
        return false;
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places, lang, trip],
  );
  if (!nq)
    return ideas.length ? (
      <div className="chips row2" id="ideas" aria-label={t("Search ideas")}>
        {ideas.map(([e, w]) => (
          <button
            key={w}
            className="chip sm"
            onClick={() => {
              useApp.getState().setQ(t(w));
            }}
          >
            {e} {t(w)}
          </button>
        ))}
      </div>
    ) : null;
  const hits: [string, string, string][] = [];
  for (const c of Object.keys(SUBS)) {
    if (catName(c).toLowerCase().includes(nq)) hits.push([c, "", catName(c)]);
    for (const [k, n] of SUBS[c])
      if (
        t(n)
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .includes(nq) ||
        n.toLowerCase().includes(nq)
      )
        hits.push([c, k, `${t(n)} · ${catName(c)}`]);
  }
  if (!hits.length) return null;
  return (
    <div className="chips row2" id="jump" aria-label={t("Open a category")}>
      {hits.slice(0, 6).map(([c, k, label]) => (
        <button
          key={c + k}
          className="chip sm"
          style={{ ["--cc" as string]: col(c) }}
          onClick={() => useApp.getState().openCat(c, k)}
        >
          <i style={{ background: col(c) }} />
          {label} →
        </button>
      ))}
    </div>
  );
}
