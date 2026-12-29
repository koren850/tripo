// The home screen's own rules (web/src/ui/home, web/src/data/{archive,geofiles}.ts, ui/admin/save.tsx): dates, the map
// area from a destination, a copy of a trip, places as GeoJSON and KML, and which settings two people both changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { OFFLINE, inBounds } from "../../lib/geo.ts";
import { checkTripConfig, checkTripConfigWhole } from "../../lib/shared.ts";
import { importTrip } from "../../lib/archive.ts";
import { routes } from "../../worker/routes/archive.ts";
import { sqliteDb } from "../../worker/trip/db.ts";
import { createTrip } from "../../worker/trip/migrations.ts";
import { list, read, write } from "../../worker/trip/store.ts";

// The app's imports have no file extension (Vite finds them).
registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(/(^|\/)i18n$/.test(s) ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first: the app's modules import each other in a ring
const { byDate, dates, dayAfter, daysBetween, inParts, tripToOpen, when } =
  await import("../../web/src/ui/home/when.ts");
const { areaOf, around, boxAround, common, offlineSize, outside } = await import("../../web/src/ui/home/area.ts");
const { geoJson, kml } = await import("../../web/src/data/geofiles.ts");
const { copyOf, whyArchive } = await import("../../web/src/data/archive.ts");
const { localWithout } = await import("../../web/src/lib/trip.ts");
const { changes, clashes, theirsAndMine, typedOn } = await import("../../web/src/ui/admin/merge.ts");

test("when: soon, under way, over, without dates", () => {
  const trip = { start: "2027-04-10", end: "2027-04-15" };
  assert.deepEqual(when(trip, "2027-04-09"), { kind: "soon", days: 1 });
  assert.deepEqual(when(trip, "2027-04-10"), { kind: "now", day: 1, of: 6 });
  assert.deepEqual(when(trip, "2027-04-15"), { kind: "now", day: 6, of: 6 });
  assert.deepEqual(when(trip, "2027-04-16"), { kind: "past" });
  assert.deepEqual(when({}, "2027-04-16"), { kind: "open" });
  assert.deepEqual(
    when({ start: "2027-02-30" }, "2027-04-16"),
    { kind: "past" },
    "what isn't a real date still doesn't break the page",
  );
  assert.deepEqual(when({ start: "2027-04-10" }, "2027-04-10"), { kind: "now", day: 1, of: null });
  assert.equal(dayAfter("2027-12-31", 1), "2028-01-01");
  assert.equal(daysBetween("2027-03-27", "2027-03-29"), 2, "also over the change to summer time");
  assert.equal(dates(trip, "en-GB").replace(/\s/g, " ").replace(" – ", "–"), "10–15 April 2027");
});
test("typing on while a save is on its way loses nothing", () => {
  const sent = { title: "Mine ", city: "Porto" };
  assert.deepEqual(
    typedOn(sent, sent, { title: "Mine", city: "Porto" }),
    { title: "Mine", city: "Porto" },
    "nothing typed: what was saved",
  );
  assert.deepEqual(typedOn({ title: "Mine again", city: "Porto" }, sent, { title: "Mine", city: "Lisbon" }), {
    title: "Mine again",
    city: "Lisbon",
  });
  assert.deepEqual(typedOn({ bounds: [1], city: undefined }, { bounds: [1], city: "X" }, { bounds: [2] }), {
    bounds: [2],
    city: undefined,
  });
  assert.equal(typedOn("{}", "{}", "{ }"), "{ }");
  assert.equal(typedOn("{1}", "{}", "{ }"), "{1}");
  assert.equal(typedOn(30, 0, 0), 30);
});
test("trips in order: under way, next, without dates, over (latest first)", () => {
  const t = (name, start, end) => ({ name, start, end });
  assert.deepEqual(
    byDate(
      [
        t("old", "2020-01-01", "2020-01-02"),
        t("later", "2027-09-01", "2027-09-02"),
        t("none"),
        t("next", "2027-05-01", "2027-05-02"),
        t("last year", "2026-01-01", "2026-01-02"),
        t("now", "2027-04-01", "2027-04-20"),
      ],
      "2027-04-10",
    ).map((x) => x.name),
    ["now", "next", "later", "none", "last year", "old"],
  );
});

test("which trip opens by itself, and how the list is divided", () => {
  const t = (name, start, end, status = "active") => ({ name, start, end, status });
  const now = "2027-04-10";
  const here = t("here", "2027-04-01", "2027-04-10");
  const here2 = t("here too", "2027-04-10", "2027-04-12");
  const next = t("next", "2027-04-11", "2027-05-02");
  const later = t("later", "2027-09-01", "2027-09-02");
  const someday = t("someday");
  const over = t("over", "2027-04-01", "2027-04-09");
  const archived = t("archived", "2027-04-01", "2027-04-20", "archived");
  const opens = (...trips) => tripToOpen(trips, now)?.name ?? null;
  assert.equal(opens(here, next, later, over), "here", "the only one under way, on its last day");
  assert.equal(opens(here, here2, next), null, "two under way");
  assert.equal(opens(next, over, archived), "next", "the only one that isn't over");
  assert.equal(opens(someday), "someday");
  assert.equal(opens(next, someday), null);
  assert.equal(opens(over), null);
  assert.equal(opens(archived), null);
  assert.equal(opens(), null);
  const parts = (...trips) =>
    Object.values(inParts(byDate(trips, now), now)).map((part) => part.map((trip) => trip.name).join());
  assert.deepEqual(parts(later, over, here2, someday, here, next), ["here,here too", "next,later,someday", "over"]);
  assert.deepEqual(parts(someday, later, next), ["next", "later,someday", ""]);
  assert.deepEqual(parts(someday, over), ["someday", "", "over"]);
  assert.deepEqual(parts(over, archived), ["", "", "archived,over"]);
  assert.deepEqual(parts(over), ["over", "", ""], "a single trip looks as always");
  assert.deepEqual(parts(archived), ["", "", "archived"]);
});

test("a destination gives a map area the server takes, with an offline part that may be saved", () => {
  const places = [
    {
      lat: 38.71,
      lng: -9.14,
      kind: "city",
      bounds: [
        [38.69, -9.23],
        [38.8, -9.09],
      ],
    },
    {
      lat: 35.68,
      lng: 139.69,
      kind: "city",
      bounds: [
        [20.2, 135.8],
        [35.9, 154.2],
      ],
    }, // a town with islands a day away
    {
      lat: 46.4,
      lng: 11.8,
      kind: "state",
      bounds: [
        [45.6, 10.4],
        [47.1, 12.5],
      ],
    },
    {
      lat: 39.6,
      lng: -8,
      kind: "country",
      bounds: [
        [29.8, -31.6],
        [42.2, -6.2],
      ],
    },
    { lat: 38.7123, lng: -9.1412, kind: "house" },
    { lat: -17.7, lng: 179.9, kind: "city" }, // next to the 180° meridian
    { lat: 84.9, lng: 10, kind: "city" },
  ];
  for (const p of places)
    for (const wide of [false, true]) {
      const a = areaOf(p, wide);
      const what = JSON.stringify([p, a]);
      assert.equal(checkTripConfig(a), null, what);
      assert.equal(checkTripConfigWhole(a), null, what);
      assert.ok(inBounds(p.lat, p.lng, a.bounds), what);
      if (["state", "country"].includes(p.kind))
        assert.equal(a.offline, undefined, "a whole country isn't suggested for saving");
      else {
        const o = offlineSize(a.offline.bounds);
        assert.ok(o.fits && o.bytes < OFFLINE.maxBytes, what);
      }
    }
  const [[s], [n]] = areaOf(places[1]).bounds;
  assert.ok(n - s < 2, "far islands don't make a town's map a continent's");
});
test("a region keeps its whole extent, whatever the search calls it; a town doesn't", () => {
  const holds = (p) => {
    const [[s, w], [n, e]] = areaOf(p).bounds;
    const [[S, W], [N, E]] = p.bounds;
    return s <= S && w <= W && n >= N && e >= E;
  };
  const range = {
    lat: 46.2,
    lng: 10.2,
    kind: "other",
    bounds: [
      [43.4, 5],
      [48.4, 16.6],
    ],
  };
  for (const p of [
    range,
    { ...range, kind: undefined },
    {
      lat: 60.5,
      lng: 24,
      kind: "county",
      bounds: [
        [59.8, 21.5],
        [61.2, 26.5],
      ],
    },
    {
      lat: 40,
      lng: 9,
      kind: "other",
      bounds: [
        [38.8, 8.1],
        [41.3, 9.9],
      ],
    },
  ]) {
    assert.ok(holds(p), JSON.stringify([p, areaOf(p)]));
    assert.equal(areaOf(p).offline, undefined);
    assert.equal(checkTripConfig(areaOf(p)), null);
  }
  const lake = {
    lat: 46,
    lng: 8.7,
    kind: "other",
    bounds: [
      [45.8, 8.5],
      [46.2, 8.9],
    ],
  };
  assert.ok(holds(lake) && areaOf(lake).offline, "a small one can also be saved whole");
  for (const kind of ["city", "district", "locality"]) assert.ok(!holds({ ...range, kind }), kind);
});
test("two people change the settings at once: only what both changed is lost to the other", () => {
  const base = { title: "A", city: "Lisbon", start: "2027-04-10", units: "mi", updatedAt: 1 };
  const theirs = { ...base, title: "B", tz: "Europe/Lisbon", updatedAt: 2 };
  const mine = changes({ title: "C", city: "Porto", start: null, units: "mi" }, base);
  const keys = clashes(mine, base, theirs);
  assert.deepEqual([mine, keys], [{ title: "C", city: "Porto", start: null }, ["title"]]);
  assert.deepEqual(theirsAndMine(mine, base, theirs, keys), {
    title: "B",
    city: "Porto",
    units: "mi",
    tz: "Europe/Lisbon",
    updatedAt: 2,
  });
  // what belongs together goes together: my "only these categories" must not empty their list, nor my centre leave their area
  const cats = { base: "none", categories: { food: 1, sight: 2 }, quick: ["veg"] };
  const hers = { categories: { market: 1 } };
  const both = clashes(cats, {}, hers);
  assert.deepEqual(
    [both, theirsAndMine(cats, {}, hers, both)],
    [["base", "categories"], { categories: { market: 1 }, quick: ["veg"] }],
  );
  assert.deepEqual(clashes({ center: 1, bounds: 1, offline: 1 }, {}, { bounds: 2 }), ["center", "bounds", "offline"]);
  // all settings as text: what is missing in mine was removed there
  const whole = { title: "C", city: "Porto", start: "2027-04-10", color: "#c2461f", updatedAt: 1 };
  const all = clashes(whole, base, theirs, true);
  assert.deepEqual(all, ["title", "tz"]);
  assert.deepEqual(theirsAndMine(whole, base, theirs, all, true), {
    title: "B",
    city: "Porto",
    start: "2027-04-10",
    color: "#c2461f",
    tz: "Europe/Lisbon",
    updatedAt: 2,
  });
});
test("a new title or place takes the old names in other languages along", () => {
  const local = { pt: { title: "Viagem", city: "Lisboa" }, ru: { title: "Поездка" } };
  assert.deepEqual(localWithout(local, { title: true }), { pt: { city: "Lisboa" } });
  assert.deepEqual(localWithout(local, { city: true }), { pt: { title: "Viagem" }, ru: { title: "Поездка" } });
  assert.equal(localWithout(local, { title: true, city: true }), null);
  assert.equal(localWithout(undefined, {}), null);
});
test("places outside an area, and an area that holds them", () => {
  const b = boxAround({ lat: 38.7, lng: -9.1 }, 5);
  const far = { lat: 39.5, lng: -8 };
  const places = [{ lat: 38.7, lng: -9.1 }, far, { lat: null, lng: null }];
  assert.deepEqual(outside(places, b), [far]);
  assert.deepEqual(outside(places, around(places)), []);
  assert.equal(around([{ lat: null }]), null);
  assert.equal(common(b, boxAround(far, 1)), null);
});

const PINS = [
  {
    name: "Café <Azul> & “Sol”\u0007",
    lat: 38.7,
    lng: -9.1,
    cat: "Food & drink",
    color: "#c2461f",
    about: "Good ]]> tarts",
    url: "javascript:alert(1)",
    must: true,
  },
  { name: "Nowhere", lat: null, lng: null, cat: "Food & drink" },
  { name: "On the line", lat: 0, lng: 0, cat: "Sights", url: "https://example.com/?a=1&b=2" },
];
test("GeoJSON: longitude first, only places with a position, only web links", () => {
  const { type, features } = JSON.parse(geoJson(PINS));
  assert.equal(type, "FeatureCollection");
  assert.deepEqual(
    features.map((f) => f.geometry.coordinates),
    [
      [-9.1, 38.7],
      [0, 0],
    ],
  );
  assert.deepEqual(features[0].properties, {
    name: PINS[0].name,
    category: "Food & drink",
    description: "Good ]]> tarts",
    wishlist: true,
    "marker-color": "#c2461f",
  });
  assert.equal(features[1].properties.url, "https://example.com/?a=1&b=2");
});
test("KML: a folder for each category, everything escaped, colours in KML's order", () => {
  const x = kml(PINS, "Us & <them>");
  assert.ok(
    x.includes("<name>Us &#38; &#60;them&#62;</name>") &&
      x.includes("<Folder><name>Food &#38; drink</name>") &&
      x.includes("<color>ff1f46c2</color>") &&
      x.includes("<coordinates>-9.1,38.7</coordinates>"),
  );
  assert.ok(!/<Azul>|\u0007|javascript|Nowhere/.test(x));
  assert.equal((x.match(/<Placemark>/g) || []).length, 2);
  assert.equal((x.match(/<Folder>/g) || []).length, (x.match(/<\/Folder>/g) || []).length);
});

/* ---------- a copy ---------- */
const id = (c) => c.repeat(32);
const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const doc = (col, i, data, more = {}) => ({ col, id: i, version: 4, updated_at: 1, data, ...more });
const archive = {
  key: "a".repeat(64),
  manifest: { format: "tripmap", version: 1 },
  last: 9,
  skipped: [],
  bytes: 20,
  people: [{ id: "anna", name: "Anna", role: "owner", lang: "en", created_at: 1 }],
  history: [{ id: 9 }],
  docs: [
    doc("trip", "config", {
      title: "Lisbon",
      city: "Lisbon",
      start: "2027-04-10",
      end: "2027-04-15",
      color: "#c2461f",
      local: { pt: { title: "Viagem", city: "Lisboa" }, ru: { title: "Поездка" } },
      assistant: { delete: true },
      updatedBy: "Anna",
    }),
    doc("trip", "brief", { text: "Flight XY123" }),
    doc("i18n", "pt", { name: "Português", strings: { Add: "Juntar" }, updatedBy: "Anna" }),
    doc("marks", "tart.anna", { want: true }),
    doc("places", "tart", {
      name: "Tart",
      cat: "food",
      lat: 38.7,
      lng: -9.1,
      by: "Anna",
      done: true,
      booked: true,
      bookedAt: 5,
      bookRef: "SECRET",
      day: "2027-04-11",
      time: "10:00",
      for: ["anna"],
      notes: "Anna owes me",
      about: "Good",
      tags: ["pastry"],
      img: `asset:${id("a")}`,
      tr: { pt: { about: "Bom", notes: "privado" } },
      updatedBy: "Anna",
    }),
    doc("places", "flat", { name: "Our flat", cat: "stay", guests: ["anna"], img: `asset:${id("b")}` }),
    doc("places", "gone", { name: "Gone", cat: "food" }, { deleted: true }),
  ],
  media: ["a", "b"]
    .flatMap((c) => [id(c), `${id(c)}-s`])
    .map((x) => ({ id: x, type: "image/jpeg", size: 5, created_at: 1 })),
  photo: async () => bytes,
};
test("a copy keeps what was found and leaves people, stays, notes and bookings behind", async () => {
  const c = await copyOf(archive, { places: true, title: "Lisbon again", start: "2028-05-01", end: "" });
  const all = JSON.stringify(c.docs);
  assert.deepEqual(
    c.docs.map((d) => `${d.col}/${d.id}`),
    ["trip/config", "i18n/pt", "places/tart"],
  );
  assert.deepEqual(c.docs[0].data, {
    city: "Lisbon",
    color: "#c2461f",
    title: "Lisbon again",
    start: "2028-05-01",
    local: { pt: { city: "Lisboa" } },
  });
  assert.deepEqual(c.docs[2].data, {
    name: "Tart",
    cat: "food",
    lat: 38.7,
    lng: -9.1,
    about: "Good",
    tags: ["pastry"],
    img: `asset:${id("a")}`,
    tr: { pt: { about: "Bom" } },
  });
  assert.doesNotMatch(all, /Anna|anna|SECRET|XY123|privado/);
  assert.deepEqual(
    c.media.map((m) => m.id),
    [id("a"), `${id("a")}-s`],
  );
  assert.deepEqual([c.people, c.history, c.last, c.bytes], [[], [], 0, 10]);
  assert.match(c.key, /^[0-9a-f]{64}$/);
  const only = await copyOf(archive, { places: false, title: "Empty" });
  assert.deepEqual([only.docs.length, only.media.length], [2, 0]);
  assert.notEqual(only.key, c.key);
});
test("a copy of an unchanged trip is the same archive, so one that stopped can go on", async () => {
  const how = { places: true, title: "Again", start: "2028-05-01", end: "" };
  assert.equal(
    (await copyOf(archive, how)).key,
    (await copyOf(structuredClone({ ...archive, photo: undefined }), how)).key,
  );
  assert.notEqual((await copyOf(archive, { ...how, title: "Other" })).key, (await copyOf(archive, how)).key);
});
test("a copy goes into a new trip that has a history of its own already", async () => {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  const owner = { id: "nora", name: "Nora", role: "owner", passkeyAt: null };
  createTrip(db);
  db.run("INSERT INTO people (id, name, role, created_at) VALUES ('nora', 'Nora', 'owner', 1)");
  for (const title of ["New", "New 2", "New 3"])
    write(db, { actor: owner, col: "trip", id: "config", mode: "patch", body: { title } });
  const request = async (path, init) =>
    routes["POST import"](new Request(`https://x.example/t/t1/api/${path}`, init), {
      db,
      actor: owner,
      params: { tripId: "t1" },
      now: 5,
      broadcast: () => {},
    });
  const r = await importTrip(request, await copyOf(archive, { places: true, title: "Again" }));
  assert.deepEqual([r.places, r.media, r.people, r.owner.id], [1, 2, 0, "nora"]);
  assert.equal(read(db, "trip", "config").data.title, "Again");
  assert.deepEqual(
    list(db, "places").map((p) => p.id),
    ["tart"],
  );
  assert.equal(
    new Set(db.all("SELECT id FROM activity").map((x) => x.id)).size,
    4,
    "three edits and the import, each in its own row",
  );
});
test("what went wrong with a file, in words; the passkey question passes through", () => {
  const e = (code, message) => Object.assign(new Error(message), { name: "ArchiveError", code });
  assert.match(whyArchive(e("bad_archive", "this is not a zip file")), /this is not a zip file/);
  assert.match(whyArchive(e("trip_deleted")), /deleted/);
  assert.equal(whyArchive(e("passkey_needed")), null);
  assert.equal(whyArchive(new Error("x")), null);
});
test("the app and the server agree how long a deleted trip can come back", () => {
  const days = (f) =>
    /export const TRASH_DAYS = (\d+);/.exec(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"))?.[1];
  assert.equal(days("web/src/ui/home/when.ts"), days("worker/trip/object.ts"));
});
