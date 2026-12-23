// Which places the list and map show right now: category, sub-category, filters, search and sort, computed once per
// change in App and shared through a React context.
import { useLangKey } from "../i18n";
import { createContext, useContext, useMemo } from "react";
import { useApp } from "../data/store";
import { parseQuery, score } from "./search";
import { walk, type Place, isStay, forWho, byAssistant, QUICK, catOf } from "./places";
import { useLoc } from "./locate";
import { useRoster } from "./roster";
import type { Fx } from "../data/store";

/** Filters (who it suits, by person id, + the quick filters): apply to the list, the map and search alike. */
export const passFx = (p: Place, f: Fx) => (!f.who || forWho(p).includes(f.who)) && QUICK.every((q) => !f[q.k] || q.test(p));

export type Row = [string, Place];
type Visible = { rows: Row[]; query: ReturnType<typeof parseQuery> };
export const VisibleContext = createContext<Visible>({ rows: [], query: parseQuery("") });
/** The visible places, computed once in App and shared (map, list header and list). */
export const useVisible = () => useContext(VisibleContext);

/** The places the list and the map show, sorted, plus search scores. Call once (App). */
export function useComputeVisible(): Visible {
  const sortBy = useApp((s) => s.sort);
  const places = useApp((s) => s.places), cat = useApp((s) => s.cat), sub = useApp((s) => s.sub), fx = useApp((s) => s.fx), q = useApp((s) => s.q);
  const hideDone = useApp((s) => s.hideDone), hideClaude = useApp((s) => s.hideClaude), homeId = useApp((s) => s.homeId), lang = useLangKey();
  const people = useRoster(); // a search finds places by the names of the people they suit
  const from = useLoc((s) => s.from); // walk() measures from the phone while its location shows
  const query = useMemo(() => parseQuery(q), [q]);
  return useMemo(() => {
    const scores = new Map<string, number>(), dist = new Map<string, number>();
    const rows: Row[] = [];
    for (const [id, p] of places) {
      if (isStay(p)) continue;
      if (hideDone && p.done) continue;
      if (hideClaude && byAssistant(p) && cat !== "claude") continue;
      if (!passFx(p, fx)) continue;
      if (query.words.length) { const sc = score(p, query); if (!sc) continue; scores.set(id, sc); rows.push([id, p]); continue; }
      if (cat === "must" && !p.must) continue;
      if (cat === "book" && !p.book) continue;
      if (cat === "claude" && !byAssistant(p)) continue;
      if (!["all", "must", "book", "claude"].includes(cat) && catOf(p.cat) !== cat) continue; // (a hidden category's places show under the first)
      if (sub && p.sub !== sub) continue;
      rows.push([id, p]);
    }
    for (const [id, p] of rows) dist.set(id, walk(p) ?? 9e9);
    const near = ([ia]: Row, [ib]: Row) => dist.get(ia)! - dist.get(ib)!;
    const book = ([, a]: Row, [, b]: Row) => (+!!a.booked - +!!b.booked) || ((a.bookPri ?? 9) - (b.bookPri ?? 9)) || (+!!b.must - +!!a.must);
    const top = ([ia, a]: Row, [ib, b]: Row) => ((b.rating ?? 0) - (a.rating ?? 0)) || ((b.ratingCount ?? 0) - (a.ratingCount ?? 0)) || near([ia, a], [ib, b]);
    const order = cat === "book" && !query.words.length ? book : sortBy === "rating" ? top : near;
    const base = (x: Row, y: Row) => (+!!x[1].done - +!!y[1].done) || order(x, y); // done places sink
    rows.sort(query.words.length ? (x, y) => ((scores.get(y[0]) || 0) - (scores.get(x[0]) || 0)) || base(x, y) : base);
    return { rows, query };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cat, sub, fx, sortBy, query, hideDone, hideClaude, homeId, from, lang, people]);
}
