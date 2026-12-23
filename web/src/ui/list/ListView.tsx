// The list: its heading, the meet banner, filters, sort and the cards.
import { Suspense, lazy, useEffect, useState } from "react";
import { useApp, prefs, fxCount, NO_FX } from "../../data/store";
import { useVisible, type Row } from "../../lib/visible";
import { quickLabel, origin } from "../../lib/places";
import { hhmm, liveMeets } from "../../lib/meets";
import { nameOf, useRoster } from "../../lib/roster";
import { tn, useT, useLangKey } from "../../i18n";
import { Checklist, useStarting, useUnfinished } from "../home/Checklist";
import { Icon } from "../icons";
import { Card } from "./Card";
import { FilterPanel, useQuick } from "./FilterPanel";
import { useFrom } from "./from";
import { listTitle } from "./title";

const Unfinished = lazy(() => import("../home/Unfinished"));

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

/** Active "meet here" pins, on top of the list: tap one to open it. */
function MeetBanner() {
  const all = useApp((s) => s.meets);
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(i); }, []);
  useRoster();
  const live = liveMeets(all);
  if (!live.length) return null;
  return (
    <div className="meetbar" role="region">
      {live.map((m) => <button key={m.id} className="meetrow" onClick={() => useApp.setState({ view: "meet", meetSel: m.id, snap: 2 })}>📍 <b>{nameOf(m.id)}</b> · {hhmm(m.at)}{m.note ? ` · ${m.note}` : ""}</button>)}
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
  const starting = useStarting(), unfinished = useUnfinished(), from = useFrom(), at = origin(), atKey = `${at.lat},${at.lng}`;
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
      {unfinished ? <Suspense fallback={null}><Unfinished /></Suspense> : starting && <Checklist />}
      {!hintOff && !starting && !unfinished && (
        <div className="hint" id="hint"><b>{t("How it works")}</b><br />{t("Tap a pin or a place to see photos, tips and directions. Drag this panel up or down. Use the buttons at the top to filter: ★ is our wishlist, 📅 needs booking. Changes show up on every phone instantly.")}
          <br /><button className="btn" id="hintx" style={{ marginTop: 8 }} onClick={prefs.hintOff}>{t("Got it")}</button></div>
      )}
      {!loaded && <div className="status" id="loadmsg">{error || t("Loading places…")}</div>}
      <div className="list">
        {rows.map(([id, p]: Row) => <Card key={id} id={id} p={p} q={query} bookMode={cat === "book"} lang={lang} from={atKey} />)}
        {!rows.length && loaded && <div className="empty">{fxCount(useApp.getState().fx) ? <>{t("Nothing matches these filters.")} <button className="linkbtn" onClick={() => useApp.setState({ fx: NO_FX })}>{t("Clear filters")}</button></> : q ? t("Nothing matches.") : t("No places here yet. Tap + to add one.")}</div>}
      </div>
    </>
  );
}
