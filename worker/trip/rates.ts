// How often one device or assistant may ask a trip for something.
import { DAY_MS } from "../../lib/util.ts";

/** How much one device or connector may do in a minute and in a day: changes (a change writes about 10 rows, and the
 *  free plan has 100,000 a day for all trips together), an assistant's tool calls (one with many
 *  places counts each of them), and searches of the history (each
 *  may read all of it). The app keeps a change that is refused and sends it later. */
export const RATES = {
  device: { minute: 300, day: 5000 },
  assistant: { minute: 600, day: 5000 },
  search: { minute: 60, day: 1000 },
};

/** The counts for RATES, in memory only. Lost when the object sleeps, which is fine: what never stops asking keeps
 *  it awake. */
export class Rates {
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
  /** `more` more under this key: how many it are now. They start again after `span` ms. */
  count(key: string, span: number, now: number, more = 1) {
    let count = this.counts.get(key);
    if (!count || count.until <= now) {
      this.forgetOld(now);
      count = { n: 0, until: now + span };
      this.counts.set(key, count);
    }
    return (count.n += more);
  }
  forgetOld(now: number) {
    if (this.counts.size <= 500) return;
    for (const [key, count] of this.counts) if (count.until <= now) this.counts.delete(key);
  }
}
