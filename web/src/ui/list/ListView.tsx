// The list: its heading, meeting points, filters, the days of the plan, the order, the cards, and the done places folded at its end. While
// something is searched for, only the heading, the results and their order.
import { Tripo } from "../Tripo";
import { Suspense, lazy, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { HERE } from "../../data/here";
import { useApp, prefs, filterCount, NO_FILTERS, type Sort } from "../../data/store";
import { pull, refresh } from "../../data/sync";
import { inParts, useIsOver, useOrders, useSort, useVisible, type Row } from "../../lib/visible";
import { isDate, shortDay } from "../../lib/days";
import { focusNext } from "../../lib/focus";
import { slideFrom } from "../../lib/motion";
import { isUnseen } from "../../lib/news";
import { useOnTheWay } from "../../lib/now";
import { useWide } from "../../lib/layout";
import { hasStart, origin, plannedFor } from "../../lib/places";
import { liveMeets } from "../../lib/meets";
import { nameOf, useGroup, useMayEdit, useMyId, useRoster, useVisiting } from "../../lib/roster";
import { WhatIMay } from "../people/Rights";
import { PasskeyCard } from "../people/Passkeys";
import { Visiting } from "../people/Visiting";
import { tripTitle } from "../../lib/trip";
import { names, tn, useT, useLangKey } from "../../i18n";
import { when, type When } from "../home/when";
import { Checklist, useStarting, useUnfinished } from "../home/Checklist";
import { MeetRow } from "../MeetRow";
import { Icon } from "../icons";
import { Card } from "./Card";
import { Cards } from "./Cards";
import { DayRow, DayStay } from "./DayRow";
import { FillDay } from "./FillDay";
import { FilterPanel } from "./FilterPanel";
import { useFrom } from "./from";
import { showOpen, useAsksForOpen } from "./SearchHelp";
import { listTitle } from "./title";
import { TripMenu } from "./TripMenu";

const Unfinished = lazy(() => import("../home/Unfinished"));

type Translate = ReturnType<typeof useT>;

/** Where the trip is in time: "In 12 days", "Day 3 of 6". Nothing without dates, or for a day after it. */
function dayText(t: Translate, trip: When) {
  if (trip.kind === "now") return trip.of ? t("Day {n} of {total}", { n: trip.day, total: trip.of }) : t("Now");
  if (trip.kind === "soon") return trip.days === 1 ? t("Tomorrow") : tn(trip.days, "In {n} day", "In {n} days");
  return "";
}
/** "Ended 11 Dec": the trip is over. */
function endText(t: Translate, { start, end }: { start?: string; end?: string }, today: string) {
  const last = isDate(end) ? end : start;
  return isDate(last) && last < today ? t("Ended {date}", { date: shortDay(last, today) }) : "";
}

/** The list's title, the day of the trip and how many places it shows. */
export function ListHead() {
  const t = useT();
  const { rows, query, others } = useVisible();
  const cat = useApp((s) => s.cat);
  const q = useApp((s) => s.q);
  const sub = useApp((s) => s.sub);
  const trip = useApp((s) => s.trip);
  const loaded = useApp((s) => s.loaded);
  const today = useApp((s) => s.today);
  const chosen = useApp((s) => (s.q ? "" : s.filters.day)); // (a search looks at all days)
  const whole = cat === "all" && !q;
  // Under the trip's name: where today is in it. Under an open day: which of the trip's it is, and nothing for one before or
  // after it ("In 6 days" counts from today). Under a category: which day is open.
  const place = when(trip, chosen || today || undefined);
  const inTime = chosen
    ? place.kind === "now" && dayText(t, place)
    : !!today && (dayText(t, place) || endText(t, trip, today));
  const whichDay = whole ? inTime : chosen && plannedFor({ day: chosen });
  // On a phone the open filters take all the room below: that they hide everything has to be said up here.
  const wide = useWide();
  const filtered = useIsFiltered();
  const panelOpen = useApp((s) => s.filtersOpen);
  const nothing = loaded && !rows.length && filtered && panelOpen && !q && !wide;
  const isEmpty = whole && !rows.length && !filtered; // (the list says what there is instead)
  const count =
    cat === "book" && !query.words.length
      ? `${tn(rows.filter(([, p]) => !p.booked).length, "{n} to book", "{n} to book")}${chosen ? "" : ` · ${t("most urgent first")}`}`
      : tn(rows.length, "{n} place", "{n} places");
  return (
    <>
      <div className="headtext">
        <h2 id="listTitle" tabIndex={-1}>
          {whole && !chosen ? tripTitle() : listTitle(t, q, cat, sub, chosen)}
        </h2>
        <span className="small">
          {nothing
            ? others
              ? t("Nothing like that on this day.")
              : t("Nothing matches these filters.")
            : [whichDay, loaded && !isEmpty && count].filter(Boolean).join(" · ")}
        </span>
      </div>
      {nothing && (
        <button
          className="btn"
          id="clearNow"
          onClick={() => {
            if (others) allDays();
            else clearFilters();
            focusNext("#listTitle");
          }}
        >
          {others ? onOtherDays(others) : t("Clear filters")}
        </button>
      )}
      <TripMenu />
    </>
  );
}

/** So many people are named in the line that stands for several meeting points, the newest first. */
const NAMED = 2;
/** Active "meet here" pins, on top of the list: tap one to open it. Several are one line until it is pressed: the plan of the
 *  day stands below them. */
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
  const open = useApp((s) => s.meetsOpen);
  if (!live.length) return null;
  const rows = live.map((m) => <MeetRow key={m.id} m={m} />);
  const named = live.slice(0, NAMED).map((m) => nameOf(m.id)!);
  const more = live.length - named.length;
  return (
    <div className="meetbar" role="region" aria-label={t("Where to meet")}>
      {live.length > 1 && (
        <button
          type="button"
          className="meetrow meetfold"
          id="meetFold"
          aria-expanded={open}
          onClick={() => useApp.setState({ meetsOpen: !open })}
        >
          <Icon n="pin" size={16} />
          <span>
            <b>{t("Where to meet")}</b> ({live.length}) ·{" "}
            <bdi>{names(more ? [...named, tn(more, "{n} more", "{n} more")] : named)}</bdi>
          </span>
        </button>
      )}
      {(open || live.length === 1) && rows}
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
  const can = useOrders();
  const cat = useApp((s) => s.cat);
  const q = useApp((s) => s.q);
  const day = useApp((s) => s.filters.day);
  const sort = useSort();
  const all: [Sort, string, string][] = [
    ["near", "sortNear", t("Nearest")],
    ["rating", "sortBtn", t("Top rated")],
    ["want", "sortWant", t("Most wanted")],
  ];
  const orders = all.filter(([key]) => can.includes(key));
  const byChoice = !q && !day && cat !== "book"; // a search, a day and "Book ahead" have an order of their own
  const choose = orders.length > 1 && byChoice;
  // (With one order there is nothing to choose. Which one it is, is said all the same.)
  const only = byChoice && orders.length === 1 && sort !== "near" && orders[0][2];
  // The line under the chosen one moves there.
  const chosen = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const now = document.querySelector<HTMLElement>('.sortrow [aria-checked="true"]');
    if (chosen.current?.isConnected) slideFrom(chosen.current, now, "::after");
    chosen.current = now;
  }, [sort, choose]);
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
        {[q && t("Best match first"), only, can.includes("near") && distanceText(t, from, byChoice && sort === "near")]
          .filter(Boolean)
          .join(" · ")}
      </span>
    </div>
  );
}

/** While "Open now" is on: how many places it can say nothing about. */
function UnknownHours() {
  const { unknown } = useVisible();
  if (!unknown) return null;
  return (
    <p className="small" id="noHours">
      {tn(
        unknown,
        "{n} place without known opening hours is left out.",
        "{n} places without known opening hours are left out.",
      )}
    </p>
  );
}

/** Whether something hides places: a filter, or "Hide" in the filter panel. */
const useIsFiltered = () =>
  useApp(
    (s) =>
      filterCount(s.q ? { ...s.filters, day: "" } : s.filters) > 0 ||
      ((s.hideDone || (s.hideClaude && s.assistant)) && s.places.size > 0),
  );
/** Whether an open day is all that hides places. */
const useOnlyDay = () =>
  useApp(
    (s) =>
      !!s.filters.day &&
      filterCount(s.filters) === 1 &&
      s.cat === "all" &&
      !s.q &&
      !s.hideDone &&
      !(s.hideClaude && s.assistant),
  );
/** Nothing to show: why. */
function useEmptyText() {
  const t = useT();
  const filtered = useIsFiltered();
  const q = useApp((s) => s.q);
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const onlyDay = useOnlyDay();
  const { others } = useVisible();
  const anyStay = useApp((s) => s.places.size > 0); // (nothing is hidden and nothing shows: then these are all stays)
  if (q) return t("Nothing matches “{q}”.", { q });
  if (onlyDay) return t("Nothing planned for this day.");
  if (others) return t("Nothing like that on this day.");
  if (filtered) return t("Nothing matches these filters.");
  if (cat === "must") return t("No picks yet. Open a place and tap the star.");
  if (cat === "book") return t("Nothing to book.");
  if (cat !== "all" || sub) return t("Nothing here yet.");
  if (anyStay) return t("Nothing to visit yet.");
  return t("No places here yet.");
}
/** (A search, too, looks only at what the filters let through; but at every day, so the open one stays.) */
const clearFilters = () =>
  useApp.setState((s) => ({
    filters: s.q ? { ...NO_FILTERS, day: s.filters.day } : NO_FILTERS,
    hideDone: false,
    hideClaude: false,
  }));
const allDays = () => useApp.getState().setFilters({ day: "" });
const onOtherDays = (n: number) => tn(n, "Show {n} on another day", "Show {n} on other days");
/** …and what helps. */
function Empty() {
  const t = useT();
  const why = useEmptyText();
  const filtered = useIsFiltered();
  const onlyDay = useOnlyDay();
  const { others } = useVisible();
  const q = useApp((s) => s.q);
  const elsewhere = useApp((s) => !["all", "must", "book"].includes(s.cat) || (s.cat === "all" && !!s.sub));
  const cat = useApp((s) => s.cat);
  const mayAdd = useMayEdit();
  const active = useApp((s) => s.status === "active" && !!s.meId);
  const button = (label: string, press: () => void) => (
    <p>
      <button
        className="btn"
        onClick={() => {
          press();
          focusNext("#listTitle"); // the button is gone then
        }}
      >
        {label}
      </button>
    </p>
  );
  const add = (id: string, label: string, name: string) => (
    <p>
      <button className="btn primary" id={id} onClick={() => useApp.getState().openForm(null, "", name)}>
        {label}
      </button>
    </p>
  );
  const name = q.trim();
  const asksOpen = useAsksForOpen(q);
  return (
    <div className="empty" id="emptyList">
      <Tripo />
      {why}
      {onlyDay && mayAdd && add("addToDay", t("Add a place"), "")}
      {!onlyDay && !q && others > 0 && button(onOtherDays(others), allDays)}
      {filtered && button(onlyDay ? t("Show all places") : t("Clear filters"), clearFilters)}
      {q && button(t("Clear the search"), useApp.getState().closeSearch)}
      {asksOpen && (
        <p>
          <button className="btn primary" id="showOpen" onClick={showOpen}>
            <Icon n="clock" size={18} /> {t("Open now")}
          </button>
        </p>
      )}
      {name && mayAdd && !asksOpen && add("addSought", t("Add “{name}” as a new place", { name }), name)}
      {name && !mayAdd && active && !asksOpen && <WhatIMay id="cantAdd" />}
      {!q && !filtered && cat === "all" && !elsewhere && mayAdd && add("addFirst", t("Add the first place"), "")}
      {!q && !filtered && elsewhere && button(t("Show all places"), () => useApp.setState({ cat: "all", sub: "" }))}
    </div>
  );
}

const QUIET_MS = 500;
/** Tells a screen reader what a search, a filter or a category found, once the person has stopped changing it. */
function Announce({ count }: { count: number }) {
  const why = useEmptyText();
  const asked = useApp((s) => JSON.stringify([s.q, s.filters, s.cat, s.sub, s.hideDone, s.hideClaude]));
  const [said, say] = useState("");
  const words = useRef("");
  words.current = count ? tn(count, "{n} place", "{n} places") : why;
  const first = useRef(asked);
  useEffect(() => {
    if (first.current === asked) return; // (the list as it opens is read by itself)
    first.current = "";
    say(""); // so that the same number again is a new message
    const timer = setTimeout(() => say(words.current), QUIET_MS);
    return () => clearTimeout(timer);
  }, [asked]);
  return (
    <div className="sr" role="status" id="found">
      {said}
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
  const group = useGroup();
  const wide = useWide();
  return (
    <div className="hint" id="hint">
      <b>{t("How it works")}</b>
      <br />
      {wide
        ? t("Click a pin or a place for photos, tips and directions. The buttons at the top search and filter.")
        : t(
            "Tap a pin or a place for photos, tips and directions. Drag this panel up or down. The buttons at the top search and filter.",
          )}
      {group && ` ${t("The heart is your own wish. The star recommends a place to everyone.")}`}
      <br />
      <button
        className="btn"
        id="hintx"
        onClick={() => {
          prefs.hintOff();
          focusNext("#listTitle");
        }}
      >
        {t("Got it")}
      </button>
    </div>
  );
}

/** What stands above the cards when nothing is searched for: what is left to do in a new trip, or how the app works. */
function Welcome({ starting, unfinished }: { starting: boolean; unfinished: boolean }) {
  const t = useT();
  const hintOff = useApp((s) => s.hintOff);
  const anyPlace = useApp((s) => s.places.size > 0); // (it tells of pins)
  const passkey = useApp((s) => s.passkey);
  const role = useApp((s) => s.role);
  const viewer = role === "viewer";
  const mayEdit = useMayEdit();
  const rightsOff = useApp((s) => s.rightsOff === s.role);
  const visiting = useVisiting();
  const archived = useApp((s) => s.status === "archived");
  if (visiting || archived)
    return (
      <>
        {visiting && <Visiting />}
        {archived && (
          <p className="note" id="archived" role="status">
            {t("This trip is archived: everyone can look at it, and nobody can change anything.")}
          </p>
        )}
      </>
    );
  // An owner who said "Not now" may only look until the passkey is made: say so here, where they miss the +.
  if (passkey && viewer) return <PasskeyCard need={passkey} tripId={HERE.id} onDone={refresh} />;
  if (unfinished)
    return (
      <Suspense fallback={null}>
        <Unfinished />
      </Suspense>
    );
  if (starting) return <Checklist />;
  if (!mayEdit && !rightsOff) return <WhatIMay id="rights" onOk={() => prefs.rightsOff(role)} />;
  return hintOff || !anyPlace ? null : <Hint />;
}

/** The cards. */
export function ListBody() {
  const t = useT();
  const { rows, query } = useVisible();
  const q = useApp((s) => s.q);
  const cat = useApp((s) => s.cat);
  const day = useApp((s) => (s.q ? "" : s.filters.day)); // (a search looks at all days)
  const today = useApp((s) => s.today);
  const mayAdd = useMayEdit();
  const filtersOpen = useApp((s) => s.filtersOpen);
  const doneOpen = useApp((s) => s.doneOpen);
  const wide = useWide();
  const loaded = useApp((s) => s.loaded);
  const anyPlace = useApp((s) => s.places.size > 0);
  const lang = useLangKey();
  const marks = useApp((s) => s.marks);
  const comments = useApp((s) => s.comments);
  useApp((s) => s.seen); // (which of them are new)
  const group = useGroup();
  const me = useMyId();
  const starting = useStarting();
  const unfinished = useUnfinished();
  const over = useIsOver();
  const onTheWay = useOnTheWay();
  const now = useApp((s) => onTheWay && (!day || day === s.today)); // (an open day says nothing about now, unless it is today)
  const sort = useSort();
  const asked = useApp((s) => JSON.stringify([s.q, s.filters, s.cat, s.sub, s.hideDone, s.hideClaude, sort]));
  const at = origin();
  const atKey = `${at.lat},${at.lng}`;
  const card = ([id, p]: Row) => {
    const who = group ? marks.get(id) : undefined;
    const said = group ? comments.get(id) : undefined;
    return (
      <Card
        key={id}
        id={id}
        p={p}
        q={query}
        bookMode={cat === "book"}
        wants={who?.length || 0}
        mine={!!me && !!who?.includes(me)}
        said={said?.length || 0}
        saidNew={!!said?.some(isUnseen)}
        wide={wide}
        lang={lang}
        from={atKey}
        inDay={!!day}
        now={now}
      />
    );
  };
  const { open, done, allDone } = inParts(rows, { q, day, today, over });
  // Other words, other results: the best ones are at the top.
  const lastQ = useRef(q);
  useEffect(() => {
    if (lastQ.current === q) return;
    lastQ.current = q;
    const list = document.getElementById("scroll");
    if (list) list.scrollTop = 0;
  }, [q]);
  const filterPanel = filtersOpen && (wide || !q); // (on a phone the results of a search need its room)
  return (
    <>
      <Announce count={rows.length} />
      {!q && (!day || day === today) && <MeetBanner />}
      {filterPanel && <FilterPanel />}
      {!loaded ? (
        <Waiting />
      ) : (
        <>
          {!q && <DayRow />}
          {rows.length > 0 && <SortLine />}
          <UnknownHours />
          {!q && <Welcome starting={starting} unfinished={unfinished} />}
          {allDone && <p className="status">{t("You’ve been to everything here.")}</p>}
          {day && !q && cat === "all" && <DayStay day={day} />}
          <Cards name="open" asked={asked} rows={open} card={card} />
          {done.length > 0 && (
            <section className="donefold">
              <button
                type="button"
                id="doneFold"
                aria-expanded={doneOpen}
                onClick={() => useApp.setState({ doneOpen: !doneOpen })}
              >
                {t("Been there ({n})", { n: done.length })}
              </button>
              {doneOpen && <Cards name="done" id="doneList" asked={asked} rows={done} card={card} />}
            </section>
          )}
          {!rows.length && !((starting || unfinished) && !anyPlace) && <Empty />}
          {day && cat === "all" && mayAdd && <FillDay key={day} day={day} />}
        </>
      )}
    </>
  );
}
