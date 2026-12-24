// The dates of a stay, checked before saving: what the server would refuse or the form would have to drop is said instead.
export type Dates = { from: string; to: string };
/** day, time: when a place is planned; only half typed.
 *  order: the check-out is before the check-in · alone: a check-out without a check-in · outside: not a day of the trip */
export type Slip = { at: "from" | "to" | "day" | "time"; why: "order" | "alone" | "outside" | "half" };

/** was: the dates when the form was opened. What someone saved earlier does not stand in the way of another change. */
export function dateSlip(now: Dates, was: Dates, trip: { start?: string; end?: string }): Slip | null {
  if (now.from === was.from && now.to === was.to) return null;
  if (now.to && !now.from) return { at: "from", why: "alone" };
  if (now.from && now.from !== was.from && ((trip.start && now.from < trip.start) || (trip.end && now.from > trip.end)))
    return { at: "from", why: "outside" };
  return now.to && now.to < now.from ? { at: "to", why: "order" } : null;
}
