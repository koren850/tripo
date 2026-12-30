// Small pieces that the admin's pages share: a trip as a line, a person, what happened, the way into a trip, a search field, and a notice that
// something didn't load.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { names, t as tt, tn, useT } from "../../../i18n";
import { count } from "../../admin/numbers";
import { focusBack, focusLost } from "../../people/focus";
import { isVisitor } from "../../../lib/roster";
import { hasSubject, verbOf, wordFor } from "../../activity/words";
import { ROLE, ago, until } from "../../people/ui";
import { TripLine, nameOf } from "../cards";
import type { HomeItem } from "../useTrips";
import type { Line, LogRow, TripPerson, TripRow } from "./api";
import type { AdminProps } from "./props";
import { daysLeft } from "../when";
import { isKnown, type MaybeNumbers } from "./numbers";
import { wordsOf } from "./words";

/** The page about one trip. */
export const pageOf = (id: string) => `/#host/trip/${id}`;

/** What a line says about a trip: how it is, or how many are in it and when someone last was. */
function noteOf(trip: HomeItem, numbers?: MaybeNumbers) {
  if (trip.status === "deleted") {
    const left = daysLeft(trip.deleted_at);
    if (!left) return tt("Being erased");
    return tn(left, "Deleted {when} · erased in {n} day", "Deleted {when} · erased in {n} days", {
      when: ago(trip.deleted_at),
    });
  }
  const state = trip.status === "archived" && tt("Archived");
  if (!isKnown(numbers)) return numbers?.failed ? tt("Can’t be reached right now") : state || " ";
  const { people, places, active_at } = numbers;
  return [
    state,
    numbers.failed && tt("Can’t be reached right now"),
    tn(people, "{n} person", "{n} people", { n: count(people) }),
    tn(places, "{n} place", "{n} places", { n: count(places) }),
    active_at ? tt("active {when}", { when: ago(active_at) }) : tt("nobody here yet"),
  ]
    .filter(Boolean)
    .join(" · ");
}

/** The names that two trips have, such as one that was copied or brought in from a file: their lines say the address too. */
function sameNames(trips: HomeItem[]) {
  const seen = new Set<string>();
  return new Set(trips.map(nameOf).filter((name) => seen.has(name) || !seen.add(name)));
}

/** Trips as lines, each leading to its page here. onMore: opens the menu of one. */
export function TripLines({
  trips,
  numbersOf,
  onMore,
}: {
  trips: HomeItem[];
  numbersOf: (id: string) => MaybeNumbers | undefined;
  onMore: (id: string) => void;
}) {
  const same = sameNames(trips);
  return (
    <ul className="tlines panel">
      {trips.map((trip) => (
        <TripLine
          key={trip.id}
          trip={trip}
          href={pageOf(trip.id)}
          note={
            <>
              {same.has(nameOf(trip)) && <bdi dir="ltr">{`/${trip.slug}/ · `}</bdi>}
              {noteOf(trip, numbersOf(trip.id))}
            </>
          }
          onMore={trip.status === "deleted" ? undefined : () => onMore(trip.id)}
        />
      ))}
    </ul>
  );
}

/** The button at the end of a list that shows only its first lines. of: the id of that list, which gets the focus. */
export function ShowAll({ n, of, onShow }: { n: number; of: string; onShow: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className="linkish"
      onClick={() => {
        onShow();
        requestAnimationFrame(() => focusBack(of));
      }}
    >
      {t("Show all {n}", { n: count(n) })}
    </button>
  );
}

/** What is said after a line's words: the trip, the person. ("replaced 2" is how many passkeys, for programs.) */
function detailOf({ detail }: LogRow, about?: string) {
  if (!detail || /^replaced \d+$/.test(detail) || detail === about) return null;
  return about && detail.startsWith(`${about}: `) ? detail.slice(about.length + 2) : detail;
}

/** What someone did in a trip. The name of the trip leads to its history. */
function InTrip({ row, more, trip, ways }: { row: TripRow; more: number; trip?: HomeItem; ways: Ways }) {
  const t = useT();
  const subject = wordFor(row) || row.name || row.doc_id;
  const all = more ? names([subject, tn(more, "{n} more", "{n} more", { n: count(more) })]) : subject;
  return (
    <>
      <b>
        <bdi>{isVisitor(row.who_id) ? t("The site’s admin") : row.who}</bdi>
      </b>{" "}
      {t(verbOf(row))} {hasSubject(row) && <bdi>{all}</bdi>}
      {trip && (
        <>
          {" · "}
          <Door trip={trip} at="#history" {...ways} cls="linkish">
            <bdi>{nameOf(trip)}</bdi>
          </Door>
        </>
      )}
    </>
  );
}
/** What the admin did, or what happened to the site. */
function OnSite({ row, trip, about }: { row: LogRow; trip?: HomeItem; about?: string }) {
  const t = useT();
  const detail = detailOf(row, about);
  return (
    <>
      {t(wordsOf(row.action))}
      {detail && (
        <>
          {" · "}
          {trip ? (
            <a href={pageOf(trip.id)}>
              <bdi>{detail}</bdi>
            </a>
          ) : (
            <bdi>{detail}</bdi>
          )}
        </>
      )}
    </>
  );
}

const TOGETHER_MS = 3_600_000;
/** Whether these are parts of one piece of work: the same person did the same, in the same trip, within an hour. */
const areAlike = (a: Line, b: Line) =>
  "col" in a &&
  "col" in b &&
  a.trip_id === b.trip_id &&
  a.who_id === b.who_id &&
  verbOf(a) === verbOf(b) &&
  a.col === b.col &&
  a.col !== "people" &&
  hasSubject(a) &&
  a.at - b.at < TOGETHER_MS;
/** Lines that follow each other and are alike become one: "Anna added Old bridge and 11 more". more: other things, each
 *  counted once. */
export function together(rows: Line[]) {
  const groups: Line[][] = [];
  for (const row of rows) {
    const last = groups[groups.length - 1];
    if (last && areAlike(last[0], row)) last.push(row);
    else groups.push([row]);
  }
  return groups.map(([row, ...others]) => {
    const things = new Set(others.map((other) => ("col" in other ? other.doc_id : "")));
    if ("col" in row) things.delete(row.doc_id);
    return { row, more: things.size };
  });
}

/** The id of a line on the page. (Each trip counts its own.) */
export const lineId = (row: Line) => `log-${"col" in row ? row.trip_id : "site"}-${row.id}`;
/** What happened, a line each. trips: where the names lead. about: the trip that all of them are about, whose name needn't be said again. most:
 *  so many lines at most. */
export function LogLines({
  rows,
  trips,
  about,
  most,
  ...ways
}: { rows: Line[]; trips?: HomeItem[]; about?: string; most?: number } & Ways) {
  const byId = new Map(trips?.map((trip) => [trip.id, trip]));
  return (
    <ul className="devs loglines">
      {together(rows)
        .slice(0, most)
        .map(({ row, more }) => {
          const trip = byId.get(row.trip_id || "");
          return (
            <li key={lineId(row)} id={lineId(row)} tabIndex={-1}>
              <span className="dname">
                {"col" in row ? (
                  <InTrip row={row} more={more} trip={trip} ways={ways} />
                ) : (
                  <OnSite row={row} trip={trip} about={about} />
                )}
              </span>
              <time className="small" title={until(row.at)}>
                {ago(row.at)}
              </time>
            </li>
          );
        })}
    </ul>
  );
}

/** What opening a trip needs: AdminProps. */
type Ways = Pick<AdminProps, "opening" | "onOpen">;
/** A way into a trip. Their own opens like any link; one they aren't in is opened as the admin first, and so is a screen for
 *  owners in one where they are none. at: the screen in it, "#people". */
export function Door({
  trip,
  at,
  cls,
  opening,
  onOpen,
  children,
}: { trip: HomeItem; at: string; cls?: string; children: ReactNode } & Ways) {
  return trip.elsewhere || (at && !ownsHere(trip)) ? (
    <button type="button" className={cls} disabled={opening === trip.id} onClick={() => onOpen(trip, at)}>
      {children}
    </button>
  ) : (
    <a className={cls} href={`/${trip.slug}/${at}`}>
      {children}
    </a>
  );
}
/** Whether the admin is an owner of this trip on this device. */
export const ownsHere = (trip: HomeItem) => !trip.elsewhere && trip.role === "owner";

/** What an owner is told about one of the people, in one line. */
function aboutPerson({ role, devices, active_at, passkey, will_own }: TripPerson) {
  return [
    will_own ? tt("Owner, once they’ve made their passkey") : tt(ROLE[role]),
    role === "owner" && !passkey && tt("no passkey yet"),
    role !== "assistant" && devices > 0 && tn(devices, "{n} device", "{n} devices", { n: count(devices) }),
    role !== "assistant" && (active_at ? tt("active {when}", { when: ago(active_at) }) : tt("not signed in")),
  ]
    .filter(Boolean)
    .join(" · ");
}
/** One person. A press leads to them in their trip, where their access, devices and name are changed. trip: said too, with inTrip. */
export function PersonLine({
  person,
  trip,
  inTrip,
  ...ways
}: { person: TripPerson; trip: HomeItem; inTrip?: boolean } & Ways) {
  return (
    <li>
      <Door trip={trip} at={`#people/${person.id}`} cls="whoopen" {...ways}>
        <span>
          <b>
            <bdi>{person.name}</bdi>
          </b>
          {inTrip && (
            <>
              {" · "}
              <bdi>{nameOf(trip)}</bdi>
            </>
          )}{" "}
          <small>{aboutPerson(person)}</small>
        </span>
      </Door>
    </li>
  );
}

/** What went wrong, with a way to try again. */
export function Failed({ text, onAgain }: { text: string; onAgain: () => void }) {
  const t = useT();
  const pressed = useRef(false);
  useEffect(
    () => () => {
      // It worked, and the button is gone: the focus goes to the top of the page's content.
      if (pressed.current)
        requestAnimationFrame(() => {
          if (focusLost()) document.querySelector<HTMLElement>(".homepage h1")?.focus({ preventScroll: true });
        });
    },
    [],
  );
  return (
    <p className="pwrong" role="alert">
      {text}{" "}
      <button
        type="button"
        className="linkish"
        onClick={() => {
          pressed.current = true;
          onAgain();
        }}
      >
        {t("Try again")}
      </button>
    </p>
  );
}

/** What stands under the number of people: "people · 4 here this week". */
export const peopleSaid = (people: number, here: number) =>
  tn(people, "person", "people") + (here ? ` · ${tt("{n} here this week", { n: count(here) })}` : "");
/** A number with what it counts. */
export const Figure = ({ n, label }: { n: ReactNode; label: string }) => (
  <div>
    <b>{n}</b>
    <span>{label}</span>
  </div>
);

/** A text that follows what is typed after a short rest, so that not every letter asks the server. */
export function useRested(text: string) {
  const [rested, setRested] = useState(text);
  useEffect(() => {
    const id = window.setTimeout(() => setRested(text), 300);
    return () => clearTimeout(id);
  }, [text]);
  return rested;
}
