// Undoing many changes at once (worker/trip/undo.ts), and what needs the owner (worker/trip/attention.ts), on node:sqlite.
// Invented people and places.
import assert from "node:assert/strict";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";
import { LIMITS } from "../../lib/schema.ts";
import { attentionOf } from "../../worker/trip/attention.ts";
import { setMeta, sqliteDb } from "../../worker/trip/db.ts";
import { createTrip } from "../../worker/trip/migrations.ts";
import { addPerson } from "../../worker/trip/people.ts";
import { freeSpace } from "../../worker/trip/space.ts";
import { list, read, write } from "../../worker/trip/store.ts";
import { planUndo, rowsSince, undoMany } from "../../worker/trip/undo.ts";

const ann = { id: "p1", name: "Ann", role: "owner" };
const ben = { id: "p2", name: "Ben", role: "editor" };
const eva = { id: "p3", name: "Eva", role: "owner" };
const HOUR = 3_600_000;

function trip() {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  createTrip(db);
  return db;
}
const w = (db, actor, mode, path, body) => {
  const [col, id] = path.split("/");
  const written = write(db, { actor, mode, col, id, body });
  assert.equal(written.ok, true, JSON.stringify(written));
  return written;
};
const place = (name) => ({ name, cat: "food" });
const names = (db) => list(db, "places").map(({ data }) => data.name);
/** Everything from now on is in the span. */
const from = (db) => rowsSince(db, 0, 0).to;
const undo = (db, after, who = null, actor = ann) => {
  const done = undoMany(db, { actor, who, after, to: rowsSince(db, 0, 0).to });
  assert.ok(!("error" in done), JSON.stringify(done));
  return done;
};
const kinds = ({ steps }) => steps.map(({ id, what }) => `${id} ${what}`).sort();

test("one person's changes go back: changed, deleted and added places, the trip info and the settings", () => {
  const db = trip();
  for (const name of ["a", "b", "c"]) w(db, ann, "create", `places/${name}`, place(name));
  w(db, ann, "patch", "trip/brief", { text: "Flight at nine" });
  const after = from(db);
  w(db, ben, "patch", "places/a", { name: "A?" });
  w(db, ben, "patch", "places/a", { name: "A??" });
  w(db, ben, "create", "places/new", place("new"));
  w(db, ben, "patch", "trip/brief", { text: "" });
  w(db, ann, "delete", "places/b");
  w(db, ann, "patch", "places/c", { name: "C" });
  const plan = planUndo(db, { who: "p2", after, to: from(db) });
  assert.deepEqual(kinds(plan), ["a changed", "brief changed", "new added"]);
  assert.deepEqual(plan.stay, []);
  const done = undo(db, after, "p2");
  assert.deepEqual(names(db), ["a", "C"], "only Ben's are undone");
  assert.equal(read(db, "trip", "brief")?.data.text, "Flight at nine");
  // and back again: what the undoing wrote is itself undone
  const again = undoMany(db, { actor: ann, who: "p1", after: done.after, to: done.to });
  assert.ok(!("error" in again));
  assert.deepEqual(names(db), ["A??", "C", "new"]);
  assert.equal(read(db, "trip", "brief")?.data.text, "");
});

test("everyone's changes: a list that was deleted comes back", () => {
  const db = trip();
  const ids = Array.from({ length: 30 }, (_, i) => `p${i}`);
  for (const id of ids) w(db, ben, "create", `places/${id}`, place(id));
  const after = from(db);
  for (const id of ids) w(db, ann, "delete", `places/${id}`);
  const done = undo(db, after);
  assert.equal(done.written.length, 30);
  assert.ok(done.written.every(({ what }) => what === "deleted"));
  assert.deepEqual(names(db).sort(), [...ids].sort());
  assert.deepEqual(
    planUndo(db, { who: null, after, to: from(db) }),
    { steps: [], stay: [] },
    "nothing is left to undo",
  );
});

test("what someone else changed later stays, and is named", () => {
  const db = trip();
  w(db, ann, "create", "places/a", place("a"));
  w(db, ann, "create", "places/b", place("b"));
  const after = from(db);
  w(db, ben, "patch", "places/a", { name: "Ben's" });
  w(db, ann, "patch", "places/a", { done: true });
  // here the last change is Ben's: it goes back to Ann's, no further
  w(db, ann, "patch", "places/b", { done: true });
  w(db, ben, "patch", "places/b", { name: "Ben's" });
  const done = undo(db, after, "p2");
  assert.deepEqual(done.stay, [{ col: "places", id: "a", name: "Ben's" }]);
  assert.equal(read(db, "places", "a")?.data.name, "Ben's");
  assert.deepEqual([read(db, "places", "b")?.data.name, read(db, "places", "b")?.data.done], ["b", true]);
  const next = planUndo(db, { who: "p2", after, to: from(db) });
  assert.deepEqual([next.steps, next.stay.length], [[], 1], "what is undone already isn't mentioned again");
});

test("a change that came after the answer was shown stays", () => {
  const db = trip();
  w(db, ann, "create", "places/a", place("a"));
  const after = from(db);
  w(db, ben, "patch", "places/a", { name: "one" });
  const to = from(db);
  w(db, ben, "patch", "places/a", { name: "two" });
  const done = undoMany(db, { actor: ann, who: "p2", after, to });
  assert.ok(!("error" in done));
  assert.deepEqual([done.written, done.stay.length, read(db, "places", "a")?.data.name], [[], 1, "two"]);
});

test("added and deleted again, marks, and versions that are gone", () => {
  const db = trip();
  w(db, ann, "create", "places/a", place("a"));
  w(db, ann, "create", "places/b", place("b"));
  const after = from(db);
  w(db, ben, "create", "places/x", place("x"));
  w(db, ben, "delete", "places/x");
  w(db, ben, "set", "marks/a.p2", { want: true });
  w(db, ben, "patch", "places/a", { name: "A" });
  w(db, ann, "delete", "places/b");
  freeSpace(db, { by: ann, now: Date.now() });
  const plan = planUndo(db, { who: null, after, to: from(db) });
  assert.deepEqual(plan.steps, []);
  assert.deepEqual(plan.stay.map(({ id }) => id).sort(), ["a", "b"]);
  assert.ok(read(db, "marks", "a.p2"));
});

test("a place that was deleted and added anew goes back to being gone, and an import's rows count for nothing", () => {
  const db = trip();
  w(db, ann, "create", "places/a", place("a"));
  w(db, ann, "delete", "places/a");
  const after = from(db);
  w(db, eva, "create", "places/a", place("again"));
  undo(db, after, "p3");
  assert.equal(read(db, "places", "a"), null);
  db.run("UPDATE activity SET version = NULL");
  assert.deepEqual(planUndo(db, { who: null, after: 0, to: from(db) }), { steps: [], stay: [] });
});

test("an archived trip, and a trip without room: nothing is undone", () => {
  const db = trip();
  w(db, ann, "create", "places/a", place("a"));
  w(db, ann, "create", "places/b", place("b"));
  const after = from(db);
  w(db, ben, "patch", "places/a", { name: "A" });
  w(db, ben, "patch", "places/b", { name: "B" });
  setMeta(db, "status", "archived");
  assert.equal(/** @type {any} */ (undoMany(db, { actor: ann, who: null, after, to: from(db) })).error, "read_only");
  setMeta(db, "status", "active");
  setMeta(db, "bytes", LIMITS.tripBytes - 200); // room for one of the two
  assert.equal(/** @type {any} */ (undoMany(db, { actor: ann, who: null, after, to: from(db) })).error, "quota");
  assert.deepEqual(names(db), ["A", "B"]);
});

/* ---------- what needs the owner ---------- */
test("attention: who can't get in, a refused phone, many deletions, the only passkey", () => {
  const db = trip();
  const now = Date.now();
  const add = (name, role) => {
    const person = addPerson(db, { by: ann, now, name, role, maxDevices: 1 });
    assert.ok(!("error" in person));
    return person.id;
  };
  const signIn = (person) =>
    db.run(
      "INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen, enroll) VALUES (?, ?, ?, 'iPhone', ?, ?, 0)",
      `s-${person}`,
      `h-${person}`,
      person,
      now,
      now,
    );
  const [dana, eli, finn, gus] = [
    add("Dana", "editor"),
    add("Eli", "member"),
    add("Finn", "viewer"),
    add("Gus", "owner"),
  ];
  add("Helper", "assistant");
  const look = (at = now) => attentionOf(db, /** @type {any} */ (ann), at);
  const ids = (people) => people.map(({ id }) => id);
  signIn(dana);
  signIn(eli);
  db.run(
    `INSERT INTO invites (id, token_hash, person_id, enroll, created_at, expires_at, max_uses, uses) VALUES ('i', 'h', ?, 0, ?, ?, 1, 0)`,
    finn,
    now,
    now + 24 * HOUR,
  );
  assert.deepEqual(ids(look().outside), [gus], "Dana and Eli are in, Finn is invited");
  // (made in the same moment, so in no order)
  assert.deepEqual(ids(look(now + 25 * HOUR).outside).sort(), [finn, gus].sort(), "the invitation has run out");
  const late = look(now + 8 * 24 * HOUR);
  assert.deepEqual([ids(late.late), ids(late.outside)], [[gus], [finn]], "said once");

  db.run(
    "INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (?, ?, 'Eli', 'blocked', 'people', ?, 'Eli', '{}')",
    now,
    eli,
    eli,
  );
  assert.deepEqual(ids(look().refused), [eli]);
  db.run("UPDATE people SET max_devices = 2 WHERE id = ?", eli);
  assert.deepEqual(look().refused, [], "there is room for the phone now");

  const danaActs = { id: dana, name: "Dana", role: "editor" };
  for (let i = 0; i < 6; i++) {
    w(db, danaActs, "create", `places/d${i}`, place(`d${i}`));
    if (i) w(db, danaActs, "delete", `places/d${i}`);
  }
  assert.deepEqual(look().deleted, [{ id: dana, name: "Dana", n: 5 }]);
  assert.deepEqual(attentionOf(db, /** @type {any} */ (danaActs), now).deleted, [], "not one's own");
  w(db, ann, "create", "places/d1", place("d1"));
  assert.deepEqual(look().deleted, [], "one is back, and four are not many");

  const key = (id, person) =>
    db.run(
      "INSERT INTO passkeys (id, person_id, handle, public_key, alg, created_at) VALUES (?, ?, 'h', 'k', -7, ?)",
      id,
      person,
      now,
    );
  assert.equal(look().onePasskey, false, "none at all is the host's to see");
  key("k1", gus);
  assert.equal(look().onePasskey, true);
  assert.deepEqual(look().outside, [], "who has a passkey can come in with it");
  key("k2", gus);
  assert.equal(look().onePasskey, false);
});
