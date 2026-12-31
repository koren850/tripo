// Which places the list and map show right now: category, sub-category, filters, search and sort, computed once per
// change in App and shared through a React context.
import { createContext, useContext, useMemo } from "react";
import { useLangKey } from "../i18n";
import { useApp, type Filters, type Sort } from "../data/store";
import { byTime } from "./days";
import { useLoc } from "./locate";
import { hoursUnknown, isOpenNow, useOpenPlaces } from "./now";
import { when } from "../ui/home/when";
import {
  PHONE,
  QUICK,
  byAssistant,
  catOf,
  forWho,
  hasPos,
  hasStart,
  isGroup,
  isStay,
  walkingDistance,
  type GroupKey,
  type Place,
} from "./places";
import { useGroup, useRoster } from "./roster";
import { parseQuery, score } from "./search";

/** Whether it belongs to an open day: a place that is planned for it, or a stay of that day (one without dates: always). */
const isOnDay = (p: Place, day: string) =>
  isStay(p) ? (!p.from || p.from <= day) && (!p.to || day <= p.to) : p.day === day;
/** All filters but "Open now". */
const passesOthers = (p: Place, f: Filters, anyDay = false) =>
  (!f.who || forWho(p).includes(f.who)) &&
  (anyDay || !f.day || isOnDay(p, f.day)) &&
  QUICK.every((q) => !f[q.key] || q.test(p));
/** Filters (who it suits, by person id, the day it is planned for, what is open now, + the quick filters): apply to the
 *  list, the map and search alike; only the day not to a search, which looks at all days. */
export const passesFilters = (p: Place, f: Filters) => passesOthers(p, f) && (!f.open || isOpenNow(p));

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
      // the one that is planned first
      Number((a[1].day || "9999-99-99").replaceAll("-", "")) - Number((b[1].day || "9999-99-99").replaceAll("-", "")) ||
      yesFirst(a[1].must, b[1].must) ||
      near(a) - near(b),
};
/** Whether any place of the trip has stars: else there is no order by them. */
export function useRated() {
  const places = useApp((s) => s.places);
  return useMemo(() => [...places.values()].some((p) => !isStay(p) && typeof p.rating === "number"), [places]);
}
/** The orders this trip can be sorted by. The nearest first: when there is somewhere to measure from, and to. */
export function useOrders(): Sort[] {
  const places = useApp((s) => s.places);
  const group = useGroup();
  const rated = useRated();
  useLoc((s) => s.from); // the phone's position is one to measure from
  const start = !!PHONE.at || hasStart();
  const near = useMemo(() => start && [...places.values()].some((p) => !isStay(p) && hasPos(p)), [places, start]);
  return [
    ...(near ? ["near" as const] : []),
    ...(rated ? ["rating" as const] : []),
    ...(group ? ["want" as const] : []),
  ];
}
/** The order of the list: the one this phone chose, or the first that this trip can be sorted by. */
export function useSort(): Sort {
  const chosen = useApp((s) => s.sort);
  const orders = useOrders();
  return orders.includes(chosen) ? chosen : (orders[0] ?? "near");
}
/** Whether the trip is over: what was done is no longer out of the way then, it is what the trip was. */
export const useIsOver = () => useApp((s) => when(s.trip, s.today || undefined).kind === "past");

/** The list in its two parts: what is still to do, and what is done, which waits folded at the end. A search shows what it
 *  found and a day all of it, done or not, but today what comes next is on top; and nothing is folded away when the trip is
 *  over, or when there is nothing else. over: useIsOver(). */
export function inParts(
  rows: Row[],
  { q, day, today, over }: { q: string; day: unknown; today: string; over: boolean },
) {
  const isWhole = !!q || (!!day && day !== today) || over;
  const folds = !isWhole && rows.some(([, p]) => !p.done);
  return {
    open: folds ? rows.filter(([, p]) => !p.done) : rows,
    done: folds ? rows.filter(([, p]) => p.done) : [],
    allDone: !isWhole && !folds && rows.length > 0,
  };
}

/** unknown: how many places "Open now" leaves out because nobody knows their hours. others: how many would show
 *  without the open day. */
type Visible = { rows: Row[]; query: ReturnType<typeof parseQuery>; unknown: number; others: number };
/** Filled in by App; read it with useVisible. */
export const VisibleContext = createContext<Visible>({ rows: [], query: parseQuery(""), unknown: 0, others: 0 });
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
  const openPlaces = useOpenPlaces(); // another text when one of them opens or closes
  const over = useIsOver();
  return useMemo(() => {
    const searching = query.words.length > 0;
    const scores = new Map<string, number>();
    const distances = new Map<string, number>();
    const rows: Row[] = [];
    let unknown = 0;
    let others = 0;
    for (const [id, p] of places) {
      if (isStay(p) && !searching) continue; // (the list is of where to go; a search finds also where one sleeps)
      if (hideDone && p.done) continue;
      if (hideClaude && byAssistant(p) && cat !== "claude") continue;
      if (!passesOthers(p, filters, searching)) {
        const onlyDay = !!filters.day && inCategory(p, cat, sub) && passesFilters(p, { ...filters, day: "" });
        if (onlyDay) others++;
        continue;
      }
      if (searching) {
        // (a search looks in all categories)
        const points = score(p, query);
        if (!points) continue;
        scores.set(id, points);
      } else if (!inCategory(p, cat, sub)) continue;
      if (filters.open && !isOpenNow(p)) {
        if (hoursUnknown(p)) unknown++;
        continue;
      }
      rows.push([id, p]);
    }
    for (const [id, p] of rows) distances.set(id, walkingDistance(p) ?? UNKNOWN);
    const by: By = { near: ([id]) => distances.get(id)!, wants: (id) => marks?.get(id)?.length || 0 };
    const order = ORDER[cat === "book" && !searching ? "book" : sortBy](by);
    const points = ([id]: Row) => scores.get(id) || 0; // all 0 without a search
    // Done places sink; those of an open day stay where they were in it, and after the trip they are as good as the others.
    const first = (a: Row, b: Row) => {
      if (filters.day && !searching) return byTime(a[1], b[1]);
      return over ? 0 : yesLast(a[1].done, b[1].done);
    };
    rows.sort((a, b) => points(b) - points(a) || first(a, b) || order(a, b));
    return { rows, query, unknown, others };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    places,
    cat,
    sub,
    filters,
    sortBy,
    marks,
    query,
    hideDone,
    hideClaude,
    homeId,
    from,
    lang,
    people,
    openPlaces,
    over,
  ]);
}
