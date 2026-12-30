// The offline outbox (web/src/data/outbox.ts), with IndexedDB replaced by a Map: when the phone's storage fails, which
// edits may become one, which version an edit starts from, and what happens to a new place that is refused.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stub = `export const disk = new Map(); export const ctl = { set: 0, del: 0, read: 0, whole: 0 };
const fail = (k) => { if (ctl[k] > 0) { ctl[k]--; throw new Error("test"); } };
export const opened = []; export const storeOf = (db) => { opened.push(db); return async (mode, ask) => ask({
  getAll: (range, n) => { fail("read"); return [...disk.keys()].filter((k) => k > range.from && k < range.to).sort().slice(0, n).map((k) => disk.get(k)); } }); };
export const promisifyRequest = async (request) => request;
export const clear = async () => disk.clear();
export const entries = async () => { ctl.whole++; fail("read"); return [...disk]; };
export const set = async (k, v) => { fail("set"); disk.set(k, structuredClone(v)); };
export const del = async (k) => { fail("del"); disk.delete(k); };`;
const url = "data:text/javascript," + encodeURIComponent(stub);
registerHooks({
  resolve: (s, c, next) => {
    if (s === "idb-keyval" || s === "../idb") return { url, shortCircuit: true };
    return next(s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/") ? `${s}.ts` : s, c);
  },
});
globalThis.IDBKeyRange = /** @type {any} */ ({ bound: (from, to) => ({ from, to }) });
const { disk, ctl, opened } = await import(url);
const box = await import("../../web/src/data/outbox.ts");

box.openBox("tm-edits-sample1");
const add = (id, body = { n: 1 }, who = "p-anna", more = {}) =>
  box.add({ kind: "patch", col: "places", id, body, at: 1, who, ...more });
const create = (id, body) => box.add({ kind: "create", col: "places", id, body, at: 1, who: "p-anna" });
const all = async () => (await box.snapshot()).ops;
const REFUSED = { status: 400, error: "invalid_field" };
const queued = async () => (await box.snapshot()).ops.map((o) => o.id).join("");
const stored = (prefix = "op:") =>
  [...disk]
    .filter(([k]) => k.startsWith(prefix))
    .map(([, v]) => v.id)
    .sort()
    .join("");
const empty = async () => {
  for (let op; (op = await box.claim());) await box.sent(op.key);
  assert.equal(disk.size, 0);
};

test("finding the next edit of a long queue does not read all of it", async () => {
  for (let i = 0; i < 12; i++) await add(`long-${String(i).padStart(2, "0")}`);
  const sent = [];
  ctl.whole = 0;
  for (let op; (op = await box.claim());) {
    sent.push(op.id);
    await box.sent(op.key);
  }
  assert.deepEqual(sent, [...sent].sort(), "in their order");
  assert.equal(sent.length, 12);
  assert.ok(ctl.whole <= sent.length, `${ctl.whole} times`);
});
test("edits to one place join while they wait, but never into one on its way or another person's", async () => {
  await add("a");
  await add("a", { m: 2 });
  assert.deepEqual(
    (await box.snapshot()).ops.map((o) => o.body),
    [{ n: 1, m: 2 }],
  );
  const op = await box.claim();
  await add("a", { n: 3 });
  await add("a", { n: 4 }, "p-ben");
  assert.deepEqual(
    (await box.snapshot()).ops.map((o) => o.body.n),
    [1, 3, 4],
  );
  await box.sent(op.key);
  await empty();
});
test("an edit that was not stored yet when the app was closed is there at the next start, once", async () => {
  const closed = "x"; // at the end of a note stands whose it is: the tab that was closed, not this one
  const noted = new Map();
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  // Object.keys() of the real one lists what is in it: so does this one.
  const shelf = new Proxy(
    {},
    {
      ownKeys: () => [...noted.keys()],
      getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
      get: (_, k) =>
        ({
          setItem: (n, v) => noted.set(n, v),
          getItem: (n) => noted.get(n) ?? null,
          removeItem: (n) => noted.delete(n),
        })[k],
    },
  );
  Object.defineProperty(globalThis, "localStorage", { value: shelf, configurable: true });
  try {
    const adding = add("a", { notes: "typed" }); // the app is closed here: only what is written at once is left
    const left = new Map(noted);
    assert.equal(left.size, 1);
    await adding;
    assert.equal(noted.size, 0, "stored: the note is struck out");
    await empty();
    for (const [k, v] of left) noted.set(k + closed, v);
    noted.set("tm-edits-another:1", JSON.stringify([{ kind: "patch", col: "places", id: "z", body: {}, at: 1 }]));
    noted.set("tm-edits-sample1:0", "[{"); // cut off
    await box.recover();
    assert.deepEqual(
      (await box.snapshot()).ops.map((o) => [o.id, o.body.notes, o.who]),
      [["a", "typed", "p-anna"]],
    );
    assert.deepEqual([...noted.keys()], ["tm-edits-another:1"]);
    for (const [k, v] of left) noted.set(k + closed, v); // closed again, just before the note was struck out
    await box.recover();
    assert.equal(await queued(), "a");
    // Several in one go: the same.
    const two = [1, 2].map((n) => ({ kind: "create", col: "places", id: `n${n}`, body: {}, at: 1, who: "p-anna" }));
    const many = box.addAll(two);
    const all = new Map(noted);
    await many;
    for (const [k, v] of all) noted.set(k + closed, v);
    await box.recover();
    assert.equal(await queued(), "an1n2");
    await empty();
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete globalThis.localStorage;
  }
});
test("a failed write keeps the edit and is stored later", async () => {
  ctl.set = 1;
  await add("a");
  assert.equal(await queued(), "a");
  await add("b");
  assert.equal(stored(), "ab");
  await empty();
});
test("what neither the database nor localStorage takes is known, until it is stored or sent", async () => {
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const full = {
    setItem() {
      throw new Error("full");
    },
    getItem: () => null,
    removeItem() {},
  };
  Object.defineProperty(globalThis, "localStorage", { value: full, configurable: true });
  try {
    await add("a");
    assert.ok(box.isKept(), "the database has it");
    ctl.set = Infinity;
    await add("b");
    assert.equal(box.isKept(), false);
    assert.equal(await queued(), "ab", "still to be sent");
    ctl.set = 0;
    await box.snapshot();
    assert.ok(box.isKept(), "there is room again");
    await empty();
  } finally {
    ctl.set = 0;
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete globalThis.localStorage;
  }
});
test("a failed delete does not send the edit again", async () => {
  await add("a");
  await add("b");
  const op = await box.claim();
  ctl.del = 1;
  await box.sent(op.key);
  assert.equal(await queued(), "b");
  assert.equal(stored(), "b");
  await empty();
});
test("a failed read keeps what is known, in order", async () => {
  await add("a");
  await add("b");
  ctl.read = 1;
  await add("c");
  assert.equal(await queued(), "abc");
  await empty();
});
test("refuse, retry (at the end of the queue) and discard", async () => {
  await add("a");
  await add("b");
  await box.reject(await box.claim(), { status: 400, error: "x" });
  let s = await box.snapshot();
  assert.deepEqual([s.ops.map((o) => o.id), s.rejected.map((o) => o.id)], [["b"], ["a"]]);
  await box.retry(s.rejected[0].key, "p-anna");
  assert.equal(await queued(), "ba");
  await box.reject(await box.claim(), { status: 400, error: "x" });
  s = await box.snapshot();
  await box.discard(s.rejected[0].key);
  assert.equal(stored("no:"), "");
  await empty();
});
test("the database is the trip's own, also after a failed connection", async () => {
  ctl.read = 1;
  await box.snapshot();
  assert.ok(opened.length > 1 && opened.every((d) => d === "tm-edits-sample1"));
});

test("every edit has an id of its own, which it keeps when it is sent again and not when it is retried", async () => {
  await add("a");
  await add("b");
  const [a, b] = await all();
  assert.match(a.op, /^[0-9a-f-]{36}$/);
  assert.notEqual(a.op, b.op);
  assert.equal((await box.claim()).op, a.op);
  assert.equal((await box.claim()).op, a.op);
  await box.reject(await box.claim(), REFUSED);
  await box.retry((await box.snapshot()).rejected[0].key, "p-anna");
  assert.notEqual((await all())[1].op, a.op);
  await empty();
});

test("only patches that can be said as one are joined", () => {
  const { join } = box;
  assert.equal(join({ $add: { tags: ["a"] } }, { must: true }), null);
  assert.equal(join({ must: true }, { $remove: { tags: ["a"] } }), null);
  assert.deepEqual(join({ extra: { km: 1 } }, { extra: { up: 2, km: null } }), { extra: { km: null, up: 2 } });
  assert.equal(join({ extra: null }, { extra: { up: 2 } }), null);
  assert.deepEqual(join({ tr: { ru: { about: "a" } } }, { tr: { ru: { tips: "b" }, de: { about: "c" } } }), {
    tr: { ru: { about: "a", tips: "b" }, de: { about: "c" } },
  });
  assert.equal(join({ tr: { ru: null } }, { tr: { ru: { tips: "b" } } }), null);
  assert.equal(
    join({ tr: { ru: { about: "a" } } }, { about: "new" }),
    null,
    "a new text drops the translation written before it",
  );
  assert.deepEqual(join({ about: "new" }, { tr: { ru: { about: "a" } } }), {
    about: "new",
    tr: { ru: { about: "a" } },
  });
});

test("a later edit of the same notes starts from the version the first one got", async () => {
  await add("a", { notes: "one" }, undefined, { base: 3 });
  const first = await box.claim();
  await add("a", { notes: "two" }, undefined, { base: 4 }); // someone else's change came in meanwhile, hidden by "one"
  await add("a", { must: true });
  assert.deepEqual(
    (await all()).map((o) => o.base),
    [3, 3],
    "the mark joined the notes and keeps their base",
  );
  await box.sent(first.key, { version: 5, data: { notes: "one" } });
  assert.deepEqual(
    (await all()).map((o) => o.base),
    [5],
  );
  await empty();
});
test("…but not from an edit of something else, and not over a change seen too late", async () => {
  await add("a", { must: true });
  const first = await box.claim();
  await add("a", { notes: "two" }, undefined, { base: 3 });
  await box.sent(first.key, { version: 5, data: { must: true, notes: "theirs" } });
  assert.deepEqual(
    (await all()).map((o) => o.base),
    [3],
  );
  await empty();
  await add("a", { notes: "one" }, undefined, { base: 3 });
  const one = await box.claim();
  await add("a", { notes: "two" }, undefined, { base: 0 });
  await box.sent(one.key, { version: 5, data: { notes: "one" } });
  assert.deepEqual(
    (await all()).map((o) => o.base),
    [0],
  );
  await empty();
});
test("a repeated answer has today's version: used only when the text is still ours", async () => {
  for (const [notes, base] of [
    ["one", 9],
    ["theirs", 3],
  ]) {
    await add("a", { notes: "one" }, undefined, { base: 3 });
    const first = await box.claim();
    await add("a", { notes: "two" }, undefined, { base: 3 });
    await box.sent(first.key, { version: 9, replayed: true, data: { notes } });
    assert.deepEqual(
      (await all()).map((o) => o.base),
      [base],
    );
    await empty();
  }
});
test("a translation of the notes has its own base; a new original writes the translations too", async () => {
  await add("a", { tr: { ru: { notes: "r" } } }, undefined, { base: 3 });
  const first = await box.claim();
  await add("a", { notes: "two" }, undefined, { base: 3 });
  await box.sent(first.key, { version: 5, data: {} });
  assert.deepEqual(
    (await all()).map((o) => o.base),
    [3],
  );
  const second = await box.claim();
  await add("a", { tr: { ru: { notes: "r2" } } }, undefined, { base: 5 });
  await box.sent(second.key, { version: 6, data: { notes: "two" } });
  assert.deepEqual(
    (await all()).map((o) => o.base),
    [6],
  );
  await empty();
});
test("after a conflict, trying again starts from the text that was shown", async () => {
  await add("a", { notes: "mine" }, undefined, { base: 3 });
  await box.reject(await box.claim(), { status: 409, error: "conflict", theirs: { notes: "theirs" }, now: 7 });
  await box.retry((await box.snapshot()).rejected[0].key, "p-anna");
  const [op] = await all();
  assert.deepEqual([op.base, op.body], [7, { notes: "mine" }]);
  await empty();
});

test("of an edit that clashes only the text is refused; the rest of it is sent, in its turn", async () => {
  await add("a", { notes: "mine", tr: { ru: { notes: "r", about: "o" } } }, undefined, { base: 3 });
  await add("a", { done: true }); // (joined: one press after the other)
  const op = await box.claim();
  await add("b");
  await box.reject(op, { status: 409, error: "conflict", theirs: { notes: "theirs" }, now: 7 });
  const { ops, rejected } = await box.snapshot();
  assert.deepEqual(
    ops.map((o) => [o.id, o.body, o.base, o.sent]),
    [
      ["a", { done: true, tr: { ru: { about: "o" } } }, undefined, undefined],
      ["b", { n: 1 }, undefined, undefined],
    ],
  );
  assert.notEqual(ops[0].op, op.op);
  assert.deepEqual(
    rejected.map((r) => r.body),
    [{ notes: "mine", tr: { ru: { notes: "r" } } }],
  );
  await box.discard(rejected[0].key);
  await empty();
});
test("two notes that clash can both be kept: theirs, then mine, and once what both begin with", () => {
  const both = (body, theirs, most = 3000) =>
    box.keepBoth({ kind: "patch", col: "places", id: "a", body, theirs }, most);
  assert.deepEqual(both({ notes: "mine" }, { notes: "theirs" }), { notes: "theirs\nmine" });
  assert.deepEqual(both({ notes: "old\nmine" }, { notes: "old\ntheirs" }), { notes: "old\ntheirs\nmine" });
  assert.deepEqual(both({ tr: { ru: { notes: "m" } } }, { tr: { ru: { notes: "t" } } }), {
    tr: { ru: { notes: "t\nm" } },
  });
  assert.equal(both({ notes: "mine" }, { notes: "" }), null, "theirs is gone");
  assert.equal(both({ notes: "old" }, { notes: "old\ntheirs" }), null, "mine says nothing more");
  assert.deepEqual(both({ notes: "mine" }, { notes: "theirs" }, 11), { notes: "theirs\nmine" });
  assert.equal(both({ notes: "mine" }, { notes: "theirs" }, 10), null, "too long");
});

test("trying again can send something else in its place", async () => {
  await create("a", { name: "New", cat: "gone" });
  await box.reject(await box.claim(), REFUSED);
  await box.retry((await box.snapshot()).rejected[0].key, "p-anna", { name: "New", cat: "food" });
  assert.deepEqual(
    (await all()).map((o) => [o.kind, o.body]),
    [["create", { name: "New", cat: "food" }]],
  );
  await empty();
});

test("a new place that is refused takes its later edits along, before and after", async () => {
  await create("n", { name: "New", tags: ["x"], about: "a" });
  const op = await box.claim();
  await add("n", { about: null, $add: { tags: ["y"] } });
  await add("b");
  await add("n", { must: true });
  await box.reject(op, REFUSED);
  await add("n", { name: "Newer" });
  const s = await box.snapshot();
  assert.deepEqual([s.ops.map((o) => o.id), s.rejected.length], [["b"], 1]);
  assert.deepEqual(s.rejected[0].body, { name: "Newer", tags: ["x", "y"], must: true });
  await box.retry(s.rejected[0].key, "p-anna");
  await add("n", { done: true }); // it is waiting again: an ordinary edit
  assert.deepEqual(
    (await all()).map((o) => o.kind + o.id),
    ["patchb", "createn", "patchn"],
  );
  assert.equal((await box.snapshot()).rejected.length, 0);
  await empty();
});
test("…and is gone when it was deleted meanwhile", async () => {
  await create("n", { name: "New" });
  const op = await box.claim();
  await box.add({ kind: "delete", col: "places", id: "n", at: 1, who: "p-anna" });
  await box.reject(op, REFUSED);
  assert.equal(disk.size, 0);
  await create("n", { name: "New" });
  await box.reject(await box.claim(), REFUSED);
  await box.add({ kind: "delete", col: "places", id: "n", at: 1, who: "p-anna" });
  assert.equal(disk.size, 0);
});
test("an import goes in as one, and taking it back drops what never left the phone and deletes the rest", async () => {
  const op = (kind, id) => ({
    kind,
    col: "places",
    id,
    at: 1,
    who: "p-anna",
    ...(kind === "create" ? { body: { name: id } } : {}),
  });
  await box.addAll(["a", "b", "c", "d"].map((id) => op("create", id)));
  assert.deepEqual(
    (await all()).map((o) => [o.kind, o.id]),
    [
      ["create", "a"],
      ["create", "b"],
      ["create", "c"],
      ["create", "d"],
    ],
  );
  assert.equal(new Set((await all()).map((o) => o.op)).size, 4);
  await box.sent((await box.claim()).key); // a: on the server
  const b = await box.claim(); // b: on its way
  await add("c"); // c: waiting, with an edit
  await box.addAll(["a", "b", "c"].map((id) => op("delete", id)));
  assert.deepEqual(
    (await all()).map((o) => [o.kind, o.id]),
    [
      ["create", "b"],
      ["create", "d"],
      ["delete", "a"],
      ["delete", "b"],
    ],
  );
  await box.reject(b, REFUSED); // b was refused: nothing to delete either
  assert.deepEqual((await box.snapshot()).rejected, []);
  await box.reject(await box.claim(), REFUSED); // d refused, then taken back
  await box.addAll([op("delete", "d"), op("create", "e")]);
  assert.deepEqual((await box.snapshot()).rejected, []);
});
const del = (id) => box.add({ kind: "delete", col: "places", id, at: 1, who: "p-anna" });
const undo = (id) =>
  box.add({ kind: "restore", col: "places", id, body: { name: "A", notes: "old" }, at: 1, who: "p-anna" });
test("a delete can be taken back until its request has started", async () => {
  await empty();
  await add("a", { must: true });
  await del("a");
  assert.equal(await box.cancelDelete("places", "b"), false);
  assert.equal(await box.cancelDelete("places", "a"), true);
  assert.deepEqual(
    (await all()).map((o) => o.kind),
    ["patch"],
  );
  await empty();
  await del("a");
  const op = await box.claim();
  assert.equal(await box.cancelDelete("places", "a"), false);
  await box.sent(op.key, { version: 2 });
  assert.equal(await box.cancelDelete("places", "a"), false);
  await empty();
});
test("after that, taking it back waits behind it, is stored, and later notes start from the restored version", async () => {
  await del("a");
  const op = await box.claim();
  await undo("a");
  await add("a", { notes: "new" }, "p-anna", { base: 4 });
  assert.deepEqual(
    (await all()).map((o) => o.kind),
    ["delete", "restore", "patch"],
  );
  assert.equal([...disk].filter(([k, v]) => k.startsWith("op:") && v.kind === "restore").length, 1);
  await box.sent(op.key, { version: 5 });
  const back = await box.claim();
  assert.equal(back.kind, "restore");
  await box.sent(back.key, { version: 6 });
  assert.deepEqual(
    (await all()).map((o) => [o.kind, o.base]),
    [["patch", 6]],
  );
  await empty();
});
test("a refused delete that was taken back leaves nothing to say", async () => {
  await del("a");
  const op = await box.claim();
  await undo("a");
  await undo("b");
  assert.equal(await box.reject(op, { status: 403, error: "owner_only" }), false);
  const s = await box.snapshot();
  assert.deepEqual([s.ops.map((o) => o.id), s.rejected.length], [["b"], 0]);
  await empty();
  await del("a");
  assert.equal(await box.reject(await box.claim(), { status: 403, error: "owner_only" }), true);
  const [r] = (await box.snapshot()).rejected;
  await box.discard(r.key);
  await empty();
});
