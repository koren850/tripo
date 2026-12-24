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
/** The most important one: done, then closed, booked, to book, to check. */
export function statusOf(p: Place): Status | null {
  const key = p.done
    ? "done"
    : p.status === "closed"
      ? "closed"
      : p.booked
        ? "booked"
        : p.book
          ? "book"
          : p.status === "check"
            ? "check"
            : null;
  return key && { key, label: ALL[key][0], cls: ALL[key][1] };
}
