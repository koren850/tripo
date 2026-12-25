// Which places the list and map show right now: category, sub-category, filters, search and sort, computed once per
// change in App and shared through a React context.
import { createContext, useContext, useMemo } from "react";
import { useLangKey } from "../i18n";
import { useApp, type Filters, type Sort } from "../data/store";
import { byTime } from "./days";
import { useLoc } from "./locate";
import {
  QUICK,
  byAssistant,
  catOf,
  forWho,
  isGroup,
  isStay,
  walkingDistance,
  type GroupKey,
  type Place,
} from "./places";
import { useGroup, useRoster } from "./roster";
import { parseQuery, score } from "./search";

/** Filters (who it suits, by person id, the day it is planned for, + the quick filters): apply to the list, the map and search alike. */
export const passesFilters = (p: Place, f: Filters) =>
  (!f.who || forWho(p).includes(f.who)) && (!f.day || p.day === f.day) && QUICK.every((q) => !f[q.key] || q.test(p));

/** [id, place] */
export type Row = [string, Place];
/** What the orders need to know. near: how far, in metres. wants: how many people want to go. */
type By = { near: (row: Row) => number; wants: (id: string) => number };
/** For sorting: yes comes before no, or after it. */
const yesFirst = (a: unknown, b: unknown) => Number(!!b) - Number(!!a);
const yesLast = (a: unknown, b: unknown) => Number(!!a) - Number(!!b);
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
      wants(b[0]) - wants(a[0]) || yesFirst(a[1].must, b[1].must) || near(a) - near(b),
  book:
    ({ near }) =>
    (a, b) =>
      yesLast(a[1].booked, b[1].booked) || // still to book: first
      (a[1].bookPri ?? 9) - (b[1].bookPri ?? 9) ||
      yesFirst(a[1].must, b[1].must) ||
      near(a) - near(b),
};
/** Whether any place of the trip has stars: else there is no order by them. */
export function useRated() {
  const places = useApp((s) => s.places);
  return useMemo(() => [...places.values()].some((p) => !isStay(p) && typeof p.rating === "number"), [places]);
}
/** The order of the list: the one this phone chose, or the nearest first when this trip can't be sorted by that. */
export function useSort(): Sort {
  const chosen = useApp((s) => s.sort);
  const group = useGroup();
  const rated = useRated();
  const can = { near: true, want: group, rating: rated }[chosen];
  return can ? chosen : "near";
}

type Visible = { rows: Row[]; query: ReturnType<typeof parseQuery> };
/** Filled in by App; read it with useVisible. */
export const VisibleContext = createContext<Visible>({ rows: [], query: parseQuery("") });
/** The visible places, computed once in App and shared (map, list header and list). */
export const useVisible = () => useContext(VisibleContext);

/** The places of each chip that is no category. */
const GROUPS: Record<GroupKey, (p: Place) => boolean> = {
  all: () => true,
  must: (p) => !!p.must,
  book: (p) => !!p.book,
  claude: byAssistant,
};
/** Whether a place belongs to the open chips. (A hidden category's places show under the first.) */
const inCategory = (p: Place, cat: string, sub: string) =>
  (isGroup(cat) ? GROUPS[cat](p) : catOf(p.cat) === cat) && (!sub || p.sub === sub);
/** Further than anything: a place whose distance isn't known comes last. */
const UNKNOWN = 9e9;

/** The places the list and the map show, sorted, plus search scores. Call once (App). */
export function useComputeVisible(): Visible {
  const sortBy = useSort();
  const marks = useApp((s) => (sortBy === "want" ? s.marks : null)); // only then does a mark change the order
  const places = useApp((s) => s.places);
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const filters = useApp((s) => s.filters);
  const q = useApp((s) => s.q);
  const hideDone = useApp((s) => s.hideDone);
  const hideClaude = useApp((s) => s.hideClaude && s.assistant);
  const homeId = useApp((s) => s.homeId);
  const lang = useLangKey();
  const people = useRoster(); // a search finds places by the names of the people they suit
  const from = useLoc((s) => s.from); // walkingDistance() measures from the phone while its location shows
  const query = useMemo(() => parseQuery(q), [q]);
  return useMemo(() => {
    const searching = query.words.length > 0;
    const scores = new Map<string, number>();
    const distances = new Map<string, number>();
    const rows: Row[] = [];
    for (const [id, p] of places) {
      if (isStay(p)) continue;
      if (hideDone && p.done) continue;
      if (hideClaude && byAssistant(p) && cat !== "claude") continue;
      if (!passesFilters(p, filters)) continue;
      if (searching) {
        // (a search looks in all categories)
        const points = score(p, query);
        if (!points) continue;
        scores.set(id, points);
      } else if (!inCategory(p, cat, sub)) continue;
      rows.push([id, p]);
    }
    for (const [id, p] of rows) distances.set(id, walkingDistance(p) ?? UNKNOWN);
    const by: By = { near: ([id]) => distances.get(id)!, wants: (id) => marks?.get(id)?.length || 0 };
    const order = ORDER[cat === "book" && !searching ? "book" : sortBy](by);
    const points = ([id]: Row) => scores.get(id) || 0; // all 0 without a search
    // Done places sink; those of an open day stay where they were in it.
    const first = filters.day
      ? (a: Row, b: Row) => byTime(a[1], b[1])
      : (a: Row, b: Row) => yesLast(a[1].done, b[1].done);
    rows.sort((a, b) => points(b) - points(a) || first(a, b) || order(a, b));
    return { rows, query };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, cat, sub, filters, sortBy, marks, query, hideDone, hideClaude, homeId, from, lang, people]);
}
