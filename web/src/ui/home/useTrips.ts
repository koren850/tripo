// The trips on the home screen: those of this phone, and for the host all of the site, merged into the lists it shows.
import { useCallback, useEffect, useMemo, useState } from "react";
import { why } from "../people/api";
import type { Host } from "../people";
import { loadTrips, site, tripsHere, type HomeTrip, type SiteTrip } from "./api";
import { byDate } from "./when";

/** A trip on the home screen. elsewhere: the host isn't one of its people on this device, though perhaps looking at it. */
export type HomeItem = HomeTrip & { deleted_at?: number | null; elsewhere?: boolean };

/** A trip that is on this phone and also in the site's list: what this phone knows, and the rest from the site. */
const withSite = (mine: HomeItem, onSite: SiteTrip): HomeItem => ({
  ...mine,
  name: mine.name || onSite.name,
  slug: mine.slug || onSite.slug,
  status: mine.status === "unavailable" ? mine.status : onSite.status,
});

/** The lists of the screen. onSite: the host's, null for anyone else. */
function listsOf(onPhone: HomeTrip[], onSite: SiteTrip[] | null) {
  const visits = new Map(onPhone.filter((trip) => trip.visiting).map((trip) => [trip.id, trip]));
  const byId = new Map<string, HomeItem>(onPhone.filter((trip) => !trip.visiting).map((trip) => [trip.id, trip]));
  for (const trip of onSite || []) {
    const mine = byId.get(trip.id);
    const elsewhere = { ...visits.get(trip.id), ...trip, elsewhere: true }; // (of a visit more is known than its name)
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

/** answer: this phone's trips as the server says (or, offline, as saved), null until then. here: what is known without
 *  asking. siteFailed: why the host's list of all trips can't be shown. refresh: ask for everything again. */
export function useTrips(host: Host, isHost: boolean) {
  const [answer, setAnswer] = useState<{ online: boolean; trips: HomeTrip[] } | null>(null);
  const [onSite, setOnSite] = useState<SiteTrip[] | null>(null);
  const [siteFailed, setSiteFailed] = useState<string | null>(null);
  const [here] = useState(tripsHere);
  const load = useCallback(async () => setAnswer(await loadTrips()), []);
  const loadSite = useCallback(
    () =>
      site.trips().then(
        (trips) => {
          setOnSite(trips);
          setSiteFailed(null);
        },
        (e) => setSiteFailed(why(e)),
      ),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const again = () => {
      load();
      host.reload();
    };
    addEventListener("online", again);
    return () => removeEventListener("online", again);
  }, [load, host.reload]);
  useEffect(() => {
    if (isHost) loadSite();
  }, [isHost, loadSite]);
  const lists = useMemo(() => listsOf(answer?.trips ?? here, isHost ? onSite : null), [answer, here, onSite, isHost]);
  return {
    answer,
    here,
    lists,
    /** Whether the host's list of all trips has come. */
    hasSite: !!onSite,
    siteFailed,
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
