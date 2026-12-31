// The trip store (worker/trip/{db,migrations,store}.ts) on node:sqlite. Invented places: node --test test/unit
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { LIMITS, SCHEMA_VERSION } from "../../lib/schema.ts";
import {
  addBytes,
  byteLength,
  countBytes,
  getMeta,
  inBudget,
  lockedBecause,
  newEpoch,
  setMeta,
  sqliteDb,
} from "../../worker/trip/db.ts";
import { MIGRATIONS, createTrip, hasTables, openTrip, runMigrations } from "../../worker/trip/migrations.ts";
import { eachStoredText, photosNamedIn } from "../../worker/trip/photos.ts";
import { freeSpace } from "../../worker/trip/space.ts";
import { activity, list, purgeOps, read, restore, write } from "../../worker/trip/store.ts";

const ann = { id: "p1", name: "Ann", role: "owner" };
const ben = { id: "p2", name: "Ben", role: "editor" };
const cem = { id: "p3", name: "Cem", role: "member" };
const vic = { id: "p4", name: "Vic", role: "viewer" };
const bot = { id: "a1", name: "Claude", role: "assistant" };
function trip() {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  createTrip(db);
  return db;
}
/** A shorthand for the tests: w(db, who, mode, "places/cafe", body, more). */
const w = (db, actor, mode, path, body, more) => {
  const at = path.indexOf("/");
  return write(db, { actor, mode, col: path.slice(0, at), id: path.slice(at + 1), body, ...more });
};
const ok = (r) => {
  assert.equal(r.ok, true, JSON.stringify(r));
  return r;
};
const refused = (r, error, status) => {
  assert.equal(r.error, error, JSON.stringify(r));
  assert.equal(r.status, status);
  return r;
};
const count = (db, table) => db.all(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
const plain = (d) => {
  const { updatedAt, updatedBy, ...rest } = d;
  return rest;
};
/** Nothing was written: the same documents, history, seq, bytes and ops. */
const all = (db) =>
  JSON.stringify(["docs", "activity", "meta", "ops"].map((t) => db.all(`SELECT * FROM ${t} ORDER BY 1, 2`)));
const unchanged = (db, fn) => {
  const before = all(db);
  const r = fn();
  assert.equal(all(db), before, "nothing was written");
  return r;
};

/* ---------- db and migrations ---------- */
test("why a trip takes no changes now", () => {
  const db = trip();
  const why = (status, importing) => {
    setMeta(db, "status", status);
    setMeta(db, "importing", importing);
    return lockedBecause(db);
  };
  assert.deepEqual(
    [why("active", null), why("active", "{}"), why("archived", null), why("deleted", null), why("deleted", "{}")],
    [null, "read_only", "read_only", "trip_deleted", "trip_deleted"],
  );
});

test("photos: which ones a text names, and every stored text is looked at", () => {
  const [a, b] = ["a", "b"].map((letter) => letter.repeat(32));
  const text = JSON.stringify({ img: `asset:${a}`, credits: { [b]: { author: "A. Author" } } });
  assert.deepEqual(photosNamedIn(text), [a], "surely a photo");
  assert.deepEqual(photosNamedIn(text, { perhaps: true }), [a, b], "anything that may be one");

  const db = trip();
  for (let i = 0; i < 60; i++) ok(w(db, ann, "create", `places/p${i}`, { name: `Place ${i}` }));
  ok(w(db, ann, "delete", "places/p7"));
  const seen = (options) => {
    const texts = [];
    eachStoredText(db, (one) => void texts.push(one), options);
    return texts.length;
  };
  assert.equal(seen(), 60 + 2 * 61, "documents, versions and changes, over several pages");
  assert.equal(seen({ withChanges: false }), 60 + 61);
  let n = 0;
  eachStoredText(db, () => ++n === 5);
  assert.equal(n, 5, "it stops when it has seen enough");
});

test("an unknown trip writes nothing; a new one starts empty; making it again changes nothing", () => {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  assert.equal(openTrip(db), false);
  assert.equal(count(db, "sqlite_master"), 0);
  createTrip(db);
  assert.equal(openTrip(db), true);
  assert.deepEqual(
    ["status", "seq", "bytes", "schema_version"].map((k) => getMeta(db, k)),
    ["active", "0", "0", String(SCHEMA_VERSION)],
  );
  assert.equal(MIGRATIONS.length, SCHEMA_VERSION);
  const epoch = getMeta(db, "epoch");
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  unchanged(db, () => createTrip(db));
  assert.equal(getMeta(db, "epoch"), epoch);
  assert.notEqual(newEpoch(db), epoch);
});

test("migrations: only the missing ones run, all or none, and newer data is refused", () => {
  const db = trip();
  assert.throws(() => runMigrations(db, [...MIGRATIONS, ["CREATE TABLE extra1 (x)", "NOT SQL"]]));
  assert.equal(getMeta(db, "schema_version"), String(SCHEMA_VERSION));
  assert.equal(db.all("SELECT 1 FROM sqlite_master WHERE name = 'extra1'").length, 0);
  runMigrations(db, [...MIGRATIONS, ["CREATE TABLE extra1 (x)"]]);
  assert.equal(getMeta(db, "schema_version"), String(SCHEMA_VERSION + 1));
  assert.throws(() => openTrip(db), /newer version/);
  assert.equal(hasTables(db), true);
});

test("migrations: older code goes on with newer data only when every newer migration says that it can", () => {
  const adds = (n, worksFrom) => ({ sql: [`CREATE TABLE extra${n} (x)`], worksFrom });
  const v = SCHEMA_VERSION;
  const db = trip();
  runMigrations(db, [...MIGRATIONS, adds(1, v)]);
  const rows = () => db.all("SELECT * FROM meta ORDER BY k").map((row) => ({ ...row }));
  const was = rows();
  assert.equal(openTrip(db), true);
  assert.deepEqual(rows(), was, "the older code changes nothing, so the newer code doesn't run a migration twice");
  runMigrations(db, [...MIGRATIONS, adds(1, v)]);
  // a second one that is safe too, then one that says nothing: only the code that knows it
  runMigrations(db, [...MIGRATIONS, adds(1, v), adds(2, v + 1)]);
  assert.throws(() => openTrip(db), /newer version/, "the strictest counts");
  runMigrations(db, [...MIGRATIONS, adds(1, v)]);
  runMigrations(db, [...MIGRATIONS, adds(1, v), adds(2, v + 1), ["CREATE TABLE extra3 (x)"]]);
  assert.throws(() => runMigrations(db, [...MIGRATIONS, adds(1, v), adds(2, v + 1)]), /newer version/);

  const strict = trip();
  runMigrations(strict, [...MIGRATIONS, ["CREATE TABLE extra1 (x)"]]);
  runMigrations(strict, [...MIGRATIONS, ["CREATE TABLE extra1 (x)"], adds(2, v)]);
  assert.throws(() => openTrip(strict), /newer version/, "a later one can't make an earlier one safe");
});

test("db: 100 parameters at most, no booleans or undefined, no async transactions, nested ones undo only themselves", () => {
  const db = trip();
  assert.throws(() => db.all(`SELECT ${Array(101).fill("?").join()}`, ...Array(101).fill(1)), /at most 100/);
  for (const v of [undefined, true, NaN, {}]) assert.throws(() => db.all("SELECT ? AS x", v), TypeError);
  assert.throws(() => db.tx(async () => setMeta(db, "x", 1)), /async/);
  assert.equal(getMeta(db, "x"), null);
  db.tx(() => {
    setMeta(db, "outer", 1);
    assert.throws(
      () =>
        db.tx(() => {
          setMeta(db, "inner", 1);
          throw new Error("no");
        }),
      /no/,
    );
  });
  assert.deepEqual([getMeta(db, "outer"), getMeta(db, "inner")], ["1", null]);
  assert.ok(db.all("SELECT ? AS b", new Uint8Array([1, 2]))[0].b instanceof ArrayBuffer);
  assert.deepEqual(db.all("SELECT ?2 AS b, ?1 AS a", 1, 2)[0], { b: 2, a: 1 });
});

/* ---------- writing ---------- */
test("create, patch, set, delete: versions, seq, stamps and history", () => {
  const db = trip();
  const a = ok(w(db, ann, "create", "places/cafe", { name: "Cafe", notes: "x", updatedBy: "Someone" }));
  assert.deepEqual(
    [a.action, a.version, a.seq, a.data.updatedBy, typeof a.data.updatedAt],
    ["create", 1, 1, "Ann", "number"],
  );
  const b = ok(w(db, ben, "patch", "places/cafe", { notes: null, tags: ["pastry"] }));
  assert.deepEqual(
    [b.action, b.version, b.seq, b.changes],
    ["update", 2, 2, { notes: ["x", null], tags: [null, ["pastry"]] }],
  );
  const c = ok(w(db, ben, "set", "places/cafe", { name: "Cafe 2" }));
  assert.deepEqual(plain(c.data), { name: "Cafe 2" });
  assert.deepEqual(read(db, "places", "cafe"), { data: c.data, version: 3, seq: 3 });
  const d = ok(w(db, ann, "delete", "places/cafe"));
  assert.deepEqual([d.action, d.version, d.seq, d.data], ["delete", 4, 4, null]);
  assert.equal(read(db, "places", "cafe"), null);
  assert.deepEqual(list(db, "places"), []);
  assert.match(db.all("SELECT data FROM docs")[0].data, /Cafe 2/, "a deleted document keeps its data");
  assert.deepEqual(
    activity(db).map((r) => [r.action, r.who_id, r.who, r.name, r.version, r.restorable]),
    [
      ["delete", "p1", "Ann", "Cafe 2", 4, true],
      ["update", "p2", "Ben", "Cafe 2", 3, true],
      ["update", "p2", "Ben", "Cafe", 2, true],
      ["create", "p1", "Ann", "Cafe", 1, true],
    ],
  );
  assert.equal(getMeta(db, "seq"), "4");
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db));
});

test("the trip info goes by its name on the screen", () => {
  const db = trip();
  ok(w(db, ann, "patch", "trip/brief", { text: "Bring a hat" }));
  assert.equal(activity(db)[0].name, "Trip info");
});

test("create is create-only", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  const r = unchanged(db, () => refused(w(db, ben, "create", "places/cafe", { name: "Other" }), "exists", 409));
  assert.equal(r.current.data.name, "Cafe");
  refused(w(db, ben, "create", "places/bar", {}), "invalid_field", 400);
});

test("a repeated op id writes nothing and answers with the document as it is now", () => {
  const db = trip();
  const opId = "op-00000001";
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  const first = ok(w(db, ben, "patch", "places/cafe", { $add: { tags: ["a"] } }, { opId }));
  assert.equal(first.replayed, undefined);
  assert.deepEqual(JSON.parse(db.all("SELECT result FROM ops")[0].result), {
    action: "update",
    col: "places",
    id: "cafe",
  });
  ok(w(db, ann, "patch", "places/cafe", { $remove: { tags: ["a"] }, short: "new" }));
  const again = unchanged(db, () => ok(w(db, ben, "patch", "places/cafe", { $add: { tags: ["a"] } }, { opId })));
  assert.deepEqual(
    [again.replayed, again.action, again.version, again.data.tags, again.data.short],
    [true, "update", 3, undefined, "new"],
  );

  // a delete, sent again after the owner brought the place back, must not delete it again
  ok(w(db, ann, "delete", "places/cafe", null, { opId: "op-00000002" }));
  ok(restore(db, { actor: ann, entry: activity(db)[0].id }));
  assert.equal(ok(w(db, ann, "delete", "places/cafe", null, { opId: "op-00000002" })).data.name, "Cafe");

  // so must an edit that changed nothing the first time
  assert.equal(ok(w(db, ben, "patch", "places/cafe", { short: "new" }, { opId: "op-00000003" })).action, "none");
  ok(w(db, ann, "patch", "places/cafe", { short: "newer" }));
  assert.equal(ok(w(db, ben, "patch", "places/cafe", { short: "new" }, { opId: "op-00000003" })).data.short, "newer");

  // a refused write is not remembered; a bad id is refused
  refused(w(db, ben, "create", "places/bar", { name: 1 }, { opId: "op-00000004" }), "invalid_field", 400);
  ok(w(db, ben, "create", "places/bar", { name: "Bar" }, { opId: "op-00000004" }));
  refused(w(db, ben, "patch", "places/bar", { short: "x" }, { opId: "short" }), "invalid_argument", 400);

  purgeOps(db, Date.now() + (LIMITS.opDays - 1) * 86_400_000);
  assert.equal(count(db, "ops"), 4);
  purgeOps(db, Date.now() + (LIMITS.opDays + 1) * 86_400_000);
  assert.equal(count(db, "ops"), 0);
});

test("an op id already used for another document is refused, never answered as done", () => {
  const db = trip();
  const opId = "op-00000001";
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }, { opId }));
  ok(w(db, ann, "create", "places/bar", { name: "Bar" }));
  ok(w(db, cem, "set", "marks/cafe.p3", { want: true }));
  const entry = activity(db, { doc: "bar" })[0].id;
  unchanged(db, () => {
    refused(w(db, ann, "patch", "places/bar", { short: "x" }, { opId }), "invalid_argument", 400);
    refused(w(db, ann, "delete", "places/bar", null, { opId }), "invalid_argument", 400);
    refused(w(db, ann, "set", "trip/brief", { text: "x" }, { opId }), "invalid_argument", 400);
    refused(w(db, ann, "set", "i18n/cafe", { name: "x", strings: {} }, { opId }), "invalid_argument", 400); // the same id elsewhere
    refused(restore(db, { actor: ann, entry, opId }), "invalid_argument", 400);
    assert.equal(ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }, { opId })).replayed, true);
  });
  ok(w(db, ann, "patch", "places/bar", { short: "x" }, { opId: "op-00000002" }));
  // also when the first one changed nothing
  assert.equal(ok(w(db, ann, "delete", "places/none", null, { opId: "op-00000003" })).action, "none");
  refused(w(db, ann, "delete", "places/bar", null, { opId: "op-00000003" }), "invalid_argument", 400);
  assert.equal(read(db, "places", "bar").data.short, "x");
});

test("base version: refused only when someone changed the same guarded text", () => {
  const db = trip();
  const v1 = ok(w(db, ann, "create", "places/cafe", { name: "Cafe", notes: "one" })).version;
  ok(w(db, cem, "patch", "places/cafe", { done: true }));
  const v3 = ok(w(db, ben, "patch", "places/cafe", { notes: "two" }, { baseVersion: v1 })).version; // done doesn't count
  const r = unchanged(db, () =>
    refused(w(db, ann, "patch", "places/cafe", { notes: "three" }, { baseVersion: v1 }), "conflict", 409),
  );
  assert.deepEqual([r.current.data.notes, r.current.version, r.current.seq], ["two", v3, v3]);
  ok(w(db, ann, "patch", "places/cafe", { short: "s" }, { baseVersion: v1 })); // not a guarded field
  refused(w(db, ann, "patch", "places/cafe", { notes: "x" }, { baseVersion: 99 }), "conflict", 409); // a version nobody knows
  refused(w(db, ann, "patch", "places/cafe", { notes: "x" }, { baseVersion: NaN }), "invalid_argument", 400);
  ok(w(db, ann, "patch", "places/cafe", { notes: "three" }, { baseVersion: read(db, "places", "cafe").version }));

  // the settings: per setting; the brief: its text
  ok(w(db, ann, "set", "trip/config", { city: "Exampleton", tz: "Europe/Paris" }));
  ok(w(db, ann, "patch", "trip/config", { city: "Sampleville" }));
  refused(w(db, ann, "patch", "trip/config", { city: "Other" }, { baseVersion: 1 }), "conflict", 409);
  ok(w(db, ann, "patch", "trip/config", { tz: "Europe/Lisbon" }, { baseVersion: 1 }));
  ok(w(db, ann, "set", "trip/brief", { text: "a" }));
  ok(w(db, ben, "patch", "trip/brief", { text: "b" }));
  refused(w(db, ann, "set", "trip/brief", { text: "c" }, { baseVersion: 1 }), "conflict", 409);

  ok(w(db, ann, "delete", "places/cafe"));
  refused(w(db, ann, "set", "places/cafe", { name: "Cafe", notes: "mine" }, { baseVersion: v3 }), "conflict", 409); // it is gone since
});

test("base version: a delete's version is not a base, though its history row holds the same notes", () => {
  const db = trip();
  const made = ok(w(db, ann, "create", "places/cafe", { name: "Cafe", notes: "one" })).version;
  const gone = ok(w(db, ann, "delete", "places/cafe")).version;
  ok(restore(db, { actor: ann, entry: activity(db)[0].id }));
  assert.equal(read(db, "places", "cafe").data.notes, "one");
  unchanged(db, () =>
    refused(w(db, ben, "patch", "places/cafe", { notes: "two" }, { baseVersion: gone }), "conflict", 409),
  );
  ok(w(db, ben, "patch", "places/cafe", { notes: "two" }, { baseVersion: made })); // the version before it is one: same notes
});

test("lists, translations and own fields of two people merge", () => {
  const db = trip();
  ok(
    w(db, ann, "set", "trip/config", {
      fields: [
        { key: "km", label: "Km", type: "number" },
        { key: "level", label: "Level", type: "text" },
      ],
    }),
  );
  ok(
    w(db, ann, "create", "places/walk", {
      name: "Walk",
      about: "old",
      tags: ["a"],
      extra: { km: 3 },
      tr: { ru: { about: "ru" } },
    }),
  );
  ok(
    w(db, ann, "patch", "places/walk", {
      $add: { tags: ["b"], links: [{ url: "https://example.com/1" }] },
      extra: { level: "easy" },
      tr: { uk: { about: "uk" } },
    }),
  );
  ok(
    w(db, ben, "patch", "places/walk", {
      $add: { tags: ["c"], links: [{ url: "https://example.com/2" }] },
      $remove: { tags: ["a"] },
      extra: { km: 4 },
      tr: { ru: { tips: "t" } },
    }),
  );
  const d = read(db, "places", "walk").data;
  assert.deepEqual(d.tags, ["b", "c"]);
  assert.equal(d.links.length, 2);
  assert.deepEqual(d.extra, { km: 4, level: "easy" });
  assert.deepEqual(d.tr, { ru: { about: "ru", tips: "t" }, uk: { about: "uk" } });
  assert.deepEqual(ok(w(db, ben, "patch", "places/walk", { about: "new", extra: { km: null } })).data.tr, {
    ru: { tips: "t" },
  });
  assert.deepEqual(read(db, "places", "walk").data.extra, { level: "easy" });
  refused(w(db, ben, "patch", "places/walk", { extra: { nope: 1 } }), "invalid_field", 400);
  // two lists together over the limit
  const tags = (n, at) => Array.from({ length: n }, (_, i) => `t${at + i}`);
  ok(w(db, ben, "patch", "places/walk", { $add: { tags: tags(38, 0) } }));
  unchanged(db, () => refused(w(db, ben, "patch", "places/walk", { $add: { tags: ["last"] } }), "invalid_field", 400));
});

test("nothing changed: no history, no new version", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  for (const [mode, body] of [
    ["patch", { name: "Cafe" }],
    ["patch", {}],
    ["set", { name: "Cafe" }],
  ]) {
    const r = unchanged(db, () => ok(w(db, ben, mode, "places/cafe", body)));
    assert.deepEqual([r.action, r.version, r.seq, r.data.name], ["none", 1, 1, "Cafe"]);
  }
  assert.equal(unchanged(db, () => ok(w(db, ann, "delete", "places/none"))).action, "none");
});

test("a patch of a deleted or unknown place is a 404, for everyone", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  ok(w(db, ann, "delete", "places/cafe"));
  for (const who of [ann, ben, cem, bot])
    unchanged(db, () => refused(w(db, who, "patch", "places/cafe", { done: true }), "not_found", 404));
  refused(w(db, ann, "patch", "places/none", { name: "x" }), "not_found", 404);
});

test("a document that is too large, a bad address or mode", () => {
  const db = trip();
  refused(
    w(db, ann, "set", "trip/brief", { text: "\n".repeat(100_000), tr: { ru: { text: "x".repeat(1000) } } }),
    "too_large",
    413,
  );
  for (const path of ["people/p1", "trip/other", "places/", "marks/cafe", "i18n/en"])
    refused(w(db, ann, "set", path, {}), "bad_path", 400);
  refused(w(db, ann, "upsert", "places/x", { name: "x" }), "invalid_argument", 400);
  refused(w(db, ann, "delete", "trip/config"), "invalid_argument", 400);
});

test("archived, importing and deleted trips take no writes", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  const entry = activity(db)[0].id;
  for (const [k, v, error, status] of [
    ["status", "archived", "read_only", 403],
    ["status", "deleted", "trip_deleted", 410],
    ["importing", 1, "read_only", 403],
  ]) {
    setMeta(db, k, v);
    unchanged(db, () => {
      refused(w(db, ann, "patch", "places/cafe", { done: true }), error, status);
      refused(restore(db, { actor: ann, entry }), error, status);
    });
    if (k === "status") setMeta(db, k, "active");
    else setMeta(db, k, null);
  }
  ok(w(db, ann, "patch", "places/cafe", { done: true }));
});

/* ---------- who may ---------- */
test("only the owner undoes another's delete, in every mode; an assistant when the owner allows deleting", () => {
  const db = trip();
  ok(w(db, ben, "create", "places/cafe", { name: "Cafe" }));
  const made = activity(db)[0].id;
  ok(w(db, ann, "delete", "places/cafe"));
  const gone = activity(db)[0].id;
  for (const who of [ben, bot])
    unchanged(db, () => {
      for (const mode of ["create", "set", "restore"])
        refused(w(db, who, mode, "places/cafe", { name: "Cafe" }), "owner_only", 403);
      for (const entry of [made, gone]) refused(restore(db, { actor: who, entry }), "owner_only", 403);
    });
  for (const who of [cem, vic]) refused(restore(db, { actor: who, entry: made }), "read_only", 403);
  ok(w(db, ann, "set", "trip/config", { assistant: { delete: true } }));
  const back = ok(restore(db, { actor: bot, entry: gone }));
  assert.deepEqual(
    [back.action, back.col, back.id, back.version, plain(back.data)],
    ["restore", "places", "cafe", 3, { name: "Cafe" }],
  );
  ok(restore(db, { actor: ben, entry: made })); // not deleted now: an editor may
});

test("an editor deletes only what they added, whatever the place says, and undoes only their own delete", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/bar", { name: "Bar" }));
  ok(w(db, ben, "patch", "places/bar", { by: ben.id }));
  refused(w(db, ben, "delete", "places/bar"), "owner_only", 403);
  refused(w(db, ben, "delete", "places/none"), "owner_only", 403);

  ok(w(db, ben, "create", "places/cafe", { name: "Cafe" }));
  ok(w(db, ann, "patch", "places/cafe", { rating: 4 }));
  ok(w(db, ben, "delete", "places/cafe"));
  for (const mode of ["create", "set"]) refused(w(db, ben, mode, "places/cafe", { name: "Cafe" }), "owner_only", 403);
  assert.equal(ok(restore(db, { actor: ben, entry: activity(db)[0].id })).data.rating, 4);
  ok(w(db, ann, "delete", "places/cafe"));
  refused(restore(db, { actor: ben, entry: activity(db)[0].id }), "owner_only", 403);
});

test("settings are the owner's; an assistant with settings never touches its own permissions", () => {
  const db = trip();
  ok(w(db, ann, "set", "trip/config", { city: "Exampleton", assistant: { delete: false, settings: true } }));
  refused(w(db, ben, "patch", "trip/config", { city: "x" }), "owner_only", 403);
  refused(w(db, bot, "patch", "trip/config", { assistant: { delete: true } }), "owner_only", 403);
  assert.deepEqual(ok(w(db, bot, "set", "trip/config", { city: "Sampleville" })).data.assistant, {
    delete: false,
    settings: true,
  });
  // every version since the owner allowed it says what they allow: it can be put back, and that stays as it is now
  const [now, before] = activity(db);
  ok(w(db, ann, "patch", "trip/config", { assistant: { delete: true } }));
  const back = ok(restore(db, { actor: bot, entry: before.id })).data;
  assert.deepEqual([back.city, back.assistant], ["Exampleton", { delete: true, settings: true }]);
  ok(w(db, ann, "patch", "trip/config", { assistant: null }));
  refused(w(db, bot, "patch", "trip/config", { city: "y" }), "owner_only", 403);
  refused(restore(db, { actor: bot, entry: now.id }), "owner_only", 403);
  refused(w(db, vic, "patch", "places/cafe", { done: true }), "read_only", 403);
});

test("marks and pins: one's own; where someone was is kept nowhere", () => {
  const db = trip();
  const pin = { name: "Cem", by: "Cem", lat: 12.345678, lng: 23.456789, at: 1, until: 2, note: "by the door" };
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  assert.deepEqual(ok(w(db, cem, "set", "marks/cafe.p3", { want: true })).data, { want: true });
  assert.equal(activity(db)[0].name, "Cafe");
  refused(w(db, cem, "set", "marks/cafe.p1", { want: true }), "read_only", 403);
  ok(w(db, ann, "delete", "marks/cafe.p3"));
  assert.deepEqual(ok(w(db, cem, "patch", "marks/cafe.p3", { want: true })).data, { want: true });

  assert.deepEqual(ok(w(db, cem, "set", "meet/p3", pin)).data, pin);
  ok(w(db, cem, "patch", "meet/p3", { lat: 12.3456 }));
  ok(w(db, cem, "delete", "meet/p3"));
  assert.doesNotMatch(all(db), /12\.345|23\.456|by the door/);
  assert.deepEqual(
    activity(db, { doc: "p3" }).map((r) => [r.action, r.changes, r.restorable]),
    [
      ["delete", {}, false],
      ["update", {}, false],
      ["create", {}, false],
    ],
  );
  refused(restore(db, { actor: ann, entry: activity(db)[0].id }), "not_found", 404);
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db));
  ok(w(db, cem, "set", "meet/p3", pin));
});

/* ---------- restore ---------- */
test("every kind of history row can be put back", () => {
  const db = trip();
  const steps = [];
  const step = (r) => steps.push({ entry: activity(db)[0].id, data: plain(ok(r).data || steps.at(-1).data) });
  step(w(db, ann, "create", "places/cafe", { name: "Cafe", tags: ["a"], tr: { ru: { about: "x" } } }));
  step(w(db, ann, "patch", "places/cafe", { $add: { tags: ["b"] }, notes: "n" }));
  step(w(db, ann, "set", "places/cafe", { name: "Cafe 2" }));
  step(w(db, ann, "delete", "places/cafe")); // its row holds the place as it was
  step(restore(db, { actor: ann, entry: steps[0].entry }));
  for (const [i, { entry, data }] of steps.entries()) {
    ok(w(db, ann, "set", "places/cafe", { name: `Before ${i}` }));
    assert.deepEqual(plain(ok(restore(db, { actor: ben, entry })).data), data, `step ${i}`);
    ok(w(db, ann, "delete", "places/cafe"));
    assert.deepEqual(plain(ok(restore(db, { actor: ann, entry })).data), data, `step ${i}, deleted`);
  }
  const [last] = activity(db);
  const at = db.all("SELECT at FROM activity WHERE id = ?", steps.at(-1).entry)[0].at;
  assert.deepEqual(
    [last.action, last.changes.restoredFrom, last.changes.undeleted],
    ["restore", [null, at], [null, true]],
  );
  assert.equal(unchanged(db, () => ok(restore(db, { actor: ann, entry: last.id }))).action, "none");

  // the settings, the brief, a language and a mark
  for (const [path, a, b] of [
    ["trip/config", { city: "A" }, { city: "B" }],
    ["trip/brief", { text: "a" }, { text: "b" }],
    ["i18n/ru", { name: "Russian", strings: { Save: "x" } }, { name: "Russian", strings: {} }],
  ]) {
    ok(w(db, ann, "set", path, a));
    const { id } = activity(db)[0];
    ok(w(db, ann, "set", path, b));
    assert.deepEqual(plain(ok(restore(db, { actor: ann, entry: id })).data), a);
    if (path !== "trip/brief") refused(restore(db, { actor: ben, entry: id }), "owner_only", 403);
  }
  ok(w(db, ann, "set", "marks/cafe.p1", { want: true }));
  const { id } = activity(db)[0];
  ok(w(db, ann, "delete", "marks/cafe.p1"));
  assert.deepEqual(ok(restore(db, { actor: ann, entry: id })).data, { want: true });
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db));
});

test("restoring an old-shaped place drops what no longer exists; unknown rows are a 404; a repeat restores once", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  db.run(
    "INSERT INTO activity (at, who, action, col, doc_id, version, data) VALUES (1, 'Ann', 'update', 'places', 'cafe', 1, ?)",
    JSON.stringify({
      id: "cafe",
      name: "Old",
      fav: true,
      by: "claude",
      lat: "12",
      tags: ["a", 3],
      updatedBy: "u_1",
      reels: ["abc"],
    }),
  );
  const { id: entry } = activity(db)[0];
  const opId = "restore-1";
  assert.deepEqual(plain(ok(restore(db, { actor: ann, entry, opId })).data), {
    name: "Old",
    by: "assistant",
    tags: ["a"],
    reels: ["abc"],
  });
  ok(w(db, ben, "patch", "places/cafe", { name: "Newer" }));
  assert.equal(unchanged(db, () => ok(restore(db, { actor: ann, entry, opId }))).data.name, "Newer");
  db.run("INSERT INTO activity (at, who, action, col, doc_id) VALUES (1, 'Ann', 'signin', 'people', 'p1')");
  for (const e of [0, -1, 1.5, 999, NaN, "1", undefined, db.all("SELECT MAX(id) AS id FROM activity")[0].id])
    refused(restore(db, { actor: ann, entry: e }), "not_found", 404);
});

/* ---------- budget ---------- */
test("over the budget: 507 and nothing left behind; deletes always pass", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  const entry = activity(db)[0].id;
  ok(w(db, ann, "patch", "places/cafe", { short: "s" }));
  setMeta(db, "bytes", LIMITS.tripBytes - 100);
  unchanged(db, () => {
    refused(w(db, ann, "create", "places/bar", { name: "Bar" }, { opId: "op-00000001" }), "quota", 507);
    refused(w(db, ann, "patch", "places/cafe", { name: "Cafe 2" }), "quota", 507);
    refused(restore(db, { actor: ann, entry }), "quota", 507);
    refused(
      inBudget(db, () => {
        setMeta(db, "x", 1);
        addBytes(db, 101);
      }),
      "quota",
      507,
    );
  });
  inBudget(db, () => addBytes(db, 100));
  const r = ok(w(db, ann, "delete", "places/cafe"));
  assert.equal(r.action, "delete");
  assert.ok(Number(getMeta(db, "bytes")) > LIMITS.tripBytes);
  addBytes(db, -1000);
  assert.ok(Number(getMeta(db, "bytes")) < LIMITS.tripBytes, "freeing is never refused");
  assert.throws(
    () =>
      inBudget(db, () => {
        throw new Error("a bug");
      }),
    /a bug/,
  );
});

test("bytes are counted as stored, not as characters", () => {
  const db = trip();
  assert.equal(byteLength("שלום €"), 12);
  ok(w(db, ann, "create", "places/cafe", { name: "קפה לדוגמה", notes: "Кафе €" }));
  ok(w(db, ben, "patch", "places/cafe", { notes: "ещё" }));
  db.run("INSERT INTO blobs (id, type, size, created_at, data) VALUES ('b', 'image/webp', 3, 1, ?)", new Uint8Array(3));
  inBudget(db, () => addBytes(db, 3));
  ok(w(db, ann, "delete", "places/cafe"));
  ok(w(db, ann, "create", "places/cafe", { name: "x" }));
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db));
});

/* ---------- history ---------- */
test("history: lists of people are whole, however long; other long values are cut", () => {
  const db = trip();
  const ids = Array.from({ length: 200 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  ok(
    w(db, ann, "create", "places/hostel", {
      name: "Hostel",
      guests: ids.slice(0, 199),
      for: ids,
      notes: "n".repeat(400),
    }),
  );
  const swap = ok(
    w(db, ben, "patch", "places/hostel", {
      $remove: { guests: [ids[198]] },
      $add: { guests: [ids[199]] },
      for: null,
      notes: null,
    }),
  );
  const [last, first] = activity(db);
  assert.deepEqual(last.changes, swap.changes);
  assert.deepEqual(last.changes.guests, [ids.slice(0, 199), [...ids.slice(0, 198), ids[199]]]);
  assert.deepEqual(last.changes.for, [ids, null]);
  assert.deepEqual(first.changes.for, [null, ids]);
  assert.equal(last.changes.notes[0], "n".repeat(300) + "…");
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db));
});

test("history: filters, pages, search, and sign-in rows only when asked for", () => {
  const db = trip();
  const long = "מסעדה לדוגמה עם שם ארוך מאוד מאוד מאוד בעיר 100%_x"; // over the 50 bytes a LIKE pattern may have
  assert.ok(byteLength(long) > 50);
  ok(w(db, ann, "create", "places/cafe", { name: long }));
  ok(w(db, ben, "create", "places/bar", { name: "Bar" }));
  ok(w(db, ann, "set", "trip/config", { city: "Exampleton" }));
  ok(w(db, ann, "delete", "places/bar"));
  db.run(
    "INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (1, 'p2', 'Ben', 'signin', 'people', 'p2', 'Ben', ?)",
    JSON.stringify({ device: ["Phone", null] }),
  );
  db.run(
    "INSERT INTO activity (at, who, action, col, doc_id, name) VALUES (1, 'Import', 'import', 'places', 'cafe', 'Cafe')",
  );
  const acts = (q) => activity(db, q).map((r) => `${r.action} ${r.doc_id}`);
  assert.deepEqual(acts(), ["delete bar", "create config", "create bar", "create cafe"]);
  assert.deepEqual(acts({ kind: "access" }), []);
  assert.deepEqual(acts({ kind: "access", withAccess: true }), ["signin p2"]);
  assert.equal(acts({ withAccess: true, withImports: true }).length, 6);
  assert.deepEqual(acts({ kind: "deleted" }), ["delete bar"]);
  assert.deepEqual(acts({ kind: "places" }), ["delete bar", "create bar", "create cafe"]);
  assert.deepEqual(acts({ kind: "settings" }), ["create config"]);
  assert.deepEqual(acts({ who: "p2" }), ["create bar"]);
  assert.deepEqual(acts({ who: "Ben" }), ["create bar"]);
  assert.deepEqual(acts({ doc: "cafe" }), ["create cafe"]);
  assert.deepEqual(acts({ q: long }), ["create cafe"]);
  assert.deepEqual(acts({ q: " BAR " }), ["delete bar", "create bar"]);
  assert.deepEqual(acts({ q: "%" }), ["create cafe"], "% is only a character");
  // SQLite's lower() knows only a to z
  const other = trip();
  ok(w(other, ann, "create", "places/kafe", { name: "Кафе Élan" }));
  for (const q of ["кафе", "Кафе", "КАФЕ", "élan", "Élan", "кафе élan", "ÉLAN"])
    assert.equal(activity(other, { q }).length, 1, q);
  assert.equal(activity(other, { q: "чай" }).length, 0);
  assert.deepEqual(
    activity(db, { after: 2 }).map((r) => r.id),
    [4, 3],
    "only what is newer",
  );
  const first = activity(db, { limit: 2 });
  assert.deepEqual(
    first.map((r) => r.id),
    [4, 3],
  );
  assert.deepEqual(
    activity(db, { limit: 2, before: first.at(-1).id }).map((r) => r.id),
    [2, 1],
  );
  assert.equal(
    activity(db, { limit: null, before: null, who: null, doc: null, kind: null, q: null }).length,
    4,
    "missing query parameters",
  );
});

/* ---------- space ---------- */
const long = (i) => ({ text: `${i} ${"x".repeat(90_000)}` });
const snapshots = (db, id) =>
  db.all("SELECT version FROM activity WHERE doc_id = ? AND data IS NOT NULL ORDER BY id", id).map((r) => r.version);

test("a full trip drops the oldest versions instead of refusing every edit, and keeps the newest of each document", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  for (let i = 1; i <= 40; i++) ok(w(db, ann, "set", "trip/brief", long(i)));
  const rows = count(db, "activity");
  const real = countBytes(db);
  setMeta(db, "bytes", LIMITS.tripBytes - 10);
  ok(w(db, cem, "patch", "places/cafe", { done: true }));
  assert.deepEqual(snapshots(db, "brief"), [31, 32, 33, 34, 35, 36, 37, 38, 39, 40]);
  assert.deepEqual(snapshots(db, "cafe"), [1, 2], "a place with few versions keeps them");
  assert.equal(count(db, "activity"), rows + 1, "who changed what stays");
  assert.equal(LIMITS.tripBytes - 10 - Number(getMeta(db, "bytes")), real - countBytes(db), "the count follows");
  assert.equal(activity(db, { doc: "brief", limit: 500 }).filter((r) => r.restorable).length, 10);
  refused(restore(db, { actor: ann, entry: activity(db, { doc: "brief", limit: 500 }).at(-1).id }), "not_found", 404);
  // an edit that started from a version that is gone is not taken for one without a conflict
  refused(w(db, ben, "patch", "trip/brief", { text: "mine" }, { baseVersion: 5 }), "conflict", 409);
});

test("a full trip whose history is small, or already cut, refuses; and doesn't cut in vain", () => {
  const db = trip();
  for (let i = 1; i <= 13; i++) ok(w(db, ann, "set", "trip/brief", long(i)));
  setMeta(db, "bytes", LIMITS.tripBytes - 10);
  unchanged(db, () => refused(w(db, ann, "create", "places/bar", { name: "Bar" }), "quota", 507));
  const other = trip();
  for (let i = 1; i <= 16; i++) ok(w(other, ann, "set", "trip/brief", long(i)));
  setMeta(other, "bytes", LIMITS.tripBytes - 10);
  unchanged(other, () =>
    refused(
      inBudget(other, () => addBytes(other, 5_000_000)),
      "quota",
      507,
    ),
  );
});

test("the owner makes room: old versions, deleted places and their photos go; the map and the list of changes stay", () => {
  const db = trip();
  const photo = (c) => {
    for (const id of [c.repeat(32), `${c.repeat(32)}-s`]) {
      db.run(
        "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, 'image/jpeg', 1000, 1, ?)",
        id,
        new Uint8Array(1000),
      );
      addBytes(db, 1000);
    }
    return `asset:${c.repeat(32)}`;
  };
  const [now, before, gone, waiting] = ["a", "b", "c", "d"].map(photo);
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe", img: before }));
  ok(w(db, ann, "patch", "places/cafe", { img: now }));
  ok(w(db, ann, "create", "places/bar", { name: "Bar", imgs: [gone] }));
  ok(w(db, ann, "delete", "places/bar"));
  const list0 = activity(db).map((r) => [r.id, r.action, r.changes]);
  const had = countBytes(db);
  const r = freeSpace(db, { by: ann, now: 5 });
  assert.equal(Number(getMeta(db, "bytes")), countBytes(db));
  assert.equal(r.bytes, countBytes(db));
  assert.ok(r.freed >= 4000 && had - r.freed + 30 >= r.bytes);
  assert.deepEqual(
    db.all("SELECT DISTINCT substr(id, 1, 1) AS c FROM blobs ORDER BY 1").map((x) => x.c),
    ["a", "d"],
    `${waiting}: a waiting edit may still name it`,
  );
  assert.equal(read(db, "places", "cafe").data.img, now);
  assert.deepEqual(
    { ...db.all("SELECT data, deleted FROM docs WHERE id = 'bar'")[0] },
    { data: null, deleted: 1 },
    "phones still hear that it is deleted",
  );
  const [log, ...rest] = activity(db);
  assert.deepEqual([log.action, log.changes.freed[1], log.restorable], ["cleanup", r.freed, false]);
  assert.deepEqual(
    rest.map((x) => [x.id, x.action, x.changes]),
    list0,
  );
  assert.deepEqual(
    rest.filter((x) => x.restorable).map((x) => x.doc_id),
    ["cafe"],
  );
  ok(w(db, ann, "patch", "places/cafe", { short: "x" }));
  ok(restore(db, { actor: ann, entry: rest.find((x) => x.restorable).id }));
  assert.equal(read(db, "places", "cafe").data.short, undefined, "the next edit can be undone");
  ok(w(db, ann, "create", "places/bar", { name: "Bar again" }));
});

test("a member writes notes only in the trip's languages", () => {
  const db = trip();
  ok(w(db, ann, "create", "places/cafe", { name: "Cafe" }));
  ok(w(db, ann, "set", "i18n/ru", { name: "Русский" }));
  ok(w(db, cem, "patch", "places/cafe", { tr: { ru: { notes: "п" } } }));
  refused(w(db, cem, "patch", "places/cafe", { tr: { zz: { notes: "x" } } }), "read_only", 403);
  ok(w(db, ben, "patch", "places/cafe", { tr: { de: { notes: "x" } } }));
});

test("half an emoji is never stored", () => {
  const db = trip();
  const { data } = ok(
    w(db, ann, "create", "places/cafe", {
      name: "Cafe \ud83d",
      tags: ["\udd25 a", "ok 🔥"],
      tr: { de: { name: "\ud83d!" } },
    }),
  );
  assert.deepEqual([data.name, data.tags, data.tr.de.name], ["Cafe \ufffd", ["\ufffd a", "ok 🔥"], "\ufffd!"]);
  assert.doesNotThrow(() => encodeURIComponent(data.name));
});
