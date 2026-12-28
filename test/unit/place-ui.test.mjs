// The list and the place page, without a browser: opening hours, the one status of a card, the orders of the list, photo
// credits, links to a place, and taking a delete back. Invented places only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s === "../i18n" ? "../i18n/index.ts" : s === "../../i18n" ? "../../i18n/index.ts" : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { openState, tripClock, dayName, hoursText, weekOf, allDay, saysMore } =
  await import("../../web/src/lib/open.ts");
const { statusOf } = await import("../../web/src/ui/list/status.ts");
const { hoursNow, hoursUnknown, asksForOpen } = await import("../../web/src/lib/now.ts");
const { shortDay } = await import("../../web/src/lib/days.ts");
const { distanceText } = await import("../../web/src/lib/distance.ts");
const { ORDER } = await import("../../web/src/lib/visible.ts");
const { creditOf, photosSaid } = await import("../../web/src/lib/places.ts");
const { placeIn } = await import("../../web/src/lib/placelink.ts");

const at = (day, time) => {
  const [h, m] = time.split(":").map(Number);
  return { day, min: h * 60 + m };
};
const MON = "2027-04-12";
const TUE = "2027-04-13";
const SUN = "2027-04-11"; // 12 April 2027 is a Monday

test("open now: inside the hours, between two shifts, before and after", () => {
  const open = {
    mon: [
      ["09:00", "12:00"],
      ["14:00", "18:00"],
    ],
    tue: [["10:00", "18:00"]],
  };
  assert.deepEqual(openState(open, at(MON, "09:00")), { open: true, until: "12:00" });
  assert.deepEqual(openState(open, at(MON, "12:00")), {
    open: false,
    today: true,
    next: { day: MON, inDays: 0, at: "14:00" },
  });
  assert.deepEqual(openState(open, at(MON, "08:59")), {
    open: false,
    today: true,
    next: { day: MON, inDays: 0, at: "09:00" },
  });
  assert.deepEqual(openState(open, at(MON, "18:00")), {
    open: false,
    today: true,
    next: { day: TUE, inDays: 1, at: "10:00" },
  });
});

test("a day that is not listed is unknown; an empty one is closed; exceptions win", () => {
  assert.equal(openState(undefined, at(MON, "10:00")), null);
  assert.equal(openState({ tue: [["10:00", "18:00"]] }, at(MON, "10:00")), null);
  assert.deepEqual(openState({ mon: [] }, at(MON, "10:00")), { open: false, today: false, next: null });
  assert.deepEqual(openState({ mon: [], tue: [["10:00", "18:00"]] }, at(MON, "10:00")), {
    open: false,
    today: false,
    next: { day: TUE, inDays: 1, at: "10:00" },
  });
  // after an unknown day nobody knows when it opens next
  assert.deepEqual(openState({ mon: [], wed: [["10:00", "18:00"]] }, at(MON, "10:00")), {
    open: false,
    today: false,
    next: null,
  });
  assert.deepEqual(openState({ mon: [["09:00", "18:00"]], except: { [MON]: [] } }, at(MON, "10:00"))?.open, false);
  assert.deepEqual(openState({ mon: [], except: { [MON]: [["10:00", "11:00"]] } }, at(MON, "10:30")), {
    open: true,
    until: "11:00",
  });
});

test("hours past midnight belong to the day before; round the clock has no end", () => {
  const bar = { sun: [["20:00", "02:00"]], mon: [] };
  assert.deepEqual(openState(bar, at(SUN, "23:30")), { open: true, until: "02:00" });
  assert.deepEqual(openState(bar, at(MON, "01:59")), { open: true, until: "02:00" });
  assert.equal(openState(bar, at(MON, "02:00"))?.open, false);
  assert.deepEqual(openState({ sun: [["20:00", "02:00"]] }, at(MON, "01:00")), { open: true, until: "02:00" }); // Monday itself is unknown
  const always = Object.fromEntries(
    ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["00:00", "24:00"]]]),
  );
  assert.deepEqual(openState(always, at(MON, "13:00")), { open: true, until: null });
  assert.deepEqual(openState({ mon: [["18:00", "24:00"]], tue: [["00:00", "03:00"]] }, at(MON, "20:00")), {
    open: true,
    until: "03:00",
  });
  // open until tomorrow evening: in the morning "until 18:00" would mean today, in the evening it can't
  const untilTomorrow = { mon: [["00:00", "24:00"]], tue: [["00:00", "18:00"]] };
  assert.deepEqual(openState(untilTomorrow, at(MON, "10:00")), { open: true, until: null });
  assert.deepEqual(openState(untilTomorrow, at(MON, "18:01")), { open: true, until: "18:00" });
});

test("the clock is the trip's, not the phone's", () => {
  const now = new Date("2027-04-12T23:30:00Z");
  assert.deepEqual(tripClock(now, "Europe/Lisbon"), { day: TUE, min: 30 });
  assert.deepEqual(tripClock(now, "America/New_York"), { day: MON, min: 19 * 60 + 30 });
  assert.deepEqual(
    [
      dayName("mon", "en-GB"),
      dayName(TUE, "en-GB"),
      hoursText([
        ["09:00", "12:00"],
        ["14:00", "18:00"],
      ]),
    ],
    ["Monday", "Tuesday", "09:00–12:00, 14:00–18:00"],
  );
});

test("a card says shortly whether a place is open now, and only when that is known", (t) => {
  const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
  const place = (open, more) => ({ name: "x", cat: "food", open, ...more });
  const daily = (...hours) => Object.fromEntries(WEEK.map((d) => [d, hours]));
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2027, 3, 12, 12, 0) }); // (no time zone: this computer's)
  assert.equal(hoursNow(place(daily(["10:00", "23:00"]))), "Open until 23:00");
  assert.equal(hoursNow(place(daily(["00:00", "24:00"]))), "Open now");
  assert.equal(hoursNow(place(daily(["18:00", "23:00"]))), "Opens 18:00");
  assert.equal(hoursNow(place(daily(["08:00", "11:00"]))), "Closed");
  for (const unknown of [place(undefined), place({}), place({ sun: [["10:00", "12:00"]] })]) {
    assert.equal(hoursNow(unknown), "");
    assert.equal(hoursUnknown(unknown), true);
  }
  const gone = place(daily(["00:00", "24:00"]), { status: "closed" });
  assert.deepEqual([hoursNow(gone), hoursUnknown(gone)], ["", false]);
});

test("who types “open now” asks for a filter", () => {
  for (const typed of ["open", " Open now ", "OPEN NOW"]) assert.equal(asksForOpen(typed), true, typed);
  for (const typed of ["", "now", "ope", "open air", "opera"]) assert.equal(asksForOpen(typed), false, typed);
});

test("the last day of a trip that is over, with its year when that is another one", () => {
  assert.equal(shortDay("2027-12-11", "2027-12-25"), "11 Dec");
  assert.equal(shortDay("2026-12-11", "2027-01-02"), "11 Dec 2026");
});

test("far away it is only said how far", () => {
  assert.equal(distanceText(99_000), "99 km · public transport");
  assert.equal(distanceText(240_000), "240 km");
});

test("the week in few lines: the same hours in a row are one, an unknown day breaks the row", () => {
  const h = [["09:00", "18:00"]];
  assert.deepEqual(weekOf({ mon: h, tue: h, wed: h, thu: [["09:00", "20:00"]], sat: h, sun: [] }), [
    ["mon", "wed", h],
    ["thu", "thu", [["09:00", "20:00"]]],
    ["sat", "sat", h],
    ["sun", "sun", []],
  ]);
  assert.deepEqual(weekOf({ mon: h, wed: h }), [
    ["mon", "mon", h],
    ["wed", "wed", h],
  ]);
  assert.deepEqual([allDay([["00:00", "24:00"]]), allDay(h), allDay([])], [true, false, false]);
});

test("hours in words are left out beside the week when they say the same", () => {
  const h = [
    ["12:00", "15:00"],
    ["19:00", "00:00"],
  ];
  const open = { mon: [], tue: h, wed: h, thu: h, fri: h, sat: h, sun: h };
  const more = (text, week = open, locale = "en") => saysMore(text, week, [locale, "en"], ["Closed", "All day"]);
  for (const text of [
    "Tue–Sun 12:00–15:00, 19:00–24:00",
    "Tuesday to Sunday 12-15 & 19-00, closed Mon",
    "Tue–Sun: 12 pm – 3 p.m., 7pm–12am",
  ])
    assert.equal(more(text), false, text);
  assert.equal(more("mar.–dim. 12:00–15:00, 19:00–24:00", open, "fr"), false);
  for (const text of [
    "Tue–Sun 12:00–15:00, last entry 14:30",
    "Tue–Sun 12:00–14:00",
    "Tue–Sun 12:00–15:00, ring the bell",
    "Closed 25 December",
    "Tue–Sun 12:00–15:00 (?)",
  ])
    assert.equal(more(text), true, text);
  assert.equal(more("Closed Mondays", { ...open, mon: h }), true, "the week says something else");
  assert.equal(more("Tue–Sun 12:00–15:00", { tue: h }), true, "days that aren't known");
});

test("a card says one thing at most, the most important", () => {
  const is = (p) => statusOf({ name: "x", cat: "food", ...p })?.key ?? null;
  assert.equal(is({}), null);
  assert.equal(is({ status: "ok", must: true, by: "assistant" }), null);
  assert.equal(is({ status: "check", book: true }), "book");
  assert.equal(is({ status: "check", book: true, booked: true }), "booked");
  assert.equal(is({ status: "closed", book: true }), "closed");
  assert.equal(is({ status: "check" }), "check");
  assert.equal(is({ status: "check", note: "Hours unclear" }), "check");
  assert.equal(is({ status: "check", note: "Added by us, not verified yet." }), null, "added by hand is not doubted");
  assert.equal(is({ done: true, status: "closed", booked: true }), "done");
});

test("the orders: most wanted, then the wishlist, then the nearest", () => {
  const rows = Object.entries({
    far: { d: 9 },
    near: { d: 1 },
    star: { d: 5, must: true },
    loved: { d: 8 },
    liked: { d: 2, rating: 4.9 },
  }).map(([id, p]) => [id, p]);
  const wants = { loved: 3, liked: 1 };
  const by = { near: ([, p]) => p.d, wants: (id) => wants[id] || 0 };
  const sorted = (k) =>
    [...rows]
      .sort(ORDER[k](by))
      .map(([id]) => id)
      .join();
  assert.equal(sorted("want"), "loved,liked,star,near,far");
  assert.equal(sorted("near"), "near,liked,star,loved,far");
  assert.equal(sorted("rating"), "liked,near,star,loved,far");
});

test("photo credits: only what is known, and only web addresses", () => {
  const id = "a".repeat(32);
  const p = (c) => ({ name: "x", cat: "food", credits: { [id]: c } });
  assert.deepEqual(
    creditOf(p({ author: " Ana Exemplo ", license: "CC BY 4.0", source: "https://example.org/1" }), `asset:${id}`),
    { author: "Ana Exemplo", license: "CC BY 4.0", source: "https://example.org/1" },
  );
  assert.deepEqual(creditOf(p({ author: "Ana", source: "javascript:alert(1)" }), `asset:${id}`), {
    author: "Ana",
    license: "",
    source: undefined,
  });
  assert.equal(creditOf(p({}), `asset:${id}`), null);
  assert.equal(creditOf({ name: "x", cat: "food" }, `asset:${id}`), null);
});

test("a link to a place: any id comes back as it was, other parts of an address are left alone", () => {
  for (const id of ["tasca", "u-1a", "a:b~c@d+e"]) assert.equal(placeIn(`#place/${encodeURIComponent(id)}`), id);
  for (const hash of ["", "#settings", "#place/", "#place/%E0%A4%A"]) assert.equal(placeIn(hash), null);
});

test("a change of photos is said in words, never with their ids", () => {
  const [a, b, c] = ["a", "b", "c"].map((x) => `asset:${x.repeat(32)}`);
  assert.equal(photosSaid(undefined, [a, b]), "2 photos added");
  assert.equal(photosSaid([a, b], [b, c]), "1 photo added, 1 photo removed");
  assert.equal(photosSaid([a, b, c], []), "3 photos removed");
  assert.equal(photosSaid([a, b], [b, a]), "in a new order");
  assert.equal(photosSaid("", a), "1 photo added"); // the main photo is one, not a list
  assert.equal(photosSaid(a, null), "1 photo removed");
});

test("dark: chosen in the settings and by the phone give the same colours", () => {
  // The two blocks can't be one in CSS: one is inside a media query.
  const css = readFileSync(new URL("../../web/src/styles/tokens.css", import.meta.url), "utf8");
  const blocks = [...css.matchAll(/\{([^{}]*color-scheme: dark;[^{}]*)\}/g)].map(([, rules]) =>
    rules
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .split(";")
      .map((rule) => rule.replace(/\s+/g, " ").trim())
      .filter(Boolean),
  );
  assert.equal(blocks.length, 2);
  assert.deepEqual(blocks[0], blocks[1]);
});
