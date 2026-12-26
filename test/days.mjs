// The plan, day by day: the row of days in the list, what one day shows in the list and on the map, how it goes with the
// categories, the filters, the search and Back, and what is left when its last plan goes. On a phone, on a wide screen
// by keyboard, and right to left.   test/local.sh days
import { done, emptyTrip, must, ok, open, until } from "./helpers.mjs";

// The trip is in Auckland, the phones are in New York: there it is still the 7th, here it is the 8th.
const t = await emptyTrip({
  name: "Two islands",
  owner: "Olga",
  config: {
    title: "Two islands",
    start: "2027-06-01",
    end: "2027-06-14",
    tz: "Pacific/Auckland",
    center: { lat: -39, lng: 175 },
    bounds: [
      [-42, 173],
      [-36, 177],
    ],
  },
});
const put = async (id, d) => must(await t.api(t.owner, "PUT", `doc/places/${id}`, { cat: "sight", ...d }));
const patch = async (id, d) => must(await t.api(t.owner, "PATCH", `doc/places/${id}`, d));
const NORTH = { lat: -36.85, lng: 174.76 };
const SOUTH = { lat: -41.29, lng: 174.78 };
await put("harbour", { name: "Harbour flat", cat: "stay", from: "2027-06-01", to: "2027-06-10", ...NORTH });
await put("hill", { name: "Hill house", cat: "stay", from: "2027-06-10", to: "2027-06-14", ...SOUTH });
await put("garden", { name: "Quiet garden", lat: -36.86, lng: 174.77 });
await put("museum", { name: "Shell museum", lat: -36.87, lng: 174.75 });
await put("bakery", { name: "Corner bakery", cat: "sweets", lat: -36.84, lng: 174.77 });
await put("pier", { name: "Old pier", lat: -36.845, lng: 174.78 });

const AT = new Date("2027-06-07T16:00:00Z"); // 4 in the morning of the 8th in Auckland
/** A phone at that moment. */
async function at(options) {
  const d = await open(t, "owner", { cards: 1, timezoneId: "America/New_York", ...options });
  await d.p.clock.install({ time: AT });
  await d.p.reload();
  await d.has('[data-id="garden"]');
  await d.live();
  return d;
}
const tile = (day) => `#days [data-day="${day && `2027-06-${day}`}"]`;
const D = await at({});
const cards = (d = D) => d.cards().then((ids) => ids.join());
const shows = (list, d = D) => until(async () => (await cards(d)) === list, 5000);
const title = (d = D) => d.text("#listTitle");
const count = (d = D) => d.text(".headtext .small");
const pins = (d = D) =>
  d.p.evaluate(() =>
    /** @type {any} */ (window)
      .__pinPts()
      .map((x) => x.id)
      .sort()
      .join(),
  );
const pressed = (d = D) =>
  d.p.evaluate(() =>
    [...document.querySelectorAll('#days [aria-pressed="true"]')].map((x) => /** @type {any} */ (x).dataset.day).join(),
  );
/** Whether a day of the row stands inside of it. */
const inRow = (day, d = D) =>
  d.until(
    (sel) => {
      const row = document.querySelector("#days").getBoundingClientRect();
      const box = document.querySelector(sel)?.getBoundingClientRect();
      return !!box && box.left >= row.left - 1 && box.right <= row.right + 1;
    },
    tile(day),
    5000,
  );

/* ---------- the row ---------- */
ok(
  "without a planned day there is no row of days",
  (await D.count("#days")) === 0 && (await D.count("#scroll .card")) === 4,
);
await patch("garden", { day: "2027-06-03" });
ok("the first planned day brings the row, on a phone that is open", await D.has(tile("03")));
ok(
  "the row has all, and every day of the trip, with today by the trip's clock",
  (await D.texts("#days button")).join("|") ===
    "All|Tue1|Wed2|Thu3|Fri4|Sat5|Sun6|Mon7|Today8|Wed9|Thu10|Fri11|Sat12|Sun13|Mon14",
  (await D.texts("#days button")).join("|"),
);
ok(
  "the days without plans are paler, and say so to a screen reader",
  (await D.count("#days .free")) === 13 &&
    !(await D.count(`${tile("03")}.free`)) &&
    (await D.p.getAttribute(tile("04"), "aria-description")) === "Nothing planned for this day.",
);
await patch("museum", { day: "2027-06-03", time: "12:30" });
await patch("bakery", { day: "2027-06-03", time: "08:00", done: true });
await put("late", { name: "Night market", cat: "market", day: "2027-06-11", time: "21:00", lat: -41.3, lng: 174.79 });
for (const n of ["01", "02", "04", "05", "06", "07", "09", "10", "12", "13", "14"])
  await put(`day-${n}`, { name: `Lookout ${n}`, day: `2027-06-${n}`, lat: -36.8 - Number(n) / 1000, lng: 174.7 });
await D.has(tile("14"));
await D.p.reload();
await D.has(tile("14"));
ok("opening the trip shows everything, not only today", (await pressed()) === "" && (await title()) === "Two islands");
ok("fourteen days: today is in sight at once", await inRow("08"));
ok(
  "today says so, also to a screen reader",
  await D.p.evaluate((sel) => {
    const x = document.querySelector(sel);
    return x?.getAttribute("aria-current") === "date" && x.getAttribute("aria-label") === "Today, Tuesday, 8 June";
  }, tile("08")),
);
ok("there is no second row over the map", (await D.count("#subchips")) === 0);

/* ---------- one day ---------- */
await D.click(tile("03"));
ok(
  "a day shows its places by time, a done one too, and last the one without a time",
  await shows("bakery,museum,garden"),
  await cards(),
);
ok("the heading says which day it is", (await title()) === "Thursday, 3 June", await title());
ok("under it, which day of the trip, and how many places", (await count()) === "Day 3 of 14 · 3 places", await count());
ok(
  "the times stand in front of the names",
  (await D.texts("#scroll .card h3")).join("|") === "08:00 Corner bakery|12:30 Shell museum|Quiet garden",
  (await D.texts("#scroll .card h3")).join("|"),
);
ok("the done one is marked", await D.says('[data-id="bakery"] .badge', "Done"));
ok(
  "nothing is folded away, and there is no order to choose",
  !(await D.count("#doneFold")) && !(await D.count(".sortrow")),
);
ok("the stay of that night is the start of the day", await D.says(".daystay", "Harbour flat"));
ok(
  "the map shows that day's places alone",
  await until(async () => (await pins()) === "bakery,garden,museum"),
  await pins(),
);
/** Whether the map, above the drawer, has all of its pins in sight. */
const inSight = (d = D) =>
  until(
    () =>
      d.p.evaluate(() =>
        /** @type {any} */ (window).__pinPts().every(({ x, y }) => document.elementFromPoint(x, y)?.closest("#map")),
      ),
    8000,
  );
ok("the map moves so that all of them are in sight", await inSight());
ok(
  "a day is no second row over the map either, but the filter button counts it",
  !(await D.count("#subchips")) && (await D.says("#fOpen .fn", "1")),
);

await D.openPlace("museum");
ok("the way back from a place names the day", await D.says("#back", "Thursday, 3 June"));
await D.p.goBack();
ok(
  "the phone's Back leads to the same day",
  (await shows("bakery,museum,garden")) && (await pressed()) === "2027-06-03",
);
ok("the open day is in sight again", await inRow("03"));

await D.click(tile("11"));
ok("another day, another town: its stay is there", (await shows("late")) && (await D.says(".daystay", "Hill house")));
ok(
  "the map goes there, and doesn't show where one sleeps today as well",
  (await inSight()) &&
    (await until(() => D.p.evaluate(() => /** @type {any} */ (window).__map.getCenter().lat < -41))) &&
    (await D.p.evaluate(() => /** @type {any} */ (window).__map.getZoom())) > 12,
);
await D.click(tile("14"));
await shows("day-14");
ok("on the day one leaves there is no night", (await D.count(".daystay")) === 0);
await D.click(tile("14"));
ok(
  "a second press shows everything again",
  (await D.until(() => document.querySelectorAll("#scroll .card").length > 10)) && (await title()) === "Two islands",
);

/* ---------- with the other filters ---------- */
await D.click(tile("03"));
await D.clickText("#chips .chip", /^Sights/);
ok("a category and a day together", await shows("museum,garden"), await cards());
ok("then the line under the heading names the day", (await count()) === "Thu 3 June · 2 places", await count());
await D.clickText("#chips .chip", /^Markets/);
ok("nothing of a category on that day", await D.says("#emptyList", "Nothing matches these filters."));
await D.clickText("#emptyList .btn", /^Clear filters$/);
ok("clearing the filters shows all days again", (await shows("late")) && (await pressed()) === "");
await D.clickText("#chips .chip", /^All/);
await D.click(tile("03"));
await D.click("#sOpen");
await D.p.fill("#tq", "museum");
ok("a search looks in the open day", (await shows("museum")) && (await count()).includes("Thu 3 June"), await count());
await D.click("#tqx");
ok("after the search the day is still open", await shows("bakery,museum,garden"));

/* ---------- a day without plans, and one that goes ---------- */
await D.click(tile("08"));
ok(
  "today without plans says so, and still where one sleeps",
  (await D.says("#emptyList", "Nothing planned for this day.")) && (await D.says(".daystay", "Harbour flat")),
);
await D.clickText("#emptyList .btn", /^Show all places$/);
ok("from there a press shows everything", await D.until(() => document.querySelectorAll("#scroll .card").length > 10));
await D.click(tile("11"));
await shows("late");
await patch("late", { day: null, time: null });
ok(
  "the last plan of the open day goes: the day stays open, and offers to add a place",
  (await D.says("#emptyList", "Nothing planned for this day.")) && (await pressed()) === "2027-06-11",
);
await D.click("#addToDay");
ok(
  "a new place gets the open day, where one sees it",
  (await D.p.isVisible("#f-day")) && (await D.p.inputValue("#f-day")) === "2027-06-11",
);
await D.p.fill("#f-name", "River walk");
await D.click('#f-cats label:has(input[value="sight"])');
await D.click('#f button[type="submit"]');
await D.has("#toDay");
ok("it is planned for that day", await D.says("#toDay", "Friday, 11 June"));
await D.click("#back");
ok("and Back leads to the day, with the place in it", await D.says("#scroll .card", "River walk"));
ok("then the day is no longer pale", !(await D.count(`${tile("11")}.free`)));
await D.click("#sOpen");
await D.p.fill("#tq", "hill");
ok("a search in an open day finds the stay of that day", await shows("hill"));
await D.p.fill("#tq", "harbour");
ok("and not the stay of other days", await D.says("#emptyList", "Nothing matches"));
await D.click("#tqx");
await D.click(tile(""));
await D.click("#sOpen");
await D.p.fill("#tq", "harbour");
ok("a search over all days finds any stay", await shows("harbour"));
await D.click("#tqx");

/* ---------- from a place to its day ---------- */
await D.clickText("#chips .chip", /^Sights/);
await D.openPlace("garden");
ok("a place says its day", await D.says("#toDay", "Thursday, 3 June"));
await D.click("#toDay");
ok("a press on it opens that day, all of it", await shows("bakery,museum,garden"), await cards());
ok("the list is at its top", await D.until(() => document.querySelector("#scroll").scrollTop === 0));
ok(
  "a finger can hit every day",
  await D.until(() =>
    [...document.querySelectorAll("#days button")].every(
      (b) => b.getBoundingClientRect().height >= 44 && b.getBoundingClientRect().width >= 44,
    ),
  ),
);

/* ---------- midnight at the trip ---------- */
await D.click(tile("08"));
await D.p.clock.fastForward((20 * 60 - 1) * 60_000);
await D.p.clock.runFor(3 * 60_000);
ok(
  "after midnight the next day is today, and the open one stays open",
  (await D.has(`${tile("09")}[aria-current]`)) && (await pressed()) === "2027-06-08",
);
await D.ctx.close();

/* ---------- a wide screen, by keyboard ---------- */
const W = await at({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
ok("wide: today is in sight", await inRow("08", W));
await W.p.focus(tile("02"));
await W.p.keyboard.press("Tab");
await W.p.keyboard.press("Enter");
ok("Tab and Enter open a day", await shows("bakery,museum,garden", W), await cards(W));
ok(
  "the focus stays on the day",
  await W.until(() => /** @type {any} */ (document.activeElement).dataset.day === "2027-06-03"),
);
ok("wide: the map shows them all", await inSight(W));
await W.p.focus('[data-id="museum"]');
await W.p.keyboard.press("Enter");
await W.has(".dtitle");
await W.p.keyboard.press("Escape");
ok(
  "Escape leads from a place back to the day, and to its card",
  (await shows("bakery,museum,garden", W)) &&
    (await W.until(() => /** @type {any} */ (document.activeElement).dataset.id === "museum")),
);

/* ---------- right to left ---------- */
must(
  await t.api(t.owner, "POST", "admin/strings", { lang: "he", name: "עברית", strings: { Today: "היום", All: "הכול" } }),
);
await W.ctx.close();
const R = await at({ viewport: { width: 360, height: 640 } });
await R.api("POST", "me", { lang: "he" });
await R.p.reload();
await R.until(() => document.documentElement.dir === "rtl");
await R.has(tile("08"));
ok(
  "right to left: the row begins on the right, and today is in sight",
  (await inRow("08", R)) &&
    (await R.p.evaluate(
      ([a, b]) =>
        document.querySelector(a).getBoundingClientRect().left > document.querySelector(b).getBoundingClientRect().left,
      [tile("07"), tile("08")],
    )),
);
await R.click(tile("03"));
ok(
  "right to left: a day opens and stands in the row",
  (await shows("bakery,museum,garden", R)) && (await inRow("03", R)),
);
ok("right to left: today is named in the language", (await R.text(tile("08"))).startsWith("היום"));
ok(
  "the row doesn't make the list wider than the screen",
  await R.p.evaluate(
    () => document.querySelector("#scroll").scrollWidth <= document.querySelector("#scroll").clientWidth + 1,
  ),
);
if (process.env.SHOTS) await R.p.screenshot({ path: `${process.env.SHOTS}/days-rtl.png` });
await done();
