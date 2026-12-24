// The one thing a card says about a place besides what and where it is: what matters most for going there.
import type { Place } from "../../lib/places";
import { tk } from "../../i18n";

/** The one thing a card says about a place's state. */
export type Status = { key: "done" | "closed" | "book" | "booked" | "check"; label: string; cls: string };
const ALL: Record<Status["key"], [label: string, cls: string]> = {
  done: [tk("Done"), "b-done"],
  closed: [tk("Closed"), "b-check"],
  book: [tk("Book ahead"), "b-book"],
  booked: [tk("Booked"), "b-booked"],
  check: [tk("Double-check"), "b-check"],
};
/** Which one matters most: done, then closed, booked, to book, to check. */
function mostImportant(p: Place): Status["key"] | null {
  if (p.done) return "done";
  if (p.status === "closed") return "closed";
  if (p.booked) return "booked";
  if (p.book) return "book";
  return p.status === "check" ? "check" : null;
}
/** What the card of this place says, if anything. */
export function statusOf(p: Place): Status | null {
  const key = mostImportant(p);
  return key && { key, label: ALL[key][0], cls: ALL[key][1] };
}
