// The home screen's own rules (web/src/ui/home, web/src/data/{archive,geofiles}.ts, ui/admin/save.tsx): dates, the map
// area from a destination, a copy of a trip, places as GeoJSON and KML, and which settings two people both changed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { DatabaseSync } from "node:sqlite";
import { OFFLINE, inBounds } from "../../lib/geo.js";
import { checkTripConfig, checkTripConfigWhole } from "../../lib/shared.js";
import { importTrip } from "../../lib/archive.js";
import { routes } from "../../worker/routes/archive.js";
import { sqliteDb } from "../../worker/trip/db.js";
import { createTrip } from "../../worker/trip/migrations.js";
import { list, read, write } from "../../worker/trip/store.js";

// The app's imports have no file extension (Vite finds them).
registerHooks({ resolve: (s, c, next) => (s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
  ? next(/(^|\/)i18n$/.test(s) ? `${s}/index.ts` : `${s}.ts`, c) : next(s, c)) });
await import("../../web/src/data/store.ts"); // first: the app's modules import each other in a ring
const { byDate, dates, dayAfter, daysBetween, when } = await import("../../web/src/ui/home/when.ts");
const { areaOf, around, boxAround, common, offlineSize, outside } = await import("../../web/src/ui/home/area.ts");
const { geoJson, kml } = await import("../../web/src/data/geofiles.ts");
const { copyOf, whyArchive } = await import("../../web/src/data/archive.ts");

test("when: soon, under way, over, without dates", () => {
  const trip = { start: "2027-04-10", end: "2027-04-15" };
  assert.deepEqual(when(trip, "2027-04-09"), { kind: "soon", days: 1 });
  assert.deepEqual(when(trip, "2027-04-10"), { kind: "now", day: 1, of: 6 });
  assert.deepEqual(when(trip, "2027-04-15"), { kind: "now", day: 6, of: 6 });
  assert.deepEqual(when(trip, "2027-04-16"), { kind: "past" });
  assert.deepEqual(when({}, "2027-04-16"), { kind: "open" });
  assert.deepEqual(when({ start: "2027-02-30" }, "2027-04-16"), { kind: "past" }, "what isn't a real date still doesn't break the page");
  assert.deepEqual(when({ start: "2027-04-10" }, "2027-04-10"), { kind: "now", day: 1, of: null });
  assert.equal(dayAfter("2027-12-31", 1), "2028-01-01");
  assert.equal(daysBetween("2027-03-27", "2027-03-29"), 2, "also over the change to summer time");
  assert.equal(dates(trip, "en-GB").replace(/\s/g, " ").replace(" – ", "–"), "10–15 April 2027");
});
test("trips in order: under way, next, without dates, over (latest first)", () => {
  const t = (name, start, end) => ({ name, start, end });
  assert.deepEqual(byDate([t("old", "2020-01-01", "2020-01-02"), t("later", "2027-09-01", "2027-09-02"), t("none"), t("next", "2027-05-01", "2027-05-02"), t("last year", "2026-01-01", "2026-01-02"), t("now", "2027-04-01", "2027-04-20")], "2027-04-10").map((x) => x.name), ["now", "next", "later", "none", "last year", "old"]);
});

test("a destination gives a map area the server takes, with an offline part that may be saved", () => {
  const places = [
    { lat: 38.71, lng: -9.14, kind: "city", bounds: [[38.69, -9.23], [38.8, -9.09]] },
    { lat: 35.68, lng: 139.69, kind: "city", bounds: [[20.2, 135.8], [35.9, 154.2]] }, // a town with islands a day away
    { lat: 46.4, lng: 11.8, kind: "state", bounds: [[45.6, 10.4], [47.1, 12.5]] },
    { lat: 39.6, lng: -8, kind: "country", bounds: [[29.8, -31.6], [42.2, -6.2]] },
    { lat: 38.7123, lng: -9.1412, kind: "house" },
    { lat: -17.7, lng: 179.9, kind: "city" }, // next to the 180° meridian
    { lat: 84.9, lng: 10, kind: "city" },
  ];
  for (const p of places) for (const wide of [false, true]) {
    const a = areaOf(p, wide), what = JSON.stringify([p, a]);
    assert.equal(checkTripConfig(a), null, what);
    assert.equal(checkTripConfigWhole(a), null, what);
    assert.ok(inBounds(p.lat, p.lng, a.bounds), what);
    if (["state", "country"].includes(p.kind)) assert.equal(a.offline, undefined, "a whole country isn't suggested for saving");
    else { const o = offlineSize(a.offline.bounds); assert.ok(o.fits && o.bytes < OFFLINE.maxBytes, what); }
  }
  const [[s], [n]] = areaOf(places[1]).bounds;
  assert.ok(n - s < 2, "far islands don't make a town's map a continent's");
});
test("places outside an area, and an area that holds them", () => {
  const b = boxAround({ lat: 38.7, lng: -9.1 }, 5), far = { lat: 39.5, lng: -8 }, places = [{ lat: 38.7, lng: -9.1 }, far, { lat: null, lng: null }];
  assert.deepEqual(outside(places, b), [far]);
  assert.deepEqual(outside(places, around(places)), []);
  assert.equal(around([{ lat: null }]), null);
  assert.equal(common(b, boxAround(far, 1)), null);
});

const PINS = [{ name: "Café <Azul> & “Sol”\u0007", lat: 38.7, lng: -9.1, cat: "Food & drink", color: "#c2461f", about: "Good ]]> tarts", url: "javascript:alert(1)", must: true }, { name: "Nowhere", lat: null, lng: null, cat: "Food & drink" }, { name: "On the line", lat: 0, lng: 0, cat: "Sights", url: "https://example.com/?a=1&b=2" }];
test("GeoJSON: longitude first, only places with a position, only web links", () => {
  const { type, features } = JSON.parse(geoJson(PINS));
  assert.equal(type, "FeatureCollection");
  assert.deepEqual(features.map((f) => f.geometry.coordinates), [[-9.1, 38.7], [0, 0]]);
  assert.deepEqual(features[0].properties, { name: PINS[0].name, category: "Food & drink", description: "Good ]]> tarts", wishlist: true, "marker-color": "#c2461f" });
  assert.equal(features[1].properties.url, "https://example.com/?a=1&b=2");
});
test("KML: a folder for each category, everything escaped, colours in KML's order", () => {
  const x = kml(PINS, "Us & <them>");
  assert.ok(x.includes("<name>Us &#38; &#60;them&#62;</name>") && x.includes("<Folder><name>Food &#38; drink</name>") && x.includes("<color>ff1f46c2</color>") && x.includes("<coordinates>-9.1,38.7</coordinates>"));
  assert.ok(!/<Azul>|\u0007|javascript|Nowhere/.test(x));
  assert.equal((x.match(/<Placemark>/g) || []).length, 2);
  assert.equal((x.match(/<Folder>/g) || []).length, (x.match(/<\/Folder>/g) || []).length);
});

/* ---------- a copy ---------- */
const id = (c) => c.repeat(32), bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1]);
const doc = (col, i, data, more = {}) => ({ col, id: i, version: 4, updated_at: 1, data, ...more });
const archive = {
  key: "a".repeat(64), manifest: { format: "tripmap", version: 1 }, last: 9, skipped: [], bytes: 20, people: [{ id: "anna", name: "Anna", role: "owner", lang: "en", created_at: 1 }], history: [{ id: 9 }],
  docs: [
    doc("trip", "config", { title: "Lisbon", city: "Lisbon", start: "2027-04-10", end: "2027-04-15", color: "#c2461f", local: { pt: { title: "Viagem", city: "Lisboa" }, ru: { title: "Поездка" } }, assistant: { delete: true }, updatedBy: "Anna" }),
    doc("trip", "brief", { text: "Flight XY123" }), doc("i18n", "pt", { name: "Português", strings: { Add: "Juntar" }, updatedBy: "Anna" }), doc("marks", "tart.anna", { want: true }),
    doc("places", "tart", { name: "Tart", cat: "food", lat: 38.7, lng: -9.1, by: "Anna", done: true, booked: true, bookedAt: 5, bookRef: "SECRET", day: "2027-04-11", time: "10:00", for: ["anna"], notes: "Anna owes me", about: "Good", tags: ["pastry"], img: `asset:${id("a")}`, tr: { pt: { about: "Bom", notes: "privado" } }, updatedBy: "Anna" }),
    doc("places", "flat", { name: "Our flat", cat: "stay", guests: ["anna"], img: `asset:${id("b")}` }), doc("places", "gone", { name: "Gone", cat: "food" }, { deleted: true }),
  ],
  media: ["a", "b"].flatMap((c) => [id(c), `${id(c)}-s`]).map((x) => ({ id: x, type: "image/jpeg", size: 5, created_at: 1 })), photo: async () => bytes,
};
test("a copy keeps what was found and leaves people, stays, notes and bookings behind", async () => {
  const c = await copyOf(archive, { places: true, title: "Lisbon again", start: "2028-05-01", end: "" }), all = JSON.stringify(c.docs);
  assert.deepEqual(c.docs.map((d) => `${d.col}/${d.id}`), ["trip/config", "i18n/pt", "places/tart"]);
  assert.deepEqual(c.docs[0].data, { city: "Lisbon", color: "#c2461f", title: "Lisbon again", start: "2028-05-01", local: { pt: { city: "Lisboa" } } });
  assert.deepEqual(c.docs[2].data, { name: "Tart", cat: "food", lat: 38.7, lng: -9.1, about: "Good", tags: ["pastry"], img: `asset:${id("a")}`, tr: { pt: { about: "Bom" } } });
  assert.doesNotMatch(all, /Anna|anna|SECRET|XY123|privado/);
  assert.deepEqual(c.media.map((m) => m.id), [id("a"), `${id("a")}-s`]);
  assert.deepEqual([c.people, c.history, c.last, c.bytes], [[], [], 0, 10]);
  assert.match(c.key, /^[0-9a-f]{64}$/);
  const only = await copyOf(archive, { places: false, title: "Empty" });
  assert.deepEqual([only.docs.length, only.media.length], [2, 0]);
  assert.notEqual(only.key, c.key);
});
test("a copy goes into a new trip that has a history of its own already", async () => {
  const db = sqliteDb(new DatabaseSync(":memory:")), owner = { id: "nora", name: "Nora", role: "owner", passkeyAt: null };
  createTrip(db);
  db.run("INSERT INTO people (id, name, role, created_at) VALUES ('nora', 'Nora', 'owner', 1)");
  for (const title of ["New", "New 2", "New 3"]) write(db, { actor: owner, col: "trip", id: "config", mode: "patch", body: { title } });
  const request = async (path, init) => routes["POST import"](new Request(`https://x.example/t/t1/api/${path}`, init), { db, actor: owner, params: { tripId: "t1" }, now: 5, broadcast: () => {} });
  const r = await importTrip(request, await copyOf(archive, { places: true, title: "Again" }));
  assert.deepEqual([r.places, r.media, r.people, r.owner.id], [1, 2, 0, "nora"]);
  assert.equal(read(db, "trip", "config").data.title, "Again");
  assert.deepEqual(list(db, "places").map((p) => p.id), ["tart"]);
  assert.equal(new Set(db.all("SELECT id FROM activity").map((x) => x.id)).size, 4, "three edits and the import, each in its own row");
});
test("what went wrong with a file, in words; the passkey question passes through", () => {
  const e = (code, message) => Object.assign(new Error(message), { name: "ArchiveError", code });
  assert.match(whyArchive(e("bad_archive", "this is not a zip file")), /this is not a zip file/);
  assert.match(whyArchive(e("trip_deleted")), /deleted/);
  assert.equal(whyArchive(e("passkey_needed")), null);
  assert.equal(whyArchive(new Error("x")), null);
});
test("the app and the server agree how long a deleted trip can come back", () => {
  const days = (f) => /export const TRASH_DAYS = (\d+);/.exec(readFileSync(new URL(`../../${f}`, import.meta.url), "utf8"))?.[1];
  assert.equal(days("web/src/ui/home/api.ts"), days("worker/trip/object.js"));
});
