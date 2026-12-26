// The trips on the home screen: those of this phone, and for the host all of the site, merged into the lists it shows.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { why } from "../people/api";
import type { Host } from "../people";
import { loadTrips, lookOf, site, tripsHere, type HomeTrip, type SiteTrip } from "./api";
import { isStranger, knowsDays, recall } from "./remembered";
import { byDate } from "./when";

/** A trip on the home screen. elsewhere: the host isn't one of its people on this device, though perhaps looking at it. */
export type HomeItem = HomeTrip & { created_at?: number; deleted_at?: number | null; elsewhere?: boolean };

/** A trip that is on this phone and also in the site's list: what this phone knows, and the rest from the site. */
const withSite = (mine: HomeItem, onSite: SiteTrip): HomeItem => ({
  ...mine,
  name: mine.name || onSite.name,
  slug: mine.slug || onSite.slug,
  status: mine.status === "unavailable" ? mine.status : onSite.status,
  created_at: onSite.created_at,
});

/** The lists of the screen. onSite: the host's, null for anyone else. */
function listsOf(onPhone: HomeTrip[], onSite: SiteTrip[] | null) {
  const visits = new Map(onPhone.filter((trip) => trip.visiting).map((trip) => [trip.id, trip]));
  const byId = new Map<string, HomeItem>(onPhone.filter((trip) => !trip.visiting).map((trip) => [trip.id, trip]));
  for (const trip of onSite || []) {
    const mine = byId.get(trip.id);
    const visit = visits.get(trip.id); // (says more, and how the trip looks now)
    const elsewhere = { ...visit, ...trip, ...lookOf(visit ?? trip), elsewhere: true };
    byId.set(trip.id, mine && trip.status !== "deleted" ? withSite(mine, trip) : elsewhere);
  }
  const all = [...byId.values()];
  const open = all.filter((trip) => trip.status === "active" || trip.status === "unavailable");
  return {
    mine: byDate(open.filter((trip) => !trip.elsewhere)),
    others: open.filter((trip) => trip.elsewhere),
    archived: byDate(all.filter((trip) => trip.status === "archived")),
    deleted: all.filter((trip) => trip.status === "deleted").sort((a, b) => (b.deleted_at || 0) - (a.deleted_at || 0)),
    byId,
  };
}

/** Counts a question. The answer to it only counts while no later one was asked: a slow one would bring back an old list. */
const turn = (asked: { current: number }) => {
  const number = ++asked.current;
  return () => number === asked.current;
};

/** answer: this phone's trips as the server says (or, offline, as saved), null until then. lists: before that, what this
 *  phone remembers. sure: enough is known to say which screen this is; a list that hasn't come is not an empty one.
 *  siteKnown: the host's list of all trips is there; siteFailed: why it can't be brought up to date. refresh: ask for
 *  everything again. stays: the list was asked for, so none of its trips opens by itself (Home.tsx). */
export function useTrips(host: Host, isHost: boolean, stays: boolean) {
  const [answer, setAnswer] = useState<{ online: boolean; trips: HomeTrip[] } | null>(null);
  const [[here, remembered, known]] = useState(() => [isStranger() ? [] : tripsHere(), recall(), knowsDays()] as const);
  const [onSite, setOnSite] = useState<SiteTrip[] | null>(remembered?.trips ?? null);
  const [siteFailed, setSiteFailed] = useState<string | null>(null);
  const asked = useRef(0);
  const askedSite = useRef(0);
  const load = useCallback(async () => {
    const isLatest = turn(asked);
    const got = await loadTrips();
    if (isLatest()) setAnswer(got);
  }, []);
  const loadSite = useCallback(() => {
    const isLatest = turn(askedSite);
    return site.trips().then(
      (trips) => {
        if (!isLatest()) return;
        setOnSite(trips);
        setSiteFailed(null);
      },
      (e) => {
        if (isLatest()) setSiteFailed(why(e));
      },
    );
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const again = () => {
      load();
      host.reload();
      if (isHost) loadSite();
    };
    addEventListener("online", again);
    return () => removeEventListener("online", again);
  }, [load, host.reload, isHost, loadSite]);
  useEffect(() => {
    if (isHost) loadSite();
  }, [isHost, loadSite]);
  // Back on this page, perhaps the next day: a trip may have been added or renamed, or have begun.
  useEffect(() => {
    const shown = () => {
      if (document.visibilityState !== "visible") return;
      load();
      if (isHost) loadSite();
    };
    document.addEventListener("visibilitychange", shown);
    return () => document.removeEventListener("visibilitychange", shown);
  }, [load, isHost, loadSite]);
  const lists = useMemo(() => listsOf(answer?.trips ?? here, isHost ? onSite : null), [answer, here, onSite, isHost]);
  const settled = !!answer && (!answer.online || !host.loading);
  const offline = !!answer && !answer.online;
  const sure = isHost
    ? (!!onSite || !!siteFailed) && (!!remembered || !!answer)
    : settled || (known && (remembered?.host === false || (stays && here.length > 1)));
  return {
    answer,
    settled,
    sure,
    lists,
    siteKnown: !!onSite,
    siteFailed: isHost && !offline ? siteFailed : null,
    load,
    loadSite,
    refresh: () => {
      load();
      if (isHost) loadSite();
    },
    /** As if the page was just opened. */
    startOver: () => {
      setAnswer(null);
      load();
      host.reload();
    },
  };
}
