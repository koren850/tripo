// The changes of the last days, for the picture in Settings → Numbers and storage.
import type { Stats } from "../../data/sync";

const DAY = 86_400_000;
type Day = Stats["days"][number];

/** The last `many` days up to today, oldest first. The server counts days by UTC and names only those on which something
 *  happened: the others are filled in with nothing. */
export function lastDays(days: Day[], now: number, many = 14): Day[] {
  const byDay = new Map(days.map((day) => [day.day, day]));
  return Array.from({ length: many }, (_, i) => {
    const day = new Date(now - (many - 1 - i) * DAY).toISOString().slice(0, 10);
    return byDay.get(day) || { day, changes: 0, signins: 0, blocked: 0 };
  });
}
