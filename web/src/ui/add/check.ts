// What stands in the way of saving the place form, one thing at a time: the first is said at its field, which gets the focus.
import { mayEdit } from "../../lib/roster";
import { TRIP } from "../../lib/trip";
import { dateSlip, type Slip } from "./dates";
import { unreadable, type Values } from "./formValues";

/** The fields for a day or a time. */
export type DateField = Slip["at"];
/** What is wrong, and in which field. "unreadable": one of the trip's own fields (by its key) that isn't a number, or
 *  "bookurl" or "link-<n>", which isn't a link. */
export type Problem =
  | { field: "name" | "cat"; why: "missing" }
  | { field: DateField; why: Slip["why"] }
  | { field: string; why: "unreadable" };

/** The first thing that is wrong, or null. opened: what the form held when it was opened; what was stored like that before
 *  doesn't stand in the way. half: the date and time fields that hold only a part of one (their value reads as empty). */
export function firstProblem(now: Values, opened: Values, role: string, half: DateField[] = []): Problem | null {
  const { f: form } = now;
  const isStay = form.cat === "stay";
  const halfTyped = (...fields: DateField[]) => fields.find((field) => half.includes(field));
  if (!form.name.trim()) return { field: "name", why: "missing" };
  if (!form.cat) return { field: "cat", why: "missing" }; // (a new place starts without one)
  if (isStay && mayEdit(role)) {
    const date = halfTyped("from", "to");
    if (date) return { field: date, why: "half" };
    const slip = dateSlip(form, opened.f.cat === "stay" ? opened.f : { from: "", to: "" }, TRIP);
    if (slip) return { field: slip.at, why: slip.why };
  }
  const bad = mayEdit(role) ? unreadable(now, opened) : undefined;
  if (bad) return { field: bad, why: "unreadable" };
  const plan = isStay ? undefined : halfTyped("day", "time");
  return plan ? { field: plan, why: "half" } : null;
}

/** The id of the field that a problem is about. */
export const inputOf = ({ field, why }: Problem) =>
  why === "unreadable" && !/^(bookurl|link-\d+)$/.test(field) ? `f-x-${field}` : `f-${field}`;

/** The problem, if it is about one of these dates or times. */
export function slipIn(problem: Problem | null, ...fields: DateField[]): Slip | null {
  if (!problem || problem.why === "missing" || problem.why === "unreadable") return null;
  return fields.includes(problem.field) ? { at: problem.field, why: problem.why } : null;
}
