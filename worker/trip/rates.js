// How often one device or assistant may ask a trip for something.
import { DAY_MS } from "../../lib/util.js";

/** How much one device or connector may do in a minute and in a day: changes (a change writes about 10 rows, and the free
 *  plan has 100,000 a day for all trips together), an assistant's tool calls, and searches of the history (each may read
 *  all of it). The app keeps a change that is refused and sends it later. */
export const RATES = {
  device: { minute: 300, day: 5000 },
  assistant: { minute: 600, day: 5000 },
  search: { minute: 60, day: 1000 },
};

/** The counts for RATES, in memory only. Lost when the object sleeps, which is fine: what never stops asking keeps it awake. */
export class Rates {
  /** @type {Map<string, {n: number, until: number}>} */
  counts = new Map();

  /**
   * Count one more. Whether that is over RATES.
   * @param {keyof typeof RATES} kind @param {string} who @param {number} now
   */
  isOver(kind, who, now) {
    const { minute, day } = RATES[kind];
    // what the minute refuses doesn't count for the day
    return (
      this.count(`${kind} minute ${who}`, 60_000, now) > minute || this.count(`${kind} day ${who}`, DAY_MS, now) > day
    );
  }
  /**
   * One more under this key: how many it are now. They start again after `span` ms.
   * @param {string} key @param {number} span @param {number} now
   */
  count(key, span, now) {
    let count = this.counts.get(key);
    if (!count || count.until <= now) {
      this.forgetOld(now);
      count = { n: 0, until: now + span };
      this.counts.set(key, count);
    }
    return ++count.n;
  }
  /** @param {number} now */
  forgetOld(now) {
    if (this.counts.size <= 500) return;
    for (const [key, count] of this.counts) if (count.until <= now) this.counts.delete(key);
  }
}
