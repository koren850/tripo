// The history's rules (web/src/ui/activity/versions.ts), and what the settings work out without a screen: the days under
// Stats and storage, numbers with their units, the names of the icons, and the editor's lists. Invented places only.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { sqliteDb } from "../../worker/trip/db.js";
import { PLACE_FIELDS } from "../../lib/schema.js";
import { createTrip } from "../../worker/trip/migrations.js";
import { activity, restore, write } from "../../worker/trip/store.js";
import { DatabaseSync } from "node:sqlite";

// The app's imports have no file extension (Vite finds them).
registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(/(^|\/)i18n$/.test(s) ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
await import("../../web/src/data/store.ts"); // first: the app's modules import each other in a ring
const { ICON_KEYS, setCategories } = await import("../../web/src/lib/places.ts");
const { LABEL, wordOf } = await import("../../web/src/ui/activity/words.ts");
const { offerOf, rowOfVersion } = await import("../../web/src/ui/activity/versions.ts");
const { addTo, moveAt, removeAt } = await import("../../web/src/ui/admin/categoryDraft.ts");
const { lastDays } = await import("../../web/src/ui/admin/days.ts");
const { ICON_NAMES } = await import("../../web/src/ui/admin/iconNames.ts");
const { count, distance, megabytes, widthAndHeight } = await import("../../web/src/ui/admin/numbers.ts");

test("values that are keys are shown as words", () => {
  setCategories({
    base: "none",
    categories: { cat11: { name: "Bakeries", icon: "food", subs: [["s1", "Sourdough"]] } },
  });
  assert.equal(wordOf("cat", "cat11"), "Bakeries");
  assert.equal(wordOf("cat", "gone"), null, "a category that is gone is not called by another one's name");
  assert.equal(wordOf("sub", "s1", "cat11"), "Sourdough");
  assert.equal(wordOf("sub", "s1"), "Sourdough", "also when the place is gone");
  assert.equal(wordOf("sub", "constructor"), null);
  assert.equal(wordOf("veg", "limited"), "Little choice");
  assert.equal(wordOf("crowd", "packed"), "Packed");
  assert.equal(wordOf("status", "closed"), "Closed");
  assert.equal(wordOf("tips", "food"), null);
  setCategories({});
});

test("every field that a change can list has a name", () => {
  const quiet = ["by", "order"]; // never listed
  for (const field of Object.keys(PLACE_FIELDS)) if (!quiet.includes(field)) assert.ok(LABEL[field], field);
});

test("what a row of the history offers", () => {
  const doc = (version, data = { name: "Tasca Azul" }) => ({ col: "places", id: "tasca", version, seq: 9, data });
  const row = (action, version) => ({ col: "places", doc_id: "tasca", action, version });
  assert.equal(offerOf(row("update", 3), doc(3)), "current");
  assert.equal(offerOf(row("restore", 3), doc(3)), "current");
  assert.equal(offerOf(row("update", 2), doc(3)), "restore");
  assert.equal(offerOf(row("delete", 2), doc(3)), "is back");
  for (const gone of [undefined, { ...doc(4, null), deleted: true }]) {
    assert.equal(offerOf(row("delete", 4), gone), "bring back");
    assert.equal(offerOf(row("update", 3), gone), "restore", "an earlier version of what is gone can come back too");
  }
  // rows of an imported file may have no version: nothing is claimed about them
  assert.equal(offerOf(row("update", null), doc(3)), "restore");
});

test("the rows and the documents of the server fit together", () => {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  createTrip(db, { id: "t", now: 1 });
  const actor = { id: "o", name: "Anna", role: "owner" };
  const does = (mode, body) => write(db, { actor, col: "places", id: "tasca", mode, body });
  const last = () => activity(db, { limit: 1 })[0];
  const now = () => {
    const [row] = db.all("SELECT col, id, version, seq, deleted, data FROM docs WHERE id = 'tasca'");
    return { ...row, deleted: !!row.deleted, data: row.deleted ? null : JSON.parse(row.data) };
  };
  const offers = () =>
    activity(db)
      .map((row) => `${row.action}: ${offerOf(row, now())}`)
      .reverse();
  assert.ok(does("create", { name: "Tasca Azul", cat: "food" }).ok);
  assert.ok(does("patch", { hours: "9 to 5" }).ok);
  assert.deepEqual(offers(), ["create: restore", "update: current"]);
  assert.ok(does("delete").ok);
  assert.deepEqual(offers(), ["create: restore", "update: restore", "delete: bring back"]);
  assert.ok("ok" in restore(db, { actor, entry: last().id }));
  assert.deepEqual(offers(), ["create: restore", "update: restore", "delete: is back", "restore: current"]);
  // the version from before a restore is found again, to undo it
  const { version } = now();
  assert.equal(rowOfVersion(activity(db), last(), version).action, "restore");
  // the same version once more changes nothing, and the answer says so (activity/restore.ts then doesn't claim success)
  const written = restore(db, { actor, entry: activity(db).find((row) => row.action === "update").id });
  assert.equal(written.action, "none");
});

test("the way back is a row that still holds the version, of the same document", () => {
  const row = (id, more) => ({
    id,
    col: "places",
    doc_id: "a",
    action: "update",
    version: 2,
    restorable: true,
    ...more,
  });
  const of = { col: "places", doc_id: "a", action: "update", version: 1 };
  const others = [
    row(1, { restorable: false }),
    row(2, { doc_id: "b" }),
    row(3, { action: "delete" }),
    row(4, { version: 1 }),
  ];
  assert.equal(rowOfVersion(others, of, 2), undefined);
  assert.equal(rowOfVersion([...others, row(5)], of, 2).id, 5);
});

test("the last 14 days have a day each, also those on which nothing happened", () => {
  const now = Date.parse("2027-03-02T10:00:00Z");
  const some = { day: "2027-02-27", changes: 4, signins: 1, blocked: 0 };
  const tooOld = { day: "2027-02-16", changes: 9, signins: 0, blocked: 0 };
  const days = lastDays([tooOld, some], now);
  assert.equal(days.length, 14);
  assert.deepEqual([days[0].day, days[13].day], ["2027-02-17", "2027-03-02"]);
  assert.deepEqual(
    days.filter((day) => day.changes),
    [some],
  );
  assert.deepEqual(days[12], { day: "2027-03-01", changes: 0, signins: 0, blocked: 0 });
});

test("numbers with their units, each kept in one piece", () => {
  const plain = (text) => {
    assert.match(text, /^\u2068.*\u2069$/);
    return text.slice(1, -1);
  };
  assert.equal(count(1234), "1,234");
  assert.equal(plain(megabytes(1048576 * 4.5)), "4.5 MB");
  assert.equal(plain(megabytes(1048576 * 0.6)), "0.6 MB");
  assert.equal(plain(distance(7, false)), "7 km");
  assert.equal(plain(distance(7, true)), "4.3 mi");
  assert.equal(plain(widthAndHeight([33.4, 28.1], false)), "33 × 28 km");
  assert.equal(plain(widthAndHeight([12, 6.5], false)), "12 × 6.5 km");
});

test("every drawing of the category editor has a name", () => {
  assert.deepEqual(Object.keys(ICON_NAMES).sort(), [...ICON_KEYS].sort());
});

test("adding, removing and moving in a list of the editor", () => {
  const list = ["a", "b"];
  addTo(list, "c");
  moveAt(list, 2, -1);
  assert.deepEqual(list, ["a", "c", "b"]);
  moveAt(list, 0, 1);
  removeAt(list, 1);
  assert.deepEqual(list, ["c", "b"]);
});
