// Finding a trip among many: the search, the choice by state, and the order.
import type { HomeItem } from "../useTrips";
import { isKnown, type MaybeNumbers } from "./numbers";

export type State = "all" | "active" | "archived" | "deleted";
export type Order = "active" | "name" | "date" | "size";
type NumbersOf = (id: string) => MaybeNumbers | undefined;

/** Which state a trip counts as. One that can't be reached is still an active one. */
export const stateOf = ({ status }: HomeItem): Exclude<State, "all"> =>
  status === "archived" || status === "deleted" ? status : "active";

/** Without capitals and accents: "Malaga" finds "Málaga". */
const plain = (text: string) => text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase();
/** Every word of the search is in the trip's name, address or city, in any of its languages. */
function fits(trip: HomeItem, query: string) {
  const names = Object.values(trip.local || {}).flatMap((local) => [local?.title, local?.city]);
  const text = plain([trip.name, trip.slug, trip.city, ...names].filter(Boolean).join(" "));
  return plain(query)
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/** "all" is all but the deleted ones, unless one searches: then it is easy to have forgotten that it was deleted. */
export function findTrips(
  trips: HomeItem[],
  numbersOf: NumbersOf,
  { query, state, order }: { query: string; state: State; order: Order },
) {
  const searching = query.trim() !== "";
  const number = (trip: HomeItem, key: "active_at" | "bytes") => {
    const numbers = numbersOf(trip.id);
    return (isKnown(numbers) && numbers[key]) || 0;
  };
  /** A trip that was just made counts as used then: nobody has opened it yet, but it is what the admin looks for. */
  const lastUse = (trip: HomeItem) => Math.max(number(trip, "active_at"), trip.created_at || 0);
  const byName = (a: HomeItem, b: HomeItem) => (a.name || "").localeCompare(b.name || "");
  const compare: Record<Order, (a: HomeItem, b: HomeItem) => number> = {
    active: (a, b) => lastUse(b) - lastUse(a),
    name: byName,
    date: (a, b) => (b.start || "").localeCompare(a.start || ""), // (without dates: last)
    size: (a, b) => number(b, "bytes") - number(a, "bytes"),
  };
  return trips
    .filter((trip) => (state === "all" ? searching || stateOf(trip) !== "deleted" : stateOf(trip) === state))
    .filter((trip) => !searching || fits(trip, query.trim()))
    .sort((a, b) => compare[order](a, b) || byName(a, b));
}
