// Where the phone is and which stay is the home, as states: every order of what can happen to them, checked against what
// must always be true. Invented places only.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s === "../i18n" ? "../i18n/index.ts" : `${s}.ts`, c)
      : next(s, c),
});
/* a phone whose position the test gives */
const watches = new Map();
const kept = new Map();
let n = 0;
Object.defineProperty(globalThis, "navigator", {
  configurable: true,
  value: {
    onLine: true,
    language: "en",
    languages: ["en"],
    permissions: { query: async () => ({ state: "granted" }) },
    geolocation: {
      watchPosition: (yes, no) => {
        watches.set(++n, [yes, no]);
        return n;
      },
      clearWatch: (id) => {
        watches.delete(id);
      },
    },
  },
});
globalThis.localStorage ??= /** @type {any} */ ({
  getItem: (k) => kept.get(k) ?? null,
  setItem: (k, v) => {
    kept.set(k, v);
  },
  removeItem: (k) => {
    kept.delete(k);
  },
});
globalThis.window ??= /** @type {any} */ (globalThis);
const { useApp } = await import("../../web/src/data/store.ts");
const { dirUrl, homeOf, tripToday, walkingDistance, setHome, PHONE } = await import("../../web/src/lib/places.ts");
const { nightsLeft } = await import("../../web/src/lib/stays.ts");
const { setTrip, readCfg } = await import("../../web/src/lib/trip.ts");
const { letGo, locateTap, resumeLocating, useLoc } = await import("../../web/src/lib/locate.ts");
const { local } = await import("../../web/src/data/here.ts");

const AREA = readCfg({
  title: "T",
  city: "Lisbon",
  center: { lat: 38.71, lng: -9.14 },
  bounds: [
    [38.65, -9.25],
    [38.8, -9.05],
  ],
  tz: "Europe/Lisbon",
});
const at = (lat, lng, accuracy) => {
  for (const [yes] of [...watches.values()]) yes({ coords: { latitude: lat, longitude: lng, accuracy } });
};
const fail = (code) => {
  for (const [, no] of [...watches.values()]) no({ code, PERMISSION_DENIED: 1, POSITION_UNAVAILABLE: 2, TIMEOUT: 3 });
};
const EVENTS = {
  tap: locateTap,
  start: resumeLocating,
  in: () => at(38.71, -9.14, 10),
  walk: () => at(38.72, -9.13, 10),
  rough: () => at(38.7, -9.2, 5000),
  out: () => at(41, -8, 10),
  timeout: () => fail(3),
  lost: () => fail(2),
  refused: () => fail(1),
  drag: () => {
    letGo();
    useLoc.setState({ centred: false });
  },
};

test("where am I: whatever happens in whatever order, the button, the dot and the distances agree", async () => {
  setTrip(AREA);
  setHome(undefined, null);
  let seed = 7;
  const pick = (list) => list[(seed = (seed * 48271) % 2147483647) % list.length];
  const reached = new Set();
  for (let run = 0; run < 400; run++) {
    fail(1);
    kept.clear();
    if (useLoc.getState().mode !== "off") locateTap();
    const said = [];
    for (let i = 0; i < 14; i++) {
      const e = pick(Object.keys(EVENTS));
      const was = useLoc.getState();
      said.push(e);
      await EVENTS[e]();
      const s = useLoc.getState();
      const say = `${said.join(" ")} → ${JSON.stringify(s)}`;
      reached.add(`${was.mode}${was.pos?.old ? " old" : ""} + ${e}`);
      assert.equal(watches.size, s.mode === "off" ? 0 : 1, `the phone is asked exactly while the button is on: ${say}`);
      assert.equal(!!s.pos, s.mode === "on", `a dot exactly while a position is known: ${say}`);
      assert.ok(!s.centred || s.pos, `the map follows only a dot: ${say}`);
      assert.deepEqual(PHONE.at, s.from, say);
      assert.ok(!s.from || s.mode === "on", `distances start at the phone only while it shows: ${say}`);
      assert.ok(!s.from || s.from.lat !== 38.7, `never from a rough position: ${say}`);
      if (e === "in" || e === "walk") assert.ok(!s.pos?.old, say);
      if (e === "tap")
        assert.ok(s.mode !== was.mode || s.follow > was.follow || was.mode === "wait", `a tap does something: ${say}`);
      if (e === "tap" && was.mode === "wait") {
        await EVENTS.tap();
        assert.equal(useLoc.getState().mode, s.mode === "off" ? "wait" : "off", `never stuck waiting: ${say}`);
      }
    }
  }
  for (const state of ["off", "wait", "on", "on old"])
    for (const e of Object.keys(EVENTS)) assert.ok(reached.has(`${state} + ${e}`), `not tried: ${state} + ${e}`);
});

test("a tap while the phone looks by itself is not lost", async () => {
  fail(1);
  kept.clear();
  local.set("locOn", "1");
  await resumeLocating();
  assert.equal(useLoc.getState().mode, "wait");
  const { follow } = useLoc.getState();
  locateTap();
  at(38.71, -9.14, 10);
  assert.equal(useLoc.getState().follow, follow + 1);
  locateTap();
  assert.equal(local.get("locOn"), "0", "turned off by hand: not on again next time");
});

test("the first guess is kilometres off and just outside the area: a better one decides", () => {
  setTrip(AREA);
  fail(1);
  kept.clear();
  locateTap();
  at(38.82, -9.14, 5000);
  assert.equal(useLoc.getState().mode, "wait");
  at(38.71, -9.14, 20);
  assert.equal(useLoc.getState().mode, "on");
  at(38.82, -9.14, 5000);
  assert.equal(useLoc.getState().mode, "on", "nor does a rough one in between say anything");
  locateTap();
  locateTap();
  assert.equal(useLoc.getState().mode, "wait");
  at(41, -8, 5000);
  assert.equal(useLoc.getState().mode, "off", "rough, but far away however far it is off");
});
test("the trip gets its area while the phone is far away: its position is no start for distances any more", () => {
  setTrip(readCfg({ title: "New" }));
  fail(1);
  kept.clear();
  locateTap();
  at(52.52, 13.4, 10);
  assert.equal(useLoc.getState().mode, "on");
  setTrip(AREA);
  useApp.setState({ trip: AREA });
  assert.deepEqual([useLoc.getState().mode, PHONE.at, watches.size, local.get("locOn")], ["off", null, 0, "0"]);
  locateTap();
  at(38.71, -9.14, 10);
  useApp.setState({ trip: { ...AREA, title: "Another name" } });
  assert.equal(useLoc.getState().mode, "on", "other settings change nothing");
  locateTap();
});

const stay = (from, to, more = {}) => ({ name: "s", cat: "stay", ...(from && { from }), ...(to && { to }), ...more });
test("the home, day by day", () => {
  const plan = new Map(
    Object.entries({
      a: stay("2027-04-02", "2027-04-04"),
      b: stay("2027-04-04", "2027-04-06"),
      c: stay("2027-04-08", "2027-04-10"),
    }),
  );
  const days = {
    "2027-03-01": "a",
    "2027-04-02": "a",
    "2027-04-03": "a",
    "2027-04-04": "b",
    "2027-04-05": "b",
    "2027-04-06": "c",
    "2027-04-09": "c",
    "2027-04-10": "c",
    "2028-01-01": "c",
  };
  for (const [day, id] of Object.entries(days)) assert.equal(homeOf(plan, null, day), id, day);
  assert.equal(homeOf(new Map(), "p1", "2027-04-02"), null);
});
test("stays with only a check-in day: each ends when the next begins, in whatever order they are stored", () => {
  for (const order of [
    ["a", "b"],
    ["b", "a"],
  ]) {
    const all = { a: stay("2027-04-02"), b: stay("2027-04-05") };
    const places = new Map(order.map((k) => [k, all[k]]));
    for (const [day, id] of [
      ["2027-04-01", "a"],
      ["2027-04-04", "a"],
      ["2027-04-05", "b"],
      ["2027-04-09", "b"],
    ])
      assert.equal(homeOf(places, null, day), id, `${day} ${order}`);
  }
});
test("a night in a hut during a longer stay: the hut that night, then the flat again", () => {
  const places = new Map(
    Object.entries({ flat: stay("2027-04-01", "2027-04-10"), hut: stay("2027-04-04", "2027-04-05") }),
  );
  assert.deepEqual(
    ["2027-04-03", "2027-04-04", "2027-04-05"].map((d) => homeOf(places, null, d)),
    ["flat", "hut", "flat"],
  );
});
test("today is the trip's day, not the phone's, also where the clocks change", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-04-04T11:59:00Z") }); // Auckland put its clock back that morning
  setTrip({ ...AREA, tz: "Pacific/Auckland" });
  assert.equal(tripToday(), "2027-04-04");
  t.mock.timers.setTime(Date.parse("2027-04-04T12:01:00Z"));
  assert.equal(tripToday(), "2027-04-05");
  setTrip({ ...AREA, tz: "Pacific/Honolulu" });
  assert.equal(tripToday(), "2027-04-04");
});
test("today is written the same in a browser with another idea of Canada's dates", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-04-05T12:00:00Z") });
  const Real = Intl.DateTimeFormat;
  t.mock.method(Intl, "DateTimeFormat", function (locale, options) {
    // Chrome 110 writes Canada's dates like this: "4/5/2027", where the others have "2027-04-05".
    return new Real(locale === "en-CA" ? "en-US" : locale, options);
  });
  setTrip({ ...AREA, tz: "Asia/Tokyo" }); // (another time zone than in the tests before: the format is made anew)
  assert.equal(tripToday(), "2027-04-05");
  setTrip(AREA);
});
test("a hike: the straight line as it is; a walk or a drive is longer than that", () => {
  const place = /** @type {any} */ ({ name: "x", cat: "food", lat: 38.8, lng: -9.14 });
  const metres = (travel) => {
    setTrip({ ...AREA, travel });
    setHome(undefined, null);
    return /** @type {number} */ (walkingDistance(place));
  };
  PHONE.at = null;
  const straight = metres("hike");
  assert.ok(Math.abs(straight - 10_007) < 10, `0.09 degrees north: ${straight}`);
  assert.equal(metres("drive"), straight * 1.3);
  assert.equal(metres(undefined), straight * 1.3);
});
test("directions on foot take public transport where it is too far to walk, as the distance says", () => {
  const mode = (travel, lat) => {
    setTrip(readCfg({ ...AREA, travel }));
    setHome(undefined, null);
    return new URL(dirUrl(/** @type {any} */ ({ name: "x", cat: "food", lat, lng: -9.14 }))).searchParams.get(
      "travelmode",
    );
  };
  PHONE.at = null;
  for (const travel of [undefined, "walk"]) {
    assert.equal(mode(travel, 38.72), "walking");
    assert.equal(mode(travel, 38.79), "transit");
  }
  assert.equal(mode("hike", 38.79), "walking");
  assert.equal(mode("drive", 38.79), "driving");
});
test("no stay and no area: no distances from the middle of the world", () => {
  setTrip(readCfg({ title: "New" }));
  setHome(undefined, null);
  PHONE.at = null;
  assert.equal(walkingDistance(/** @type {any} */ ({ name: "x", cat: "food", lat: 38.7, lng: -9.1 })), null);
  setTrip(AREA);
  setHome(undefined, null);
  assert.ok(
    /** @type {number} */ (walkingDistance(/** @type {any} */ ({ name: "x", cat: "food", lat: 38.7, lng: -9.1 }))) >
      1000,
  );
});

test("a new stay starts with the nights that are left", () => {
  const trip = { start: "2027-04-02", end: "2027-04-09" };
  const nights = (/** @type {any[]} */ ...stays) =>
    nightsLeft(new Map(stays.map((stay, i) => [`s${i}`, { name: "", cat: "stay", ...stay }])), trip, "anna");
  assert.deepEqual(nights(), { from: trip.start, to: trip.end });
  assert.deepEqual(nights({ cat: "food" }), { from: trip.start, to: trip.end }, "a restaurant is no stay");
  assert.deepEqual(nights({ from: "2027-04-02", to: "2027-04-05" }), { from: "2027-04-05", to: trip.end });
  assert.deepEqual(nights({ from: "2027-04-02", to: "2027-04-09" }), {}, "it is beside the other");
  assert.deepEqual(nights({}), {}, "one without dates");
  const bens = { from: "2027-04-02", to: "2027-04-05", guests: ["ben"] };
  assert.deepEqual(nights(bens), { from: trip.start, to: trip.end }, "the others' stay says nothing about one's own");
  assert.deepEqual(nightsLeft(new Map(), { start: "2027-04-02" }, null), {}, "a trip without an end");
});
