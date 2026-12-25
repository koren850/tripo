// Small pieces that the admin's pages share: a trip as a line, a line of the log, a search field, and a notice that
// something didn't load.
import { useEffect, useState, type ReactNode } from "react";
import { t as tt, tn, useT } from "../../../i18n";
import { count } from "../../admin/numbers";
import { ago, until } from "../../people/ui";
import { TripLine } from "../cards";
import type { HomeItem } from "../useTrips";
import type { LogRow } from "./api";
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
  return (
    <ul className="tlines panel">
      {trips.map((trip) => (
        <TripLine
          key={trip.id}
          trip={trip}
          href={pageOf(trip.id)}
          note={noteOf(trip, numbersOf(trip.id))}
          onMore={trip.status === "deleted" ? undefined : () => onMore(trip.id)}
        />
      ))}
    </ul>
  );
}

/** Lines of the site's log. nameOf: what a trip is called now, for a link to its page; undefined for one that is gone. */
export function LogLines({ rows, nameOf }: { rows: LogRow[]; nameOf?: (trip: string) => string | undefined }) {
  const t = useT();
  return (
    <ul className="devs loglines">
      {rows.map((row) => {
        const isThere = !!row.trip_id && !!nameOf?.(row.trip_id);
        const detail = /^replaced \d+$/.test(row.detail || "") ? null : row.detail; // how many passkeys: for programs
        return (
          <li key={row.id}>
            <span className="dname">
              {t(wordsOf(row.action))}
              {detail && (
                <>
                  {" · "}
                  {isThere ? (
                    <a href={pageOf(row.trip_id!)}>
                      <bdi>{detail}</bdi>
                    </a>
                  ) : (
                    <bdi>{detail}</bdi>
                  )}
                </>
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

/** What went wrong, with a way to try again. */
export function Failed({ text, onAgain }: { text: string; onAgain: () => void }) {
  const t = useT();
  return (
    <p className="pwrong" role="alert">
      {text}{" "}
      <button type="button" className="linkish" onClick={onAgain}>
        {t("Try again")}
      </button>
    </p>
  );
}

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
