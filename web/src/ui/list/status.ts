// The one thing a card says about a place besides what and where it is: what matters most for going there.
import { isBookingInDoubt } from "../../../../lib/booking.ts";
import type { Place } from "../../lib/places";
import { t, tk } from "../../i18n";

/** The one thing a card says about a place's state. */
export type Status = { key: "done" | "closed" | "book" | "booked" | "rebook" | "check"; label: string; cls: string };
const ALL: Record<Status["key"], [label: string, cls: string]> = {
  done: [tk("Been there"), "b-done"],
  closed: [tk("Closed"), "b-check"],
  book: [tk("Book ahead"), "b-book"],
  booked: [tk("Booked"), "b-booked"],
  rebook: [tk("Check the booking"), "b-check"], // (its place has moved to another day)
  check: [tk("Check the details"), "b-check"],
};
const BY_HAND = tk("Added by us, not verified yet.");
/** Whether something about this place is said not to be confirmed. What people added themselves is not doubted: older
 *  versions of the app wrote that on each of them, in the language of whoever added it. */
export const needsCheck = (p: Place) => p.status === "check" && p.note !== BY_HAND && p.note !== t(BY_HAND);
/** Which one matters most: done, then closed, booked, to book, to check. */
function mostImportant(p: Place): Status["key"] | null {
  if (p.done) return "done";
  if (p.status === "closed") return "closed";
  if (p.booked) return isBookingInDoubt(p) ? "rebook" : "booked";
  if (p.book) return "book";
  return needsCheck(p) ? "check" : null;
}
/** What the card of this place says, if anything. */
export function statusOf(p: Place): Status | null {
  const key = mostImportant(p);
  return key && { key, label: ALL[key][0], cls: ALL[key][1] };
}
