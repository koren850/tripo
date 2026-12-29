// Which places are open now, for the list: the trip's clock, asked once in a minute, and the filter "Open now". (What the
// hours say is worked out in open.ts; the page of a place shows them itself, ui/detail/Open.tsx.)
import { useMemo, useSyncExternalStore } from "react";
import { useApp } from "../data/store";
import { t } from "../i18n";
import { when } from "../ui/home/when";
import { openOf } from "./hours";
import { openState, tripClock, type Clock } from "./open";
import { isStay, type Place } from "./places";
import { TRIP } from "./trip";

/** The filter's key in the store (Filters). The trip's own filters start with f_, so none is called like this. */
export const OPEN = "open";
const MINUTE = 60_000;

let kept: { at: string; clock: Clock } | null = null;
/** The trip's clock. Kept for a minute: every card asks, and to ask the browser costs more than drawing one. */
export function clockNow(): Clock {
  const at = `${Math.floor(Date.now() / MINUTE)} ${TRIP.tz}`;
  if (kept?.at !== at) kept = { at, clock: tripClock() };
  return kept.clock;
}
const asking = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
/** Tells everybody who asked, just after each full minute. One timer for all of them. */
const next = () => {
  timer = setTimeout(
    () => {
      next();
      for (const tell of [...asking]) tell();
    },
    MINUTE - (Date.now() % MINUTE) + 50,
  );
};
const everyMinute = (tell: () => void) => {
  asking.add(tell);
  if (asking.size === 1) next();
  return () => {
    asking.delete(tell);
    if (!asking.size) clearTimeout(timer);
  };
};
/** Something that depends on the time. Asked again every minute, and drawn again only when the answer is another one. */
export const useNow = <T extends string | boolean>(ask: () => T): T => useSyncExternalStore(everyMinute, ask);

/** Whether a place is open now; null: nobody knows (or it is closed for good, which its card says). */
export const stateNow = (p: Place) => (p.status === "closed" ? null : openState(openOf(p), clockNow()));
/** Hours that the app can't read, or none. (A place that is closed for good is no riddle.) */
export const hoursUnknown = (p: Place) => p.status !== "closed" && !stateNow(p);
export const isOpenNow = (p: Place) => !!stateNow(p)?.open;

/** Whether it matters what is open now: while the trip is under way, or when nobody has said when it is. */
export const useOnTheWay = () => useApp((s) => ["now", "open"].includes(when(s.trip, s.today || undefined).kind));

/** For a card, short: "Open until 23:00", "Opens 18:00", "Closed". "": nobody knows. */
export function hoursNow(p: Place): string {
  const state = stateNow(p);
  if (!state) return "";
  if (state.open) return state.until ? t("Open until {time}", { time: state.until }) : t("Open now");
  return state.next?.inDays === 0 ? t("Opens {time}", { time: state.next.at }) : t("Closed");
}

/** Whether this trip has the filter "Open now": it matters, and the hours of some place are known. */
export function useOffersOpen() {
  const places = useApp((s) => s.places);
  const onTheWay = useOnTheWay();
  return useNow(() => onTheWay && [...places.values()].some((p) => !isStay(p) && !!stateNow(p)));
}
/** While the filter is on: which places are open, as one text that changes when one opens or closes. "": it is off. */
export function useOpenPlaces() {
  const on = useApp((s) => !!s.filters[OPEN]);
  const places = useApp((s) => s.places);
  const all = useMemo(() => [...places].filter(([, p]) => openOf(p)), [places]);
  return useNow(() => (on ? all.map(([, p]) => (stateNow(p) ? +isOpenNow(p) : "?")).join("") : ""));
}

const plain = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
/** Whether somebody who types this asks for what is open now, in English or in their own language: "open", "Open now",
 *  "geöffnet". */
export function asksForOpen(typed: string): boolean {
  const asked = plain(typed);
  const own = plain(t("Open now"));
  return ["open", "open now", own, ...(own === "open now" ? [] : own.split(" "))].includes(asked);
}
