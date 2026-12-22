// The main screens: top bar (search, categories, sub-categories, filter pills), the list with filters and sort, place
// cards, and a place's detail view.
import { Fragment, memo, useEffect, useMemo, useState } from "react";
import { TRIP, tripCity } from "../lib/trip";
import { useApp, prefs, fxCount, NO_FX, type Fx } from "../data/store";
import { db } from "../data/sync";
import { useVisible, passFx, type Row } from "../lib/visible";
import { matchedTags, parseQuery, score, type Query } from "../lib/search";
import { fieldsFor, fieldLabel, fieldText, stayDates } from "../lib/places";
import { CROWD, QUICK, TRIP_IDEAS, quickLabel, catOf, hasPos, SUBS, subName, forWho, vegOk, CATS, catName, col, dirUrl, far, gmapsUrl, isStay, niceDate, reelUrl, safeUrl, stayLabel, tagsOf, walk, walkTxt, HOME, PHONE, origin, type Place } from "../lib/places";
import { field, names, tk, tn, useT, locale, useLangKey } from "../i18n";
import { Icon } from "./icons";
import { goBack } from "../lib/nav";
import { locateTap, useLoc } from "../lib/locate";
import { BookBadge, CatDot, ClaudeBadge, Gallery, Photo } from "./bits";

export const listTitle = (t: (s: string, v?: Record<string, string>) => string, q: string, cat: string, sub = "") =>
  q ? t("Results for “{q}”", { q }) : sub && SUBS[cat] ? `${catName(cat)} · ${subName(cat, sub)}` : cat === "all" ? t("All places") : cat === "must" ? t("Our wishlist") : cat === "book" ? t("Book ahead")
    : cat === "claude" ? t("Claude picks") : CATS[cat] ? catName(cat) : t("Places");

/* ---------- top bar ---------- */
export function TopBar() {
  const t = useT();
  const places = useApp((s) => s.places), cat = useApp((s) => s.cat), searching = useApp((s) => s.searching), q = useApp((s) => s.q), lang = useLangKey();
  const sub = useApp((s) => s.sub), fx = useApp((s) => s.fx), hideDone = useApp((s) => s.hideDone), me = useApp((s) => s.me), trip = useApp((s) => s.trip);
  const chips = useMemo(() => {
    const all = [...places.values()].filter((p) => !isStay(p));
    const n = (f: (p: Place) => boolean) => all.filter(f).length;
    const special: [string, string, number, string | null, string][] = [
      ["all", t("All"), all.length, null, "var(--accent)"], ["must", "★ " + t("Wishlist"), n((p) => !!p.must), null, "#b7791f"],
      ["book", "📅 " + t("Book ahead"), n((p) => !!p.book && !p.booked), null, "#d9480f"], ["claude", "✨ " + t("Claude picks"), n((p) => p.by === "claude"), null, "#7a49c2"],
    ];
    const cats = Object.keys(CATS).filter((c) => c !== "stay" && n((p) => catOf(p.cat) === c)).map((c) => [c, catName(c), n((p) => catOf(p.cat) === c), col(c), col(c)] as [string, string, number, string, string]);
    return { special, cats };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, lang, trip]);
  // sub-category chips for the open category, counted with the quick filters on
  const subs = useMemo(() => {
    if (!SUBS[cat]) return null;
    const inCat = [...places.values()].filter((p) => catOf(p.cat) === cat && passFx(p, fx) && !(hideDone && p.done));
    return { all: inCat.length, list: SUBS[cat].map(([k, n]) => [k, t(n), inCat.filter((p) => p.sub === k).length] as [string, string, number]).filter(([, , c]) => c) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cat, fx, hideDone, lang]);
  const nfx = fxCount(fx);
  const pills = activePills(t, fx, me);
  const chip = ([k, label, c, dot, cc]: [string, string, number, string | null, string]) => (
    <button key={k} className="chip" aria-pressed={cat === k} style={{ ["--cc" as string]: cc }}
      onClick={(e) => { useApp.getState().setCat(k); (e.currentTarget as HTMLElement).scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); }}>
      {dot && <i style={{ background: dot }} />}{label}{cat === k && <span className="n"> {c}</span>}
    </button>
  );
  return (
    <div className={`top${searching ? " searching" : ""}`}>
      <div className="bar">
        <button className="sbtn" id="sOpen" aria-label={t("Search places")} onClick={() => { useApp.setState({ searching: true }); useApp.getState().setSnap(1); setTimeout(() => document.getElementById("tq")?.focus(), 0); }}>
          <Icon n="search" sw={2.2} />
        </button>
        <button className={`sbtn fbtn${nfx ? " on" : ""}`} id="fOpen" aria-expanded={useApp.getState().filtersOpen} aria-label={nfx ? t("Filters ({n} on)", { n: String(nfx) }) : t("Filters")}
          onClick={() => { const s = useApp.getState(); useApp.setState({ filtersOpen: !s.filtersOpen || s.view !== "list", view: "list", sel: null }); s.expand(1); }}>
          <Icon n="filter" sw={2.2} />{nfx > 0 && <b className="fn">{nfx}</b>}
        </button>
        <div className="chips" id="chips" role="toolbar" aria-label={t("Filter places")}>
          {chips.special.map(chip)}<span className="chipsep" aria-hidden="true" />{chips.cats.map(chip)}
        </div>
        <label className="sbox">
          <Icon n="search" sw={2.2} />
          <input id="tq" type="search" placeholder={TRIP.city ? t("Search {city} places…", { city: tripCity() }) : t("Search places…")} autoComplete="off" aria-label={t("Search all places")} value={q}
            onChange={(e) => useApp.getState().setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") useApp.setState({ q: "", searching: false }); }} />
          <button type="button" id="tqx" className="sx" aria-label={t("Close search")} onClick={() => useApp.setState({ q: "", searching: false })}>{t("Cancel")}</button>
        </label>
      </div>
      {searching ? <SearchHelp q={q} />
        : (subs || pills.length > 0) && (
          <div className="chips row2" id="subchips" role="toolbar" aria-label={t("Narrow down")}>
            {subs && <button className="chip sm" aria-pressed={!sub} style={{ ["--cc" as string]: col(cat) }} onClick={() => sub && useApp.getState().setSub(sub)}>{t("All")} <span className="n">{subs.all}</span></button>}
            {subs?.list.map(([k, n, c]) => <button key={k} className="chip sm" data-sub={k} aria-pressed={sub === k} style={{ ["--cc" as string]: col(cat) }} onClick={() => useApp.getState().setSub(k)}>{n} <span className="n">{c}</span></button>)}
            {subs && pills.length > 0 && <span className="chipsep" aria-hidden="true" />}
            {pills.map(([k, label, off]) => <button key={k} className="chip sm pill" aria-label={t("Remove filter: {f}", { f: label })} onClick={() => useApp.getState().setFx(off)}>{label} ✕</button>)}
          </div>
        )}
    </div>
  );
}

/** Labels for the quick filters that are on (shown as removable pills over the map). */
function activePills(t: (s: string, v?: Record<string, string>) => string, f: Fx, me: string | null): [string, string, Record<string, string | boolean>][] {
  const out: [string, string, Record<string, string | boolean>][] = [];
  if (f.who) out.push(["who", f.who === me ? t("For me") : t("For {name}", { name: f.who }), { who: "" }]);
  for (const q of QUICK) if (f[q.k]) out.push([q.k, `${q.emoji} ${quickLabel(q)}`, { [q.k]: false }]);
  return out;
}

/* Ideas while the search box is empty (only those that find something in this trip); jump-to-category chips while typing. */
const IDEAS: [string, string][] = [["☕", tk("coffee")], ["🍫", tk("hot chocolate")], ["🌇", tk("view")], ["🍺", tk("beer")], ["🥟", tk("local food")], ["🌱", tk("vegetarian")], ["☔", tk("rainy day")], ["🆓", tk("free")], ["📸", tk("photo")], ["🦆", tk("duck")], ["🍜", tk("ramen")]];
function SearchHelp({ q }: { q: string }) {
  const t = useT();
  const nq = q.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const places = useApp((s) => s.places), lang = useLangKey(), trip = useApp((s) => s.trip);
  const ideas = useMemo(() => (TRIP_IDEAS ?? IDEAS).filter(([, w]) => { const qq = parseQuery(t(w)); for (const p of places.values()) if (score(p, qq) > 0) return true; return false; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [places, lang, trip]);
  if (!nq) return ideas.length ? (
    <div className="chips row2" id="ideas" aria-label={t("Search ideas")}>
      {ideas.map(([e, w]) => <button key={w} className="chip sm" onClick={() => { useApp.getState().setQ(t(w)); }}>{e} {t(w)}</button>)}
    </div>
  ) : null;
  const hits: [string, string, string][] = [];
  for (const c of Object.keys(SUBS)) {
    if (catName(c).toLowerCase().includes(nq)) hits.push([c, "", catName(c)]);
    for (const [k, n] of SUBS[c]) if (t(n).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(nq) || n.toLowerCase().includes(nq)) hits.push([c, k, `${t(n)} · ${catName(c)}`]);
  }
  if (!hits.length) return null;
  return (
    <div className="chips row2" id="jump" aria-label={t("Open a category")}>
      {hits.slice(0, 6).map(([c, k, label]) => <button key={c + k} className="chip sm" style={{ ["--cc" as string]: col(c) }} onClick={() => {
        const s = useApp.getState(); useApp.setState({ q: "", searching: false }); if (s.cat !== c) s.setCat(c); if (k) useApp.getState().setSub(k);
      }}><i style={{ background: col(c) }} />{label} →</button>)}
    </div>
  );
}

/** The quick filters this trip has places for (an active one always stays, so it can be turned off). */
function useQuick() {
  const places = useApp((s) => s.places), fx = useApp((s) => s.fx), trip = useApp((s) => s.trip);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => QUICK.filter((q) => fx[q.k] || [...places.values()].some((p) => q.test(p))), [places, fx, trip]);
}

/** The filter panel at the top of the list. */
function FilterPanel() {
  const t = useT();
  const fx = useApp((s) => s.fx), places = useApp((s) => s.places), me = useApp((s) => s.me), hideDone = useApp((s) => s.hideDone), hideClaude = useApp((s) => s.hideClaude), cat = useApp((s) => s.cat);
  const people = useMemo(() => { const s = new Set<string>(); for (const p of places.values()) forWho(p).forEach((n) => s.add(n)); const l = [...s].sort(); return me && l.includes(me) ? [me, ...l.filter((n) => n !== me)] : l; }, [places, me]);
  const set = useApp.getState().setFx;
  const tog = (k: string, label: string) => <button className="chip sm" aria-pressed={!!fx[k]} onClick={() => set({ [k]: !fx[k] } )}>{label}</button>;
  return (
    <div className="fpanel" id="fpanel">
      {people.length > 0 && <div className="fgroup"><span className="flabel">{t("Good for")}</span>
        {people.map((n) => <button key={n} className="chip sm" aria-pressed={fx.who === n} onClick={() => set({ who: fx.who === n ? "" : n })}>{n === me ? t("Me") : n}</button>)}</div>}
      <div className="fgroup"><span className="flabel">{t("Only")}</span>
        {useQuick().map((q) => <Fragment key={q.k}>{tog(q.k, `${q.emoji} ${quickLabel(q)}`)}</Fragment>)}</div>
      <div className="fgroup"><span className="flabel">{t("Hide")}</span>
        <button className="chip sm" id="hideDone" aria-pressed={hideDone} onClick={() => useApp.setState({ hideDone: !hideDone })}>✓ {t("Hide done")}</button>
        {cat !== "claude" && <button className="chip sm" id="hideClaude" aria-pressed={hideClaude} onClick={() => prefs.hideClaude(!hideClaude)}>✨ {t("Claude picks")}</button>}
        {fxCount(fx) > 0 && <button className="linkbtn" onClick={() => useApp.setState({ fx: NO_FX })}>{t("Clear filters")}</button>}
      </div>
    </div>
  );
}

export function Fab() {
  const t = useT();
  const canEdit = useApp((s) => s.role !== "viewer"), homeId = useApp((s) => s.homeId), owner = useApp((s) => s.role === "owner"), sec = useApp((s) => s.secUnseen);
  const loc = useLoc((s) => s.mode);
  return (
    <div className="fab">
      <button className={`iconbtn loc ${loc}`} id="locBtn" aria-pressed={loc !== "off"}
        aria-label={loc === "off" ? t("Show where I am now") : t("Centre on me · tap again to turn off")} onClick={locateTap}><Icon n="locate" /></button>
      <button className="iconbtn" id="homeBtn" aria-label={t("Show where I stay")} onClick={() => {
        const s = useApp.getState();
        if (homeId && s.places.has(homeId)) s.openDetail(homeId); else dispatchEvent(new Event("pt:home"));
      }}><Icon n="home" /></button>
      <button className="iconbtn" id="meetBtn" aria-label={t("Meet here: share a pin for everyone")} onClick={() => useApp.setState({ view: "meet", meetSel: null, sel: null, snap: 2 })}><Icon n="pin" /></button>
      <button className="iconbtn" id="tripBtn2" aria-label={t("Trip info: flights, stays, to-dos")} onClick={() => useApp.getState().setView("trip")}><Icon n="bag" /></button>
      {/* Activity: admins have it inside Admin (History tab), so they get one button, not two. */}
      {!owner && <button className="iconbtn" id="actBtn" aria-label={t("Activity: who changed what")} onClick={() => useApp.getState().setView("activity")}><Icon n="clock" /></button>}
      {owner && <button className="iconbtn" id="adminBtn" aria-label={sec ? t("Admin: {n} refused sign-ins to check", { n: String(sec) }) : t("Admin: people, devices, history, settings")}
        onClick={() => { if (sec) { useApp.setState({ actKind: "access" }); useApp.getState().openAdmin("history"); } else useApp.getState().openAdmin(); }}><Icon n="gear" />{sec > 0 && <b className="secbadge">{sec}</b>}</button>}
      {canEdit && <button className="iconbtn add" id="addBtn" aria-label={t("Add a place")} onClick={() => useApp.getState().openForm(null)}><Icon n="plus" sw={2.4} /></button>}
    </div>
  );
}

/* ---------- list ---------- */
// `lang` and `from` are props so a memoized card re-renders when the language or the point distances start from changes.
const fmtN = (n: number) => n >= 10000 ? Math.round(n / 1000) + "k" : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
/** ★ 4.6 on cards. */
export const Stars = ({ p }: { p: Place }) => typeof p.rating === "number" ? <span className="stars" title={p.ratingSrc || ""}>★ {p.rating.toFixed(1)}</span> : null;
export const CrowdDot = ({ p }: { p: Place }) => { const t = useT(); const c = p.crowd && CROWD[p.crowd]; return c ? <span className="crowd"><i style={{ background: c[1] }} />{t(c[0])}</span> : null; };
/** The rating and crowd block on a place's page. */
/** The trip's own fields of a place (distance, ascent, difficulty…): on the card the first three values, on the page all. */
function Facts({ p, short }: { p: Place; short?: boolean }) {
  const t = useT(); useLangKey();
  const fs = fieldsFor(p.cat).map((f) => [f.key, fieldLabel(f), fieldText(f, p.extra?.[f.key])] as const).filter(([, , v]) => v);
  const dates = isStay(p) ? stayDates(p) : "";
  if (dates) fs.unshift(["_dates", t("Dates"), dates]);
  if (!fs.length) return null;
  if (short) return <div className="facts small">{fs.slice(0, 3).map(([, , v]) => v).join(" · ")}</div>;
  return <dl className="factlist">{fs.map(([k, l, v]) => <div key={k}><dt>{l}</dt><dd>{v}</dd></div>)}</dl>;
}
function RatingCrowd({ p }: { p: Place }) {
  const t = useT();
  const c = p.crowd && CROWD[p.crowd];
  if (typeof p.rating !== "number" && !c) return null;
  const full = typeof p.rating === "number" ? Math.round(p.rating * 2) / 2 : 0;
  return (
    <div className="rc" id="rc">
      {typeof p.rating === "number" && (
        <div className="rcrow"><span className="starsbig" aria-label={t("{r} out of 5 stars", { r: p.rating.toFixed(1) })}>
          {[1, 2, 3, 4, 5].map((i) => <span key={i} className={full >= i ? "on" : full >= i - 0.5 ? "half" : ""}>★</span>)}</span>
          <b>{p.rating.toFixed(1)}</b><span className="small">{p.ratingCount ? t("{n} reviews", { n: fmtN(p.ratingCount) }) : ""}{p.ratingSrc ? ` · ${p.ratingSrc}` : ""}</span></div>
      )}
      {c && (
        <div className="rcrow"><span className="crowdlvl" style={{ ["--cl" as string]: c[1] }}>{[1, 2, 3, 4].map((i) => <i key={i} className={i <= ["quiet", "moderate", "busy", "packed"].indexOf(p.crowd!) + 1 ? "on" : ""} />)}</span>
          <b>{t(c[0])}</b><span className="small est">{t("Estimate for the trip dates")}</span>{p.crowdTimes && <span className="small">{field(p, "crowdTimes")}</span>}</div>
      )}
    </div>
  );
}

export const VegBadge = ({ p }: { p: Place }) => {
  const t = useT();
  return p.veg === "great" ? <span className="badge b-veg">🌱 {t("Vegetarian")}</span> : p.veg === "ok" && ["food", "drinks"].includes(p.cat) ? <span className="badge b-veg">🌱 {t("Veg options")}</span> : null;
};
const Card = memo(function Card({ id, p, q, bookMode }: { id: string; p: Place; q: Query; bookMode: boolean; lang: string; from: string }) {
  const t = useT();
  const w = walkTxt(walk(p));
  return (
    <button className={`card${p.done ? " done" : ""}`} data-id={id} onClick={() => useApp.getState().openDetail(id)}>
      <Photo p={p} cls="thumb" small />
      <div style={{ minWidth: 0 }}>
        <h3>{field(p, "name")}</h3>
        {p.short && <div className="short">{field(p, "short")}</div>}
        <div className="meta"><CatDot c={p.cat} />{p.sub && <span className="subl">{subName(p.cat, p.sub)}</span>}{w && <span>{w}</span>}</div>
        <div className="meta" style={{ marginTop: 3 }}>
          <Stars p={p} /><CrowdDot p={p} />
          <VegBadge p={p} />
          {p.must && <span className="badge b-must">★ {t("Wishlist")}</span>}
          {p.done && <span className="badge b-done">✓ {t("Done")}</span>}
          {p.status === "check" && <span className="badge b-check">{t("Double-check")}</span>}
          {p.status === "closed" && <span className="badge b-check">{t("Closed")}</span>}
          <BookBadge p={p} /><ClaudeBadge p={p} />
          {matchedTags(p, q).map((tg) => <span key={tg} className="tagm">{tg}</span>)}
        </div>
        {bookMode && p.bookHow && !p.booked ? <div className="line2">{field(p, "bookHow")}</div> : !p.short && <div className="line2">{field(p, "about")}</div>}
        <Facts p={p} short />
      </div>
    </button>
  );
});

export function ListHead() {
  const t = useT();
  const { rows, query } = useVisible();
  const cat = useApp((s) => s.cat), q = useApp((s) => s.q), sub = useApp((s) => s.sub), sortBy = useApp((s) => s.sort);
  const sort = q ? t("best match first") : sortBy === "rating" ? t("top rated first") : t("nearest first");
  return (
    <>
      <h2>{listTitle(t, q, cat, sub)}</h2>
      <span className="small">{cat === "book" && !query.words.length ? `${tn(rows.filter(([, p]) => !p.booked).length, "{n} to book", "{n} to book")} · ${t("most urgent first")}`
        : `${rows.length} · ${sort}`}</span>
    </>
  );
}

/** Where the distances on screen start: the phone, the viewer's stay, or (no stay yet) the trip centre. */
function useFrom() {
  const me = useApp((s) => s.me), places = useApp((s) => s.places);
  useLoc((s) => s.from); // re-render when the phone's position starts, moves or stops counting
  const home = HOME.id ? places.get(HOME.id) : undefined;
  return { phone: !!PHONE.at, stay: home ? stayLabel(home, me, true) : "" };
}

const fromText = (t: (s: string, v?: Record<string, string>) => string, walk: string, from: { phone: boolean; stay: string }) =>
  from.phone ? t("{walk} from you", { walk }) : from.stay ? t("{walk} from {stay}", { walk, stay: from.stay }) : t("{walk} from the centre", { walk });

/** Active "meet here" pins, on top of the list: tap one to open it. */
function MeetBanner() {
  const all = useApp((s) => s.meets);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(i); }, []);
  const live = all.filter((m) => m.until > Date.now()).sort((a, b) => b.at - a.at);
  if (!live.length) return null;
  const time = (ms: number) => new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", timeZone: TRIP.tz }).format(new Date(ms));
  return (
    <div className="meetbar" role="region">
      {live.map((m) => <button key={m.id} className="meetrow" onClick={() => useApp.setState({ view: "meet", meetSel: m.id, snap: 2 })}>📍 <b>{m.by}</b> · {time(m.at)}{m.note ? ` · ${m.note}` : ""}</button>)}
    </div>
  );
}

export function ListBody() {
  const t = useT();
  const { rows, query } = useVisible();
  const q = useApp((s) => s.q), cat = useApp((s) => s.cat), filtersOpen = useApp((s) => s.filtersOpen);
  const nOn = useApp((s) => fxCount(s.fx) + +s.hideDone + +s.hideClaude), sortBy = useApp((s) => s.sort);
  const quick = useQuick(), quickSummary = [t("who it’s for"), ...quick.map((q) => quickLabel(q).toLowerCase())].join(", ");
  const hintOff = useApp((s) => s.hintOff), loaded = useApp((s) => s.loaded), error = useApp((s) => s.error), lang = useLangKey();
  const from = useFrom(), at = origin(), atKey = `${at.lat},${at.lng}`;
  return (
    <>
      <MeetBanner />
      <input className="search" id="q" type="search" placeholder={t("Search all: name, food, area, tips…")} value={q} aria-label={t("Search places")} onChange={(e) => useApp.getState().setQ(e.target.value)} />
      <button className={`fsum${filtersOpen ? " open" : ""}`} id="fToggle" aria-expanded={filtersOpen} onClick={() => useApp.setState({ filtersOpen: !filtersOpen })}>
        <Icon n="filter" size={16} /> {t("Filters")}{nOn > 0 && <b className="fn">{nOn}</b>}<span className="small">{filtersOpen ? "" : quickSummary}</span><span className="chev">{filtersOpen ? "▴" : "▾"}</span>
      </button>
      {filtersOpen && <FilterPanel />}
      <div className="sortline">
        {!q && cat !== "book" && <div className="sortrow" role="radiogroup" aria-label={t("Change order")}>
          <button id="sortNear" role="radio" aria-checked={sortBy === "near"} onClick={() => prefs.sort("near")}>📍 {t("Nearest")}</button>
          <button id="sortBtn" role="radio" aria-checked={sortBy === "rating"} onClick={() => prefs.sort("rating")}>★ {t("Top rated")}</button>
        </div>}
        {rows.length > 0 && <span className="small" id="distFrom">{from.phone ? t("Distances from you") : from.stay ? t("Distances from {stay}", { stay: from.stay }) : t("Distances from the centre")}</span>}
      </div>
      {!hintOff && (
        <div className="hint" id="hint"><b>{t("How it works")}</b><br />{t("Tap a pin or a place to see photos, tips and directions. Drag this panel up or down. Use the buttons at the top to filter: ★ is our wishlist, 📅 needs booking. Changes show up on every phone instantly.")}
          <br /><button className="btn" id="hintx" style={{ height: 32, marginTop: 8 }} onClick={prefs.hintOff}>{t("Got it")}</button></div>
      )}
      {!loaded && <div className="status" id="loadmsg">{error || t("Loading places…")}</div>}
      <div className="list">
        {rows.map(([id, p]: Row) => <Card key={id} id={id} p={p} q={query} bookMode={cat === "book"} lang={lang} from={atKey} />)}
        {!rows.length && loaded && <div className="empty">{fxCount(useApp.getState().fx) ? <>{t("Nothing matches these filters.")} <button className="linkbtn" onClick={() => useApp.setState({ fx: NO_FX })}>{t("Clear filters")}</button></> : q ? t("Nothing matches.") : t("No places here yet. Tap + to add one.")}</div>}
      </div>
    </>
  );
}

/* ---------- detail ---------- */
export function BackBtn({ label, onClick }: { label: string; onClick?: () => void }) {
  return <button className="back" id="back" onClick={onClick || goBack}><Icon n="back" size={18} /> {label}</button>;
}

export function DetailHead() {
  const t = useT();
  const q = useApp((s) => s.q), cat = useApp((s) => s.cat), sub = useApp((s) => s.sub);
  return <BackBtn label={listTitle(t, q, cat, sub)} />;
}

function Address({ p }: { p: Place }) {
  const t = useT();
  if (!p.address) return null;
  return (
    <div className="block"><h4>{t("Address")}</h4>
      <div className="addr"><span>{p.address}</span>
        <button className="btn" id="cpAddr" style={{ height: 32, padding: "0 10px" }} aria-label={t("Copy address")}
          onClick={async () => { try { await navigator.clipboard.writeText(p.address!); useApp.getState().toast(t("Address copied")); } catch { useApp.getState().toast(p.address!); } }}><Icon n="copy" size={16} /></button>
      </div>
    </div>
  );
}
function EditRow({ id, p, canEdit }: { id: string; p: Place; canEdit: boolean }) {
  const t = useT();
  const owner = useApp((s) => s.role === "owner");
  const [sure, setSure] = useState(false);
  const del = () => {
    const name = field(p, "name");
    db.deletePlace(id);
    useApp.setState({ view: "list", sel: null });
    useApp.getState().toast(t("Deleted {name}. Bring it back from Activity.", { name }));
  };
  return (
    <>
      <div className="row" style={{ marginTop: 16 }}>
        {canEdit && <button className="btn" id="edit" onClick={() => useApp.getState().openForm(id)}><Icon n="edit" size={16} /> {t("Edit")}</button>}
        <button className="btn" id="hist" onClick={() => useApp.getState().openHistory(id)}><Icon n="clock" size={16} /> {t("History")}</button>
        {owner && (sure
          ? <><button className="btn danger" id="delYes" onClick={del}>{t("Delete {name}?", { name: field(p, "name") })}</button><button className="btn" onClick={() => setSure(false)}>{t("Keep")}</button></>
          : <button className="btn danger" id="del" aria-label={t("Delete")} onClick={() => setSure(true)}><Icon n="trash" size={16} /></button>)}
      </div>
      {p.updatedAt && <p className="small">{p.updatedBy && !String(p.updatedBy).startsWith("u_")
        ? t("Last edited {when} by {who}", { when: new Date(p.updatedAt).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TRIP.tz }), who: String(p.updatedBy) })
        : t("Last edited {when}", { when: new Date(p.updatedAt).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TRIP.tz }) })}</p>}
    </>
  );
}

/** A stay (where someone sleeps): no wishlist or "done", but who stays there, dates and practical info. */
function StayBody({ id, p, canEdit }: { id: string; p: Place; canEdit: boolean }) {
  const t = useT();
  const me = useApp((s) => s.me), homeId = useApp((s) => s.homeId), from = useFrom();
  const guests = Array.isArray(p.guests) ? p.guests : [];
  const w = from.phone || id !== homeId ? walkTxt(walk(p)) : "";
  return (
    <>
      <Photo p={p} cls="hero" />
      <h2 className="dtitle">{stayLabel(p, me)}</h2>
      <div className="meta"><CatDot c="stay" />{id === homeId && <span className="badge b-done">{t("Where you stay")}</span>}{w && <span>{fromText(t, w, from)}</span>}</div>
      <div className="staybox">
        {field(p, "name") !== stayLabel(p, me) && <p><b>{field(p, "name")}</b></p>}
        <p>{guests.length ? t("Staying here: {names}", { names: names(guests) }) : t("No one is linked to this stay yet.")}</p>
        {p.hours && <p>{field(p, "hours")}</p>}
      </div>
      <Facts p={p} />
      <div className="actions">
        {hasPos(p) && <a className="act primary" href={dirUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="nav" />{t("Directions")}</a>}
        <a className="act" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="map" />Google Maps</a>
      </div>
      {p.about && <div className="block"><p>{field(p, "about")}</p></div>}
      {p.tips && <div className="block"><h4>{t("Good to know")}</h4><p>{field(p, "tips")}</p></div>}
      <Address p={p} />
      {p.notes && <div className="block"><h4>{t("Our notes")}</h4><p>{field(p, "notes")}</p></div>}
      <EditRow id={id} p={p} canEdit={canEdit} />
    </>
  );
}

export function DetailBody() {
  const t = useT();
  const id = useApp((s) => s.sel)!, p = useApp((s) => s.places.get(s.sel || "")), canEdit = useApp((s) => s.role !== "viewer");
  // The distance line names where it starts ("5 min walk from our Airbnb", or "from you").
  const from = useFrom();
  if (!p) return <div className="empty">{t("This place was removed.")}</div>;
  if (isStay(p)) return <StayBody id={id} p={p} canEdit={canEdit} />;
  const w = walkTxt(walk(p));
  const set = (f: Record<string, unknown>) => db.patchPlace(id, f);
  const srcs = (p.sources || []).filter((x) => safeUrl(x?.url));
  const bookUrl = safeUrl(p.bookUrl);
  const conf = p.confidence === "high" ? t("High confidence") : p.confidence === "low" ? t("Low confidence") : t("Medium confidence");
  return (
    <>
      <Gallery key={id} p={p} />
      <h2 className="dtitle">{field(p, "name")}</h2>
      {p.short && <p className="dshort">{field(p, "short")}</p>}
      <div className="meta"><CatDot c={p.cat} />{p.sub && <span className="subl">{subName(p.cat, p.sub)}</span>}{w && <span>{fromText(t, w, from)}</span>}</div>
      <div className="meta" style={{ marginTop: 6 }}>
        <VegBadge p={p} />{forWho(p).length > 0 && <span className="badge b-for">{t("Good for {names}", { names: names(forWho(p)) })}</span>}
        {p.must && <span className="badge b-must">★ {t("Wishlist")}</span>}<BookBadge p={p} /><ClaudeBadge p={p} />{p.done && <span className="badge b-done">✓ {t("Done")}</span>}
      </div>
      {p.status === "check" || p.status === "closed"
        ? <div className="note"><b>{p.status === "closed" ? t("Closed") : t("Check before you go")}:</b> {field(p, "note") || t("I couldn’t fully confirm this place.")}</div>
        : p.verified ? <div className="okline">✓ {t("Address and hours checked {date}", { date: niceDate(p.verified) })}{p.note ? ` · ${field(p, "note")}` : ""}</div> : null}
      <RatingCrowd p={p} />
      <Facts p={p} />
      <div className="actions">
        {hasPos(p) && <a className="act primary" href={dirUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="nav" />{far(p) || TRIP.travel === "drive" ? t("Directions") : t("Walk here")}</a>}
        <a className="act" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="map" />Google Maps</a>
        {canEdit && <button className={`act${p.done ? " on" : ""}`} id="tDone" onClick={() => set({ done: !p.done })}><Icon n="check" />{p.done ? t("Done") : t("Mark done")}</button>}
        {canEdit && <button className={`act${p.must ? " on" : ""}`} id="tMust" onClick={() => set({ must: !p.must })}><Icon n="star" />{p.must ? t("On wishlist") : t("Wishlist")}</button>}
      </div>
      {p.veg && p.veg !== "great" && ["food", "drinks", "sweets"].includes(p.cat) && (p.veg === "ok" ? !!p.vegDish : true) && (
        <div className={`vegline v-${p.veg}`}>🌱 {p.veg === "ok" ? t("Vegetarian pick: {dish}", { dish: field(p, "vegDish") }) : p.veg === "limited" ? (p.vegDish ? t("Little for vegetarians: {dish}", { dish: field(p, "vegDish") }) : t("Little for vegetarians")) : t("Not for vegetarians (almost all meat)")}</div>)}
      {p.by === "claude" && <div className="claudebox"><h4>✨ {t("Claude pick")}</h4>{p.why && <p>{field(p, "why")}</p>}{p.whyFrom && <p className="small">{t("Found via: {src}", { src: field(p, "whyFrom") })}</p>}</div>}
      {p.book && (
        <div className={`bookbox${p.booked ? " ok" : ""}`}>
          <h4>{p.booked ? "✓ " + t("Booked") : "📅 " + t("Book before we go")}</h4>{p.bookHow && <p>{field(p, "bookHow")}</p>}
          <div className="row">
            {bookUrl && <a className="btn" href={bookUrl} target="_blank" rel="noopener noreferrer">{t("Book online")} ↗</a>}
            {canEdit && <button className={`btn${p.booked ? "" : " primary"}`} id="tBooked" onClick={() => set({ booked: !p.booked })}>{p.booked ? t("Undo booked") : t("Mark as booked")}</button>}
          </div>
        </div>
      )}
      {p.about && <div className="block"><p>{field(p, "about")}</p></div>}
      {tagsOf(p).length > 0 && (
        <div className="tags" aria-label={t("Keywords")}>
          {tagsOf(p).map((tg) => <button key={tg} type="button" className="tag" onClick={() => { useApp.setState({ searching: true }); useApp.getState().setQ(tg); }}>{tg}</button>)}
        </div>
      )}
      {p.confidence && (
        <div className="block"><h4>{t("How sure are we")}</h4>
          <p><span className={`badge ${p.confidence === "high" ? "b-done" : p.confidence === "low" ? "b-check" : "b-book"}`}>{conf}</span>
            {srcs.length > 0 && ` · ${tn(srcs.length, "from {n} source", "from {n} sources")}`}</p>
          {srcs.length > 0 && <details className="srcs"><summary>{t("Where this info comes from")}</summary>{srcs.map((x, i) => <a key={i} className="srclink" href={safeUrl(x.url)} target="_blank" rel="noopener noreferrer">{x.title || x.url} ↗</a>)}</details>}
        </div>
      )}
      {p.hours && <div className="block"><h4>{t("Hours")}</h4><p>{field(p, "hours")}</p></div>}
      {p.tips && <div className="block"><h4>{t("Tips")}</h4><p>{field(p, "tips")}</p></div>}
      <Address p={p} />
      {p.notes && <div className="block"><h4>{t("Our notes")}</h4><p>{field(p, "notes")}</p></div>}
      {(p.reels || []).length > 0 && <div className="block"><h4>{t("Links")}</h4><div className="reels">{p.reels!.map((r, i) => <a key={r} href={reelUrl(r)} target="_blank" rel="noopener noreferrer">Instagram {i + 1} ↗</a>)}</div></div>}
      <EditRow id={id} p={p} canEdit={canEdit} />
    </>
  );
}
