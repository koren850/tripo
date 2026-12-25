// What needs the admin: worked out from the numbers of the trips, the most pressing first. The words are in Overview.tsx.
import type { HomeItem } from "../useTrips";
import { dayAfter, daysBetween, daysLeft, today } from "../when";
import { isKnown, type MaybeNumbers } from "./numbers";

/** From so much of the room a trip has it is nearly full. */
export const FULL = 0.8;
const OVER_DAYS = 30; // after its last day a trip is likely done with
const ERASED_SOON = 7; // days before a deleted trip is erased

/** One thing to look at. trip: which it is about, or none for the admin's own access. n: a number that goes with it. */
export type Matter =
  | { kind: "unreachable" | "noOwner" | "importing" | "over"; trip: HomeItem }
  | { kind: "full" | "refused" | "erased"; trip: HomeItem; n: number }
  | { kind: "onePasskey" };

/** passkeys: how many the admin has; undefined while that isn't known. */
export function mattersOf(
  trips: HomeItem[],
  numbersOf: (id: string) => MaybeNumbers | undefined,
  passkeys: number | undefined,
  now = Date.now(),
): Matter[] {
  const found: [number, Matter][] = []; // with its rank
  const day = today(new Date(now));
  for (const trip of trips) {
    const numbers = numbersOf(trip.id);
    const add = (rank: number, matter: Matter) => found.push([rank, matter]);
    if (trip.status === "deleted") {
      const left = daysLeft(trip.deleted_at, now);
      if (left <= ERASED_SOON) add(6, { kind: "erased", trip, n: left });
      continue;
    }
    if (numbers?.failed) add(0, { kind: "unreachable", trip });
    if (!isKnown(numbers)) continue;
    if (!numbers.owners && !numbers.waiting) add(1, { kind: "noOwner", trip });
    if (numbers.importing) add(2, { kind: "importing", trip });
    if (numbers.bytes > FULL * numbers.limit)
      add(3, { kind: "full", trip, n: Math.floor((100 * numbers.bytes) / numbers.limit) });
    if (numbers.refused) add(4, { kind: "refused", trip, n: numbers.refused });
    const last = numbers.end || numbers.start;
    if (trip.status === "active" && last && daysBetween(dayAfter(last, OVER_DAYS), day) > 0)
      add(7, { kind: "over", trip });
  }
  if (passkeys === 1) found.push([5, { kind: "onePasskey" }]);
  return found.sort((a, b) => a[0] - b[0]).map(([, matter]) => matter);
}
