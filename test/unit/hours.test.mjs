// Opening hours as people type them (web/src/lib/hours.ts): what is read, and what is left alone.
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s === "../i18n" ? "../i18n/index.ts" : `${s}.ts`, c)
      : next(s, c),
});
globalThis.localStorage ??= /** @type {any} */ ({ getItem: () => null, setItem: () => {}, removeItem: () => {} });
await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { readHours, closedThen, openOf } = await import("../../web/src/lib/hours.ts");
const { DAYS } = await import("../../web/src/lib/open.ts");

/** The week as text: "- - 10:00–18:00 …"; "." is a day that isn't known, "x" one on which it is closed. */
const week = (text, lang) => {
  const read = readHours(text, lang);
  if (!read) return null;
  const days = DAYS.map((day) => {
    const hours = read.open[day];
    if (!hours) return ".";
    return hours.length ? hours.map((range) => range.join("-")).join("+") : "x";
  });
  return `${read.daysOnly ? "days only: " : ""}${days.join(" ")}`;
};
const every = (hours) => Array(7).fill(hours).join(" ");
/** Monday to Sunday: n days of one, then others. */
const days = (...parts) => parts.flatMap(([n, hours]) => Array(n).fill(hours)).join(" ");

test("the hours that travelers typed", () => {
  const cases = {
    "Tue–Sat 13:00–22:45": days([1, "x"], [5, "13:00-22:45"], [1, "x"]),
    "Wed–Mon 12:30–22:30": days([1, "12:30-22:30"], [1, "x"], [5, "12:30-22:30"]),
    "Tue-Sat 13:00-14:45, 20:00-22:45, Sun 13:00-14:45, Mon closed": days(
      [1, "x"],
      [5, "13:00-14:45+20:00-22:45"],
      [1, "13:00-14:45"],
    ),
    "Thu–Sat from 21:00": `days only: ${days([3, "x"], [3, "00:00-24:00"], [1, "x"])}`,
    "Daily 12:00–24:00": every("12:00-24:00"),
    "10:00–18:00, closed Mondays": days([1, "x"], [6, "10:00-18:00"]),
    "Closed Mon, Tue–Sun 10–18": days([1, "x"], [6, "10:00-18:00"]),
    "Closed on Mondays": days([1, "x"], [6, "."]),
    "Mon, Wed & Fri 9:00 - 17:00": days(
      [1, "09:00-17:00"],
      [1, "x"],
      [1, "09:00-17:00"],
      [1, "x"],
      [1, "09:00-17:00"],
      [2, "x"],
    ),
    "Mon-Fri 9am-5pm; Sat 10 am – 2 pm": days([5, "09:00-17:00"], [1, "10:00-14:00"], [1, "x"]),
    "9–5 pm": every("09:00-17:00"),
    "1–5pm": every("13:00-17:00"),
    "18:00–02:00": every("18:00-02:00"),
    "24/7": every("00:00-24:00"),
    "Open 24 hours": every("00:00-24:00"),
    "Weekdays 8.30–16.00, weekends 10.00–14.00": days([5, "08:30-16:00"], [2, "10:00-14:00"]),
    "from 10:00 to 18:00": every("10:00-18:00"),
    "Tuesday to Sunday 10:00-19:00": days([1, "x"], [6, "10:00-19:00"]),
    "10:00–18:00 Tue–Sun": days([1, "x"], [6, "10:00-18:00"]),
    "Tue–Sun 10:00–18:00 (last entry 17:15)": days([1, "x"], [6, "10:00-18:00"]),
    "Tue–Sun 10:00–18:00, closed on public holidays": days([1, "x"], [6, "10:00-18:00"]),
    "Mon: 9:00-12:00\nTue: closed\nWed-Sun: 9:00-18:00": days([1, "09:00-12:00"], [1, "x"], [5, "09:00-18:00"]),
  };
  for (const [text, wanted] of Object.entries(cases)) assert.equal(week(text), wanted, text);
});
test("in other languages", () => {
  assert.equal(week("Di–So 10–18 Uhr, Mo geschlossen", "de"), days([1, "x"], [6, "10:00-18:00"]));
  assert.equal(week("Montag Ruhetag", "de"), days([1, "x"], [6, "."]));
  assert.equal(week("א'-ה' 9:00-17:00", "he"), days([4, "09:00-17:00"], [2, "x"], [1, "09:00-17:00"]));
  assert.equal(week("ראשון-חמישי 9:00-17:00, שבת סגור", "he"), days([4, "09:00-17:00"], [2, "x"], [1, "09:00-17:00"]));
  assert.equal(week("lunes a viernes 9:00–14:00", "es"), days([5, "09:00-14:00"], [2, "x"]));
  assert.equal(week("lun–ven 9h–17h30", "fr"), days([5, "09:00-17:30"], [2, "x"]));
});
test("in a language that is neither the trip's nor the reader's", () => {
  const evenings = days([1, "x"], [6, "19:00-02:00"]);
  for (const text of ["Di–So 19:00–02:00", "mar–dim 19:00–02:00", "ג׳–א׳ 19:00–02:00", "вт–вс 19:00–02:00"])
    assert.equal(week(text), evenings, text);
  assert.equal(week("Mo Ruhetag, Di–So 10–18 Uhr"), days([1, "x"], [6, "10:00-18:00"]));
});
test("what could be wrong stays a text", () => {
  for (const text of [
    "Nov–Mar 9–16, Apr–Oct 9–19",
    "by appointment",
    "Mon–Fri 9–17, weekends by appointment",
    "Tue–Sun 10–18, closed in August",
    "ask at the desk",
    "8",
    "???",
    "every second Tuesday",
    "Check-in from 15:00, check-out until 11:00",
    "sunrise–sunset",
    "Kitchen 12:00–15:00, bar 18:00–02:00",
    "",
  ])
    assert.equal(week(text), null, text);
});
test("unclear times still say the days", () => {
  assert.match(week("Tue–Sun 9–5") || "", /^days only: x /);
  assert.equal(openOf({ hours: "Tue–Sun 9–5" }), undefined);
});
test("closed on a day, or at a time", () => {
  const p = { hours: "Tue–Sat 19:00–02:00" };
  assert.equal(closedThen(p, "2027-04-19"), "closed"); // a Monday
  assert.equal(closedThen(p, "2027-04-20"), null);
  assert.deepEqual(closedThen(p, "2027-04-20", "13:00"), [["19:00", "02:00"]]);
  assert.equal(closedThen(p, "2027-04-20", "20:30"), null);
  assert.equal(closedThen(p, "2027-04-25", "01:00"), null); // the night from Saturday to Sunday
  assert.equal(closedThen(p, "2027-04-25", "20:00"), "closed");
  assert.equal(closedThen({ hours: "ring the bell" }, "2027-04-20", "13:00"), null);
  assert.equal(
    closedThen({ hours: "daily 9:00–12:00", open: { tue: [["15:00", "16:00"]] } }, "2027-04-20", "15:30"),
    null,
  );
});

test("the example under the field is read in every language the app comes with", () => {
  const example = "Tue–Sat 13:00–22:30, Sun closed";
  const dir = new URL("../../translations/", import.meta.url);
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
    const shown = JSON.parse(readFileSync(new URL(file, dir), "utf8")).strings[example];
    assert.equal(week(shown, file.slice(0, -5)), days([1, "x"], [5, "13:00-22:30"], [1, "x"]), `${file}: ${shown}`);
  }
});
