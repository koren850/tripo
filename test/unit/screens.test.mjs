// The screens as a state machine (web/src/data/store.ts), walked on random paths without a browser: Back always leads out,
// flags don't contradict each other, and what is typed doesn't go without a question. What the screens themselves do when
// they come and go (their effects) is played here by `leave()`; test/screens.mjs has the real ones.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s === "../i18n" ? "../i18n/index.ts" : `${s}.ts`, c)
      : next(s, c),
});
Object.assign(globalThis, { innerWidth: 390, innerHeight: 844, window: { setTimeout: () => 0 } });
const { useApp, inside, toastTime } = await import("../../web/src/data/store.ts");

const s = () => useApp.getState();
const first = { ...s() };
const PLACES = ["cafe", "tower", "beach"];
const place = (name) => ({ name, cat: "food" });
/** The same paths every time: mulberry32. */
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
};
/** Which screen is mounted: another one, and the effects of the one before are cleaned up. */
const mounted = () => {
  const { view, sel, formId, adminTab, actDoc } = s();
  return [
    view,
    view === "detail" && sel,
    view === "form" && formId,
    view === "admin" && adminTab,
    view === "activity" && actDoc,
  ].join();
};
const ASKS = ["trip", "meet", "admin"]; // what is typed there is kept nowhere (useAsks). A place's form keeps a draft.

/** What people, other phones and the phone itself can do, each with whether it is possible now. */
const EVENTS = {
  back: [() => true, () => (s().picking ? useApp.setState({ picking: null, snap: 2 }) : s().back())],
  place: [() => true, (r) => s().openDetail(r(PLACES))], // a pin or a card
  edit: [() => s().view === "detail" && s().places.has(s().sel), () => s().openForm(s().sel)],
  add: [() => true, () => s().openForm(null)],
  save: [() => s().view === "form", () => s().closeForm(s().formId || "cafe")],
  pick: [
    () => ["form", "meet"].includes(s().view) && !s().leaving,
    () => useApp.setState({ snap: 0, picking: () => useApp.setState({ picking: null, snap: 2 }) }),
  ],
  tapMap: [() => !!s().picking, () => s().picking({ lat: 1, lng: 1 })],
  type: [
    () => ASKS.includes(s().view) && !s().leaving && (s().view !== "admin" || s().adminTab !== "menu"),
    () => useApp.setState({ unsaved: true }),
  ],
  stay: [() => !!s().leaving, () => useApp.setState({ leaving: null })],
  agree: [
    () => !!s().leaving,
    () => {
      const go = s().leaving;
      useApp.setState({ leaving: null, unsaved: false });
      go();
    },
  ],
  menu: [() => s().view === "list", () => useApp.setState({ menuOpen: !s().menuOpen })],
  trip: [() => s().view === "list", () => s().setView("trip")],
  activity: [() => s().view === "list" && s().role !== "owner", () => s().setView("activity")],
  people: [() => s().view === "list", () => s().openPeople("list")],
  peopleOfTrip: [() => s().view === "trip" && !s().unsaved, () => s().openPeople("trip")],
  settings: [() => s().view === "list" && s().role === "owner", () => s().openAdmin()],
  row: [
    () => s().view === "admin" && s().adminTab === "menu",
    (r) => useApp.setState({ adminTab: r(["trip", "cats", "history"]), cameBy: "menu" }),
  ],
  meet: [() => true, (r) => s().openMeet(r([null, "p2"]), r([1, 2]))],
  history: [() => s().view === "detail", () => s().openHistory(s().sel)],
  briefHistory: [() => s().view === "trip" && !s().unsaved, () => s().openHistory("brief")],
  category: [() => true, (r) => s().setCat(r(["all", "food"]))],
  sub: [() => true, () => s().setSub("local")],
  found: [() => s().searching, (r) => s().openCat("food", r(["", "local"]))], // a category the search offers
  filter: [() => true, (r) => s().setFilters({ who: r(["", "p1"]) })],
  filters: [() => true, () => s().toggleFilters()],
  search: [() => true, () => s().openSearch()],
  cancelSearch: [() => s().searching, () => s().closeSearch()],
  query: [() => s().searching, (r) => s().setQ(r(["c", "ca", ""]))],
  drawer: [() => true, (r) => s().setSnap(r([0, 1, 2]))],
  turn: [
    () => true,
    (r) => {
      [globalThis.innerWidth, globalThis.innerHeight] = r([
        [390, 844],
        [844, 390],
        [1280, 800],
      ]);
    },
  ],
  deleted: [
    () => s().places.size > 0,
    (r) => {
      const id = r([...s().places.keys()]);
      const places = new Map(s().places);
      places.delete(id);
      useApp.setState({ places });
      s().onRemote({ col: "places", id, by: "Ben", byId: "p2", action: "delete", data: place(id) });
    },
  ],
  deletedByMe: [
    () => s().places.size > 0,
    (r) => {
      const id = r([...s().places.keys()]);
      const places = new Map(s().places);
      places.delete(id);
      useApp.setState({ places });
      s().onRemote({ col: "places", id, by: "Ann", byId: "p1", action: "delete", data: place(id) });
    },
  ],
  restored: [
    () => s().places.size < PLACES.length,
    () => useApp.setState({ places: new Map(PLACES.map((x) => [x, place(x)])) }),
  ],
  role: [() => true, (r) => useApp.setState({ role: r(["owner", "editor", "viewer"]) })],
};
/** One event, and then what React does: the screen that is gone cleans up after itself. */
function happen(name, r) {
  const was = mounted();
  const { view, unsaved } = s();
  EVENTS[name][1](r);
  if (mounted() === was) return;
  assert.ok(!unsaved || name === "agree", `${name}: what was typed in ${was} is gone without a question`);
  useApp.setState({
    ...(unsaved ? { unsaved: false, leaving: null } : {}),
    ...(["form", "meet"].includes(view) && s().picking ? { picking: null } : {}),
    ...(view === "list" ? { menuOpen: false } : {}),
  });
}
/** What must be true at any moment. */
function sound() {
  const { view, sel, formId, picking, menuOpen, leaving, unsaved, actDoc, snap } = s();
  assert.ok(view !== "detail" || sel, "a place's page without a place");
  assert.ok(["detail", "form", "activity"].includes(view) || !sel, `${view}: a place is still chosen`);
  assert.ok(view !== "form" || sel === formId, "the form is of another place than the one chosen");
  assert.ok(!picking || ["form", "meet"].includes(view), `${view}: still choosing a point`);
  assert.ok(!menuOpen || view === "list", `${view}: the list's menu is open`);
  assert.ok(!leaving || unsaved, "asks about something that isn't there");
  assert.ok(view !== "admin" || !actDoc, "the settings' history is of one place");
  assert.ok([0, 1, 2].includes(snap), `the drawer stands at ${snap}`);
}

test("on 300 random paths Back leads out, flags agree, and nothing typed goes without a question", () => {
  const seen = new Set();
  for (let seed = 1; seed <= 300; seed++) {
    const rnd = random(seed);
    const r = (list) => list[Math.floor(rnd() * list.length)];
    const path = [];
    useApp.setState(
      {
        ...first,
        places: new Map(PLACES.map((x) => [x, place(x)])),
        roster: [
          { id: "p1", name: "Ann" },
          { id: "p2", name: "Ben" },
        ],
        me: "Ann",
        meId: "p1",
        role: "owner",
      },
      true,
    );
    [globalThis.innerWidth, globalThis.innerHeight] = [390, 844];
    try {
      for (let i = 0; i < 40; i++) {
        const name = r(Object.keys(EVENTS).filter((k) => EVENTS[k][0]()));
        path.push(name);
        seen.add(`${s().view} ${name}`);
        happen(name, r);
        sound();
      }
      // And out: Back closes one thing after the other; asked, the person agrees.
      let n = 0;
      while (inside(s())) {
        assert.ok(++n < 12, `Back goes round in circles in ${mounted()}`);
        path.push("back");
        happen("back", r);
        sound();
        if (s().leaving) {
          path.push("agree");
          happen("agree", r);
          sound();
        }
      }
      assert.ok(!s().picking && !s().sel && !s().q, "the list, with nothing left over");
    } catch (e) {
      e.message = `path ${seed}: ${path.join(" → ")}\n${e.message}`;
      throw e;
    }
  }
  // Every event was tried in every screen in which it can happen.
  const views = ["list", "detail", "form", "trip", "activity", "people", "admin", "meet"];
  for (const v of views)
    for (const e of ["back", "place", "add", "meet", "category", "filters", "deleted", "deletedByMe", "role", "turn"])
      assert.ok(seen.has(`${v} ${e}`), `${e} was never tried in ${v}`);
});

test("Back answers “Leave without saving?” with staying; the question then goes", () => {
  useApp.setState({ ...first, view: "trip", unsaved: true }, true);
  s().back();
  assert.ok(s().leaving);
  assert.equal(s().view, "trip");
  s().back();
  assert.equal(s().leaving, null);
  assert.deepEqual([s().view, s().unsaved], ["trip", true]);
});

test("something that lies over the list counts as open, for the phone's Back", () => {
  useApp.setState({ ...first }, true);
  assert.equal(inside(s()), false);
  useApp.setState({ steps: 1 });
  assert.equal(inside(s()), true);
});

test("a category that the search offers: after the question too, with its kind, and until then the search stays", () => {
  useApp.setState({ ...first, view: "admin", adminTab: "trip", unsaved: true, q: "loc", searching: true }, true);
  s().openCat("food", "local");
  assert.deepEqual([s().view, s().q, s().searching, s().cat], ["admin", "loc", true, "all"]);
  happen("agree");
  assert.deepEqual([s().view, s().q, s().searching, s().cat, s().sub], ["list", "", false, "food", "local"]);
});

/** The list on a phone, with the drawer at this height. */
const list = (snap) => {
  [globalThis.innerWidth, globalThis.innerHeight] = [390, 844];
  useApp.setState(
    { ...first, places: new Map(PLACES.map((x) => [x, place(x)])), me: "Ann", meId: "p1", role: "owner", snap },
    true,
  );
};
test("search on a phone: full height while there is a text, and the earlier height after Cancel", () => {
  for (const before of [0, 1, 2]) {
    list(before);
    s().openSearch();
    s().setQ("c");
    assert.equal(s().snap, 2, "the results stand above the keyboard");
    s().setQ("ca");
    s().closeSearch();
    assert.deepEqual([s().snap, s().q, s().searching], [before, "", false], `from ${before}`);
  }
  list(1);
  s().openSearch();
  s().setQ("c");
  s().openDetail("cafe");
  assert.equal(s().snap, 1, "a place that was found leaves its pin in sight");
});
test("search beside the map moves nothing", () => {
  list(1);
  [globalThis.innerWidth, globalThis.innerHeight] = [820, 1180];
  s().openSearch();
  s().setQ("c");
  assert.equal(s().snap, 1);
});
test("a message stays as long as it takes to read, from 4 to 10 seconds", () => {
  assert.equal(toastTime("Saved"), 4000);
  assert.ok(toastTime("x".repeat(80)) > 6000);
  assert.equal(toastTime("x".repeat(500)), 10_000);
});
