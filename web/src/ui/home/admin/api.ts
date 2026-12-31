// What the admin's pages ask the server (docs/API.md, "Routes of the site"), and the numbers of all trips, kept up to date.
import { useCallback, useEffect, useRef, useState } from "react";
import { useOnline } from "../../bits";
import { call, why, type Role } from "../../people/api";
import type { MaybeNumbers } from "./numbers";

type Answer = { trips: Record<string, MaybeNumbers>; waiting: number; now: number; passkeys: number; devices: number };
/** One of a trip's people, on the page about the trip. */
export type TripPerson = {
  id: string;
  name: string;
  role: Role;
  devices: number;
  active_at: number | null;
  passkey: boolean;
  will_own: boolean; // an owner, once they have made their passkey
};
export type TripDetails = {
  trip: { id: string; slug: string; name: string; status: string; created_at: number; deleted_at: number | null };
  addresses: string[];
  numbers: MaybeNumbers | null;
  people: TripPerson[] | null;
};
/** One line of the site's log. */
export type LogRow = { id: number; at: number; action: string; detail: string | null; trip_id: string | null };
/** One line of a trip's history, in the list for all trips. who: the name they have now; "host" for the admin. */
export type TripRow = {
  id: number;
  at: number;
  who_id: string | null;
  who: string;
  action: string;
  col: string;
  doc_id: string;
  name: string;
  trip_id: string;
};
export type Line = LogRow | TripRow;
/** What of the log to show: everything, what people did in the trips, or who had access to the site. */
export type LogKind = "" | "trips" | "access";
/** left: trips that weren't asked, because there are too many. silent: trips that didn't answer. */
type Lines = { rows: Line[]; more: string | null; silent: number; left: number };
/** Someone found by name. */
export type FoundPerson = TripPerson & { trip_id: string };
export type HostDevice = {
  id: string;
  device: string | null;
  created_at: number;
  last_seen: number | null;
  here: boolean;
};

export const adminApi = {
  /** since: `now` of the answer before, for only what is new. */
  overview: (since: number) => call<Answer>("GET", `/api/host/overview?since=${since}`),
  trip: (id: string) => call<TripDetails>("GET", `/api/trips/${encodeURIComponent(id)}`),
  /** What happened, newest first. before: `more` of the page before. */
  activity: async (o: { kind?: LogKind; q?: string; trip?: string; before?: string | null }): Promise<Lines> => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(o)) if (value) query.set(key, value);
    if (o.kind !== "access") return call<Lines>("GET", `/api/host/activity?${query}`);
    const { log, more } = await call<{ log: LogRow[]; more: boolean }>("GET", `/api/host/log?${query}`);
    return { rows: log, more: more ? String(log[log.length - 1].id) : null, silent: 0, left: 0 };
  },
  people: (q: string, after = "") =>
    call<{ people: FoundPerson[]; next: string | null; silent: number }>(
      "GET",
      `/api/host/people?${new URLSearchParams({ q, after })}`,
    ),
  devices: () => call<{ sessions: HostDevice[] }>("GET", "/api/host/sessions").then((r) => r.sessions),
  signOut: (id: string) => call("DELETE", `/api/host/sessions/${encodeURIComponent(id)}`),
  signOutOthers: () => call("DELETE", "/api/host/sessions"),
};

/** The trips in numbers. answer: null until the first one came; trips that weren't asked yet are missing in it. heard: takes
 *  what a trip has just told the page about it, so that the lists say the same. */
export type Overview = {
  answer: Answer | null;
  failed: string | null;
  load: () => void;
  heard: (id: string, numbers: MaybeNumbers) => void;
};
/** Asks at once, and again while the server still has trips to ask. tick: another value asks again. */
export function useOverview(tick: unknown): Overview {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const round = useRef(0); // of asking: an older one stops when a newer one begins
  const load = useCallback(async () => {
    const mine = ++round.current;
    const isOver = () => mine !== round.current;
    try {
      let since = 0;
      for (let waiting = 1; waiting;) {
        const got = await adminApi.overview(since);
        if (isOver()) return;
        waiting = got.waiting;
        const isMore = since > 0;
        setAnswer((was) => (was && isMore ? { ...got, trips: { ...was.trips, ...got.trips } } : got));
        since = got.now;
        setFailed(null);
      }
    } catch (e) {
      if (!isOver()) setFailed(why(e));
    }
  }, []);
  useEffect(() => {
    load();
    return () => {
      round.current++;
    };
  }, [load, tick]);
  useOnline(load);
  const heard = useCallback(
    (id: string, numbers: MaybeNumbers) =>
      setAnswer((was) => was && { ...was, trips: { ...was.trips, [id]: numbers } }),
    [],
  );
  return { answer, failed, load, heard };
}
