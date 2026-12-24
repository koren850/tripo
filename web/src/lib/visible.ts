// Which places the list and map show right now: category, sub-category, filters, search and sort, computed once per
// change in App and shared through a React context.
import { useLangKey } from "../i18n";
import { createContext, useContext, useMemo } from "react";
import { useApp } from "../data/store";
import { parseQuery, score } from "./search";
import { walk, type Place, isStay, forWho, byAssistant, QUICK, catOf } from "./places";
import { useLoc } from "./locate";
import { useGroup, useRoster } from "./roster";
import type { Fx, Sort } from "../data/store";

/** Filters (who it suits, by person id, + the quick filters): apply to the list, the map and search alike. */
export const passFx = (p: Place, f: Fx) =>
  (!f.who || forWho(p).includes(f.who)) && QUICK.every((q) => !f[q.k] || q.test(p));

/** [id, place] */
export type Row = [string, Place];
type By = { near: (r: Row) => number; wants: (id: string) => number };
/** The orders of the list. Every one ends with the distance, so equal places never jump around. */
export const ORDER: Record<Sort | "book", (by: By) => (a: Row, b: Row) => number> = {
  near:
    ({ near }) =>
    (a, b) =>
      near(a) - near(b),
  rating:
    ({ near }) =>
    (a, b) =>
      (b[1].rating ?? 0) - (a[1].rating ?? 0) || (b[1].ratingCount ?? 0) - (a[1].ratingCount ?? 0) || near(a) - near(b),
  want:
    ({ near, wants }) =>
    (a, b) =>
      wants(b[0]) - wants(a[0]) || +!!b[1].must - +!!a[1].must || near(a) - near(b),
  book:
    ({ near }) =>
    (a, b) =>
      +!!a[1].booked - +!!b[1].booked ||
      (a[1].bookPri ?? 9) - (b[1].bookPri ?? 9) ||
      +!!b[1].must - +!!a[1].must ||
      near(a) - near(b),
};
type Visible = { rows: Row[]; query: ReturnType<typeof parseQuery> };
/** Filled in by App; read it with useVisible. */
export const VisibleContext = createContext<Visible>({ rows: [], query: parseQuery("") });
/** The visible places, computed once in App and shared (map, list header and list). */
export const useVisible = () => useContext(VisibleContext);

/** The places the list and the map show, sorted, plus search scores. Call once (App). */
export function useComputeVisible(): Visible {
  const group = useGroup();
  const chosen = useApp((s) => s.sort);
  const sortBy = chosen === "want" && !group ? "near" : chosen;
  const marks = useApp((s) => (sortBy === "want" ? s.marks : null)); // only then does a mark change the order
  const places = useApp((s) => s.places);
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const fx = useApp((s) => s.fx);
  const q = useApp((s) => s.q);
  const hideDone = useApp((s) => s.hideDone);
  const hideClaude = useApp((s) => s.hideClaude && s.assistant);
  const homeId = useApp((s) => s.homeId);
  const lang = useLangKey();
  const people = useRoster(); // a search finds places by the names of the people they suit
  const from = useLoc((s) => s.from); // walk() measures from the phone while its location shows
  const query = useMemo(() => parseQuery(q), [q]);
  return useMemo(() => {
    const scores = new Map<string, number>();
    const dist = new Map<string, number>();
    const rows: Row[] = [];
    for (const [id, p] of places) {
      if (isStay(p)) continue;
      if (hideDone && p.done) continue;
      if (hideClaude && byAssistant(p) && cat !== "claude") continue;
      if (!passFx(p, fx)) continue;
      if (query.words.length) {
        const sc = score(p, query);
        if (!sc) continue;
        scores.set(id, sc);
        rows.push([id, p]);
        continue;
      }
      if (cat === "must" && !p.must) continue;
      if (cat === "book" && !p.book) continue;
      if (cat === "claude" && !byAssistant(p)) continue;
      if (!["all", "must", "book", "claude"].includes(cat) && catOf(p.cat) !== cat) continue; // (a hidden category's places show under the first)
      if (sub && p.sub !== sub) continue;
      rows.push([id, p]);
    }
    for (const [id, p] of rows) dist.set(id, walk(p) ?? 9e9);
    const by: By = { near: ([id]) => dist.get(id)!, wants: (id) => marks?.get(id)?.length || 0 };
    const order = ORDER[cat === "book" && !query.words.length ? "book" : sortBy](by);
    const base = (x: Row, y: Row) => +!!x[1].done - +!!y[1].done || order(x, y); // done places sink
    rows.sort(query.words.length ? (x, y) => (scores.get(y[0]) || 0) - (scores.get(x[0]) || 0) || base(x, y) : base);
    return { rows, query };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cat, sub, fx, sortBy, marks, query, hideDone, hideClaude, homeId, from, lang, people]);
}
