// How often one device or assistant may ask a trip for something.
import type { DB } from "../../lib/schema.ts";
import { DAY_MS } from "../../lib/util.ts";
import { getMeta, setMeta } from "./db.ts";

/** How much one device or connector may do in a minute and in a day: changes (a change writes about 10 rows, and the
 *  free plan has 100,000 a day for all trips together), an assistant's tool calls (one with many
 *  places counts each of them), and searches of the history (each
 *  may read all of it). The app keeps a change that is refused and sends it later. */
export const RATES = {
  device: { minute: 600, day: 5000 }, // (an import on a phone sends up to 500 places, one after the other)
  assistant: { minute: 600, day: 5000 },
  search: { minute: 60, day: 1000 },
  read: { minute: 600, day: 20_000 }, // everything else that is asked, but for single photos
};

const SAVE_EVERY = 100;
const SAVED = "rate:"; // meta: "rate:device day <session>" → {n, until}

/** The counts for RATES, in memory. A day's count is also saved, once every SAVE_EVERY: the object may sleep many times
 *  a day, and would start again from nothing. */
export class Rates {
  db?: DB;
  constructor(db?: DB) {
    this.db = db;
  }
  counts: Map<string, { n: number; until: number }> = new Map();

  /** Count n more. Whether that is over RATES. */
  isOver(kind: keyof typeof RATES, who: string, now: number, n = 1) {
    const { minute, day } = RATES[kind];
    // what the minute refuses doesn't count for the day
    return (
      this.count(`${kind} minute ${who}`, 60_000, now, n) > minute ||
      this.count(`${kind} day ${who}`, DAY_MS, now, n) > day
    );
  }
  /** Counts `more` more under this key, and answers the new number. The count begins again after `span` ms. */
  count(key: string, span: number, now: number, more = 1) {
    let count = this.counts.get(key);
    if (!count || count.until <= now) {
      this.forgetOld(now);
      count = this.saved(key, span, now) ?? { n: 0, until: now + span };
      this.counts.set(key, count);
    }
    const before = count.n;
    count.n += more;
    const isDue = Math.floor(before / SAVE_EVERY) !== Math.floor(count.n / SAVE_EVERY);
    if (this.db && span >= DAY_MS && isDue) setMeta(this.db, SAVED + key, JSON.stringify(count));
    return count.n;
  }
  /** A day's count from before the object slept, if that day isn't over. */
  private saved(key: string, span: number, now: number): { n: number; until: number } | null {
    if (!this.db || span < DAY_MS) return null;
    const count = JSON.parse(getMeta(this.db, SAVED + key) || "null");
    return count?.until > now ? count : null;
  }
  /** Remove the saved counts of days that are over. */
  static purge(db: DB, now: number) {
    db.run("DELETE FROM meta WHERE substr(k, 1, ?) = ? AND json_extract(v, '$.until') <= ?", SAVED.length, SAVED, now);
  }
  forgetOld(now: number) {
    if (this.counts.size <= 500) return;
    for (const [key, count] of this.counts) if (count.until <= now) this.counts.delete(key);
  }
}
