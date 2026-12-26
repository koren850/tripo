// The plan, day by day (web/src/lib/days.ts): which days there are, the order of one, and where one sleeps that night.
// Invented places only.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(/(^|\/)i18n$/.test(s) ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
const { useApp, filterCount, NO_FILTERS } = await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { byTime, dayTile, isDate, longDay, planDays, stayOn } = await import("../../web/src/lib/days.ts");
const { passesFilters } = await import("../../web/src/lib/visible.ts");

const place = (/** @type {any} */ more) => ({ name: "Tasca Azul", cat: "food", ...more });
const stay = (/** @type {any} */ more) => ({ name: "Casa Azul", cat: "stay", ...more });
const TRIP = { start: "2027-04-10", end: "2027-04-15" };
const LONG = { start: "2027-04-10", end: "2027-04-24" }; // 15 days: a day too many for a row of all of them
const WHOLE = [10, 11, 12, 13, 14, 15].map((n) => `2027-04-${n}`);

test("the days with plans, each once and in order", () => {
  const places = [{ day: "2027-04-14" }, { day: "2027-04-11" }, { day: "2027-04-14" }, {}].map(place);
  assert.deepEqual(planDays(places, LONG, "2027-04-01"), ["2027-04-11", "2027-04-14"]);
  assert.deepEqual(planDays(places, {}, "2027-04-12"), ["2027-04-11", "2027-04-14"], "a trip without dates");
});

test("with a plan, a trip of up to 14 days shows all of its days, the empty ones too", () => {
  assert.deepEqual(planDays([place({ day: "2027-04-14" })], TRIP, "2027-04-01"), WHOLE);
  assert.deepEqual(planDays([place({ day: "2027-04-18" })], TRIP, ""), [...WHOLE, "2027-04-18"], "one outside, too");
  assert.equal(planDays([place({ day: "2027-04-14" })], { ...LONG, end: "2027-04-23" }, "").length, 14);
  assert.deepEqual(planDays([place({ day: "2027-04-14" })], { start: "2027-04-15", end: "2027-04-10" }, ""), [
    "2027-04-14",
  ]);
  assert.deepEqual(planDays([place({}), stay({ from: "2027-04-10" })], TRIP, "2027-04-12"), [], "nothing planned");
});

test("today is among them while the trip is under way, but not alone", () => {
  const places = [place({ day: "2027-04-14" })];
  assert.deepEqual(planDays(places, LONG, "2027-04-10"), ["2027-04-10", "2027-04-14"]);
  assert.deepEqual(planDays(places, LONG, "2027-04-14"), ["2027-04-14"]);
  assert.deepEqual(planDays(places, LONG, "2027-04-24"), ["2027-04-14", "2027-04-24"]);
  assert.deepEqual(planDays(places, LONG, "2027-04-25"), ["2027-04-14"]);
  assert.deepEqual(planDays(places, { start: "2027-04-10" }, "2027-04-11"), ["2027-04-14"], "no end: one day long");
  assert.deepEqual(planDays([place({})], TRIP, "2027-04-12"), [], "nothing planned: no days at all");
});

test("what is no date, and the day of a stay, makes no day", () => {
  const odd = [{ day: "soon" }, { day: "2027-13-40" }, { day: 20270411 }, { day: null }].map(place);
  assert.deepEqual(planDays([...odd, stay({ day: "2027-04-11" })], TRIP, "2027-04-12"), []);
  assert.equal(isDate("2027-04-11"), true);
});

test("the order of a day: by time, then what has none", () => {
  const day = [{ time: "20:30" }, {}, { time: "09:00", done: true }, { time: "10:15" }].map(place);
  assert.deepEqual(
    day.sort(byTime).map((p) => p.time),
    ["09:00", "10:15", "20:30", undefined],
  );
  assert.equal(byTime(place({}), place({})), 0);
});

test("the stay of a night: from the check-in day on, not on the day of the check-out", () => {
  const places = new Map(
    Object.entries({
      porto: stay({ from: "2027-04-12", to: "2027-04-14" }),
      lisbon: stay({ from: "2027-04-10", to: "2027-04-12" }),
    }),
  );
  assert.equal(stayOn(places, "anna", "2027-04-09"), null);
  assert.equal(stayOn(places, "anna", "2027-04-10"), "lisbon");
  assert.equal(stayOn(places, "anna", "2027-04-12"), "porto");
  assert.equal(stayOn(places, "anna", "2027-04-14"), null);
  assert.equal(
    stayOn(new Map([["flat", stay({})]]), "anna", "2027-04-12"),
    "flat",
    "one without dates is for every night",
  );
  assert.equal(stayOn(new Map(), "anna", "2027-04-12"), null);
});

test("each person starts at their own stay", () => {
  const places = new Map(
    Object.entries({ one: stay({ guests: ["anna"], order: 1 }), two: stay({ guests: ["ben"], order: 2 }) }),
  );
  assert.equal(stayOn(places, "ben", "2027-04-12"), "two");
});

test("a day is a filter like the others", () => {
  const f = { ...NO_FILTERS, day: "2027-04-12" };
  assert.equal(passesFilters(place({ day: "2027-04-12" }), f), true);
  assert.equal(passesFilters(place({ day: "2027-04-13" }), f), false);
  assert.equal(passesFilters(place({}), f), false);
  assert.equal(passesFilters(stay({ from: "2027-04-10", to: "2027-04-12" }), f), true, "a stay of that day (searched)");
  assert.equal(passesFilters(stay({ from: "2027-04-13" }), f), false);
  assert.equal(filterCount(f), 1);
  assert.equal(filterCount(NO_FILTERS), 0);
});

test("from a place to its day: all of that day, whatever was open before", () => {
  useApp.setState({
    cat: "food",
    sub: "local",
    q: "x",
    searching: true,
    filters: { ...NO_FILTERS, who: "p1" },
    view: "detail",
  });
  const { fitTick } = useApp.getState();
  useApp.getState().openDay("2027-04-12");
  const s = useApp.getState();
  assert.deepEqual([s.view, s.cat, s.sub, s.q, s.searching], ["list", "all", "", "", false]);
  assert.deepEqual(s.filters, { ...NO_FILTERS, day: "2027-04-12" });
  assert.equal(s.fitTick, fitTick + 1, "the map goes there");
});

test("a day in words", () => {
  assert.equal(longDay("2027-04-12"), "Monday, 12 April");
  assert.deepEqual(dayTile("2027-04-12"), ["Mon", "12"]);
});
