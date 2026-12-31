// The admin's pages (web/src/ui/home/admin/): what needs attention, and finding a trip among many.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import test from "node:test";

// The app's imports have no file extension (Vite finds them).
registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(/(^|\/)i18n$/.test(s) ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first: the app's modules import each other in a ring
const { mattersOf } = await import("../../web/src/ui/home/admin/attention.ts");
const { findTrips } = await import("../../web/src/ui/home/admin/find.ts");

const NOW = Date.parse("2027-06-15T12:00:00Z");
const DAY = 86_400_000;
const fine = {
  owners: 1,
  waiting: false,
  importing: false,
  bytes: 10,
  limit: 100,
  refused: 0,
  places: 3,
  active_at: 1,
};
const trip = (id, more = {}) => ({ id, slug: id, name: id, status: "active", ...more });
const kinds = (trips, numbers, passkeys = 2) =>
  mattersOf(trips, (id) => numbers[id], passkeys, NOW).map((m) => (m.trip ? `${m.kind} ${m.trip.id}` : m.kind));

test("what needs the admin, the most pressing first", () => {
  assert.deepEqual(kinds([trip("a")], { a: fine }), []);
  assert.deepEqual(kinds([], {}, undefined), [], "nothing is said before it is known");
  assert.deepEqual(kinds([trip("a")], {}), [], "a trip that wasn't asked yet");
  const trips = ["over", "full", "owner", "refused", "import", "down"].map((id) => trip(id));
  const numbers = {
    over: { ...fine, end: "2027-05-10" },
    full: { ...fine, bytes: 81 },
    owner: { ...fine, owners: 0 },
    refused: { ...fine, refused: 2 },
    import: { ...fine, importing: true },
    down: { failed: true, at: 1 },
  };
  assert.deepEqual(kinds(trips, numbers, 1), [
    "unreachable down",
    "noOwner owner",
    "importing import",
    "full full",
    "refused refused",
    "onePasskey",
    "over over",
  ]);
  assert.deepEqual(
    kinds([trip("a"), trip("b")], {
      a: { ...fine, outside: 2, bytes: 3e9, limit: 1e10 },
      b: { ...fine, deleted: 7, bytes: 2e9, limit: 1e10 },
    }),
    ["deleted b", "storage", "outside a"],
  );
  assert.deepEqual(
    kinds([trip("a")], { a: { ...fine, owners: 0, waiting: true } }),
    [],
    "its invitation is on the way",
  );
});

test("a trip is long over 30 days after its last day, and an archived one is done with", () => {
  const ends = (end, status = "active") => kinds([trip("a", { status })], { a: { ...fine, end } });
  assert.deepEqual(ends("2027-05-16"), []);
  assert.deepEqual(ends("2027-05-15"), ["over a"]);
  assert.deepEqual(ends("2027-05-15", "archived"), []);
  assert.deepEqual(kinds([trip("a")], { a: { ...fine, start: "2027-01-01" } }), ["over a"], "only a first day");
});

test("a deleted trip is mentioned in its last week, and nothing else is said of it", () => {
  const deleted = (days) => trip("a", { status: "deleted", deleted_at: NOW - days * DAY });
  assert.deepEqual(kinds([deleted(20)], { a: { ...fine, owners: 0 } }), []);
  const [soon] = mattersOf([deleted(28)], () => undefined, 2, NOW);
  assert.deepEqual([soon.kind, soon.n], ["erased", 2]);
  assert.equal(mattersOf([deleted(31)], () => undefined, 2, NOW)[0].n, 0);
});

test("finding a trip: without accents, in any language, every word; the state and the order", () => {
  const trips = [
    trip("spain", { name: "Málaga", start: "2027-01-01" }),
    trip("alps", {
      name: "Alps",
      city: "Bolzano",
      local: { de: { title: "Alpen", city: "Bozen" } },
      start: "2027-03-01",
    }),
    trip("old", { name: "Old", status: "archived" }),
    trip("bin", { name: "Bin Malaga", status: "deleted" }),
    trip("down", { name: "Down", status: "unavailable" }),
  ];
  const numbers = { spain: { ...fine, active_at: 5, bytes: 1 }, alps: { ...fine, active_at: 9, bytes: 7 } };
  const find = (o) =>
    findTrips(trips, (id) => numbers[id], { query: "", state: "all", order: "name", ...o }).map((x) => x.id);
  assert.deepEqual(find({}), ["alps", "down", "spain", "old"]);
  assert.deepEqual(find({ query: "malaga" }), ["bin", "spain"], "a search also finds deleted ones");
  assert.deepEqual(find({ query: " BOZEN alp " }), ["alps"]);
  assert.deepEqual(find({ query: "alps malaga" }), []);
  assert.deepEqual(find({ state: "active" }), ["alps", "down", "spain"]);
  assert.deepEqual(find({ state: "deleted" }), ["bin"]);
  assert.deepEqual(find({ order: "active" }), ["alps", "spain", "down", "old"]);
  const made = [...trips, trip("new", { created_at: 7 })]; // by an assistant, a moment ago
  assert.deepEqual(
    findTrips(made, (id) => numbers[id], { query: "", state: "all", order: "active" })
      .map((x) => x.id)
      .slice(0, 3),
    ["alps", "new", "spain"],
    "a trip that nobody has opened yet stands where it was made",
  );
  assert.deepEqual(find({ order: "size" }).slice(0, 2), ["alps", "spain"]);
  assert.deepEqual(find({ order: "date" }).slice(0, 2), ["alps", "spain"]);
});
