// The list: its heading, meeting points, filters, the order, the cards, and the done places folded at its end.
import { Tripo } from "../Tripo";
import { Suspense, lazy, useEffect, useState, type KeyboardEvent } from "react";
import { useApp, prefs, filterCount, NO_FILTERS, type Sort } from "../../data/store";
import { pull } from "../../data/sync";
import { useVisible, type Row } from "../../lib/visible";
import { hasStart, origin } from "../../lib/places";
import { hhmm, liveMeets } from "../../lib/meets";
import { mayEdit, nameOf, useGroup, useMyId, useRoster } from "../../lib/roster";
import { tripTitle } from "../../lib/trip";
import { tn, useT, useLangKey } from "../../i18n";
import { when, type When } from "../home/when";
import { Checklist, useStarting, useUnfinished } from "../home/Checklist";
import { Card } from "./Card";
import { FilterPanel } from "./FilterPanel";
import { useFrom } from "./from";
import { listTitle } from "./title";
import { TripMenu } from "./TripMenu";

const Unfinished = lazy(() => import("../home/Unfinished"));

type Translate = ReturnType<typeof useT>;

/** Where the trip is in time: "In 12 days", "Day 3 of 6". Nothing once it is over, or without dates. */
function dayText(t: Translate, trip: When) {
  if (trip.kind === "now") return trip.of ? t("Day {n} of {total}", { n: trip.day, total: trip.of }) : t("Now");
  if (trip.kind === "soon") return trip.days === 1 ? t("Tomorrow") : tn(trip.days, "In {n} day", "In {n} days");
  return "";
}

/** The list's title, the day of the trip and how many places it shows. */
export function ListHead() {
  const t = useT();
  const { rows, query } = useVisible();
  const cat = useApp((s) => s.cat);
  const q = useApp((s) => s.q);
  const sub = useApp((s) => s.sub);
  const trip = useApp((s) => s.trip);
  const loaded = useApp((s) => s.loaded);
  const today = useApp((s) => s.today);
  const whole = cat === "all" && !q;
  const day = whole && today ? dayText(t, when(trip, today)) : "";
  const count =
    cat === "book" && !query.words.length
      ? `${tn(rows.filter(([, p]) => !p.booked).length, "{n} to book", "{n} to book")} · ${t("most urgent first")}`
      : tn(rows.length, "{n} place", "{n} places");
  return (
    <>
      <div className="headtext">
        <h2 id="listTitle" tabIndex={-1}>
          {whole ? tripTitle() : listTitle(t, q, cat, sub)}
        </h2>
        <span className="small">{[day, loaded && count].filter(Boolean).join(" · ")}</span>
      </div>
      <TripMenu />
    </>
  );
}

/** Active "meet here" pins, on top of the list: tap one to open it. */
function MeetBanner() {
  const all = useApp((s) => s.meets);
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(i);
  }, []);
  useRoster();
  const live = liveMeets(all);
  const t = useT();
  if (!live.length) return null;
  return (
    <div className="meetbar" role="region" aria-label={t("Where to meet")}>
      {live.map((m) => (
        <button key={m.id} className="meetrow" onClick={() => useApp.getState().openMeet(m.id)}>
          📍 <b>{nameOf(m.id)}</b> · {hhmm(m.at)}
          {m.note ? ` · ${m.note}` : ""}
        </button>
      ))}
    </div>
  );
}

/** Where the distances start, and whether the nearest place comes first. Nothing when there is no point to start from. */
function distanceText(t: Translate, { phone, stay }: ReturnType<typeof useFrom>, nearestFirst: boolean) {
  if (phone) return nearestFirst ? t("Nearest to you first") : t("Distances from you");
  if (!hasStart()) return "";
  if (stay) return nearestFirst ? t("Nearest first, from {stay}", { stay }) : t("Distances from {stay}", { stay });
  return nearestFirst ? t("Nearest first, from the centre") : t("Distances from the centre");
}

/** The order of the list, and where its distances start. */
function SortLine() {
  const t = useT();
  const from = useFrom();
  const group = useGroup();
  const chosen = useApp((s) => s.sort);
  const cat = useApp((s) => s.cat);
  const q = useApp((s) => s.q);
  const sort = chosen === "want" && !group ? "near" : chosen;
  const orders: [Sort, string, string][] = [
    ["near", "sortNear", t("Nearest")],
    ["rating", "sortBtn", t("Top rated")],
    ...(group ? [["want", "sortWant", t("Most wanted")] as [Sort, string, string]] : []),
  ];
  const choose = !q && cat !== "book"; // a search and "Book ahead" have an order of their own
  const arrows = (e: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const now = orders.findIndex(([key]) => key === sort);
    const [nextSort, nextId] = orders[(now + step + orders.length) % orders.length];
    prefs.sort(nextSort);
    document.getElementById(nextId)?.focus();
  };
  return (
    <div className="sortline">
      {choose && (
        <div className="sortrow" role="radiogroup" aria-label={t("Change order")} onKeyDown={arrows}>
          {orders.map(([key, id, label]) => (
            <button
              key={key}
              id={id}
              role="radio"
              aria-checked={sort === key}
              tabIndex={sort === key ? 0 : -1}
              onClick={() => prefs.sort(key)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <span className="small" id="distFrom">
        {[q && t("best match first"), distanceText(t, from, choose && sort === "near")].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}

/** Nothing to show: why, and what helps. */
function Empty() {
  const t = useT();
  const filters = useApp((s) => s.filters);
  const q = useApp((s) => s.q);
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const places = useApp((s) => s.places.size);
  const hidden = useApp((s) => s.hideDone || (s.hideClaude && s.assistant));
  const canEdit = useApp((s) => mayEdit(s.role));
  const filtered = filterCount(filters) > 0 || (hidden && places > 0);
  const unfiltered = { filters: NO_FILTERS, hideDone: false, hideClaude: false }; // (a search looks only at what the filters let through)
  const button = (label: string, state: Partial<ReturnType<typeof useApp.getState>>) => (
    <p>
      <button className="btn" onClick={() => useApp.setState(state)}>
        {label}
      </button>
    </p>
  );
  const why = () => {
    if (q)
      return (
        <>
          {t("Nothing matches “{q}”.", { q })}
          {filtered && button(t("Clear filters"), unfiltered)}
          {button(t("Clear the search"), { q: "", searching: false })}
        </>
      );
    if (filtered)
      return (
        <>
          {t("Nothing matches these filters.")}
          {button(t("Clear filters"), unfiltered)}
        </>
      );
    if (cat === "must") return t("The wishlist is empty. Open a place and tap the star.");
    if (cat === "book") return t("Nothing to book.");
    if (cat !== "all" || sub)
      return (
        <>
          {t("Nothing here yet.")}
          {button(t("Show all places"), { cat: "all", sub: "" })}
        </>
      );
    return canEdit ? t("No places here yet. Tap + to add one.") : t("No places here yet.");
  };
  return (
    <div className="empty" id="emptyList">
      <Tripo />
      {why()}
    </div>
  );
}

/** While the first places are on their way: the shape of the list, or why nothing comes. */
function Waiting() {
  const t = useT();
  const error = useApp((s) => s.error);
  if (error)
    return (
      <div className="empty" id="loadmsg" role="alert">
        <Tripo />
        <p>{error}</p>
        <button
          className="btn"
          onClick={() => {
            pull().catch(() => {});
          }}
        >
          {t("Try again")}
        </button>
      </div>
    );
  return (
    <div id="loadmsg" role="status">
      <span className="sr">{t("Loading places…")}</span>
      <div className="list" aria-hidden="true">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="card ghost">
            <span className="thumb" />
            <div>
              <i />
              <i />
              <i />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/** How the app works, until "Got it" is pressed. */
function Hint() {
  const t = useT();
  return (
    <div className="hint" id="hint">
      <b>{t("How it works")}</b>
      <br />
      {t(
        "Tap a pin or a place for photos, tips and directions. Drag this panel up or down. The buttons at the top search and filter.",
      )}
      <br />
      <button className="btn" id="hintx" onClick={prefs.hintOff}>
        {t("Got it")}
      </button>
    </div>
  );
}

/** The cards. */
export function ListBody() {
  const t = useT();
  const { rows, query } = useVisible();
  const q = useApp((s) => s.q);
  const cat = useApp((s) => s.cat);
  const filtersOpen = useApp((s) => s.filtersOpen);
  const doneOpen = useApp((s) => s.doneOpen);
  const hintOff = useApp((s) => s.hintOff);
  const loaded = useApp((s) => s.loaded);
  const anyPlace = useApp((s) => s.places.size > 0);
  const lang = useLangKey();
  const marks = useApp((s) => s.marks);
  const group = useGroup();
  const me = useMyId();
  const starting = useStarting();
  const unfinished = useUnfinished();
  const at = origin();
  const atKey = `${at.lat},${at.lng}`;
  const card = ([id, p]: Row) => {
    const who = group ? marks.get(id) : undefined;
    return (
      <Card
        key={id}
        id={id}
        p={p}
        q={query}
        bookMode={cat === "book"}
        wants={who?.length || 0}
        mine={!!me && !!who?.includes(me)}
        lang={lang}
        from={atKey}
      />
    );
  };
  // Done places wait at the end, folded; a search shows what it found, done or not.
  const fold = !q;
  const open = fold ? rows.filter(([, p]) => !p.done) : rows;
  const done = fold ? rows.filter(([, p]) => p.done) : [];
  return (
    <>
      <MeetBanner />
      {filtersOpen && <FilterPanel />}
      {!loaded ? (
        <Waiting />
      ) : (
        <>
          {rows.length > 0 && <SortLine />}
          {unfinished ? (
            <Suspense fallback={null}>
              <Unfinished />
            </Suspense>
          ) : (
            starting && <Checklist />
          )}
          {!hintOff && !starting && !unfinished && <Hint />}
          {!open.length && done.length > 0 && <p className="status">{t("Everything here is done.")}</p>}
          <div className="list">{open.map(card)}</div>
          {done.length > 0 && (
            <section className="donefold">
              <button
                type="button"
                id="doneFold"
                aria-expanded={doneOpen}
                onClick={() => useApp.setState({ doneOpen: !doneOpen })}
              >
                <span aria-hidden="true">{doneOpen ? "▾" : "▸"}</span> {t("Done ({n})", { n: done.length })}
              </button>
              {doneOpen && (
                <div className="list" id="doneList">
                  {done.map(card)}
                </div>
              )}
            </section>
          )}
          {!rows.length && !((starting || unfinished) && !anyPlace) && <Empty />}
        </>
      )}
    </>
  );
}
