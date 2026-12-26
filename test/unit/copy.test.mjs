// The trip as a phone keeps it (web/src/data/copy.ts), with IndexedDB replaced by a Map: single documents beside the big
// record, which of them count, and when they go.
import test from "node:test";
import assert from "node:assert/strict";
import { loadCopy, openCopy, saveCopy, saveDoc } from "../../web/src/data/copy.ts";

/** One object store. What a transaction does is done when it ends; broken: it fails then, and nothing of it is done. */
function database() {
  const disk = new Map();
  const db = { disk, broken: false, written: 0 };
  const ask = (result) => {
    const q = /** @type {any} */ ({ result });
    setTimeout(() => q.onsuccess?.());
    return q;
  };
  const use = async (_mode, fn) => {
    const todo = [];
    const tx = /** @type {any} */ ({ error: new Error("full") });
    setTimeout(() => {
      if (db.broken) return tx.onabort?.();
      for (const f of todo) f();
      tx.oncomplete?.();
    });
    return fn({
      transaction: tx,
      put: (v, k) => {
        const c = structuredClone(v);
        db.written += JSON.stringify(c).length;
        todo.push(() => disk.set(k, c));
      },
      delete: (k) => {
        todo.push(() => disk.delete(k));
      },
      get: (k) => ask(disk.get(k)),
      getAll: () => ask([...disk.values()]),
      getAllKeys: () => ask([...disk.keys()]),
    });
  };
  return Object.assign(db, { use: /** @type {any} */ (use) });
}
const doc = (id, seq, notes = "", more = {}) => ({
  col: "places",
  id,
  version: seq,
  seq,
  data: { name: id, notes },
  ...more,
});
const copy = (docs, epoch = "e1") => ({ docs, seq: 10, epoch, roster: [], lang: "en" });
const notes = async () =>
  Object.fromEntries((await loadCopy()).copy?.docs.map((d) => [d.id, d.data?.notes ?? null]) || []);

test("a changed document is kept beside the copy, and is there at the next start", async () => {
  const db = database();
  openCopy(db.use);
  assert.equal(await saveDoc("e1", doc("a", 11, "mine")), false, "nothing to lay it over: everything has to be saved");
  assert.equal(db.disk.size, 0);
  await saveCopy(copy([doc("a", 1, "old"), doc("b", 2, "b")]));
  assert.equal(await saveDoc("e1", doc("a", 11, "mine")), true);
  assert.equal(await saveDoc("e1", doc("new", 12, "n")), true);
  assert.equal(await saveDoc("e1", { ...doc("b", 13), deleted: true, data: null }), true);
  openCopy(db.use); // the app starts again
  assert.deepEqual(await notes(), { a: "mine", b: null, new: "n" });
  assert.equal(await saveDoc("e1", doc("a", 14, "mine 2")), true, "…and goes on from there");
  assert.deepEqual(await notes(), { a: "mine 2", b: null, new: "n" });
});
test("the next copy holds them, so they go with it; one that fails leaves them", async () => {
  const db = database();
  openCopy(db.use);
  await saveCopy(copy([doc("a", 1, "old")]));
  await saveDoc("e1", doc("a", 11, "mine"));
  openCopy(db.use);
  await loadCopy();
  db.broken = true;
  await assert.rejects(saveCopy(copy([doc("a", 11, "mine")])));
  db.broken = false;
  assert.deepEqual(await notes(), { a: "mine" });
  await saveCopy(copy([doc("a", 11, "mine")]));
  assert.deepEqual([...db.disk.keys()], ["copy", "epoch"]);
  // one that is written while a copy is on its way is not in it, and stays
  const saving = saveCopy(copy([doc("a", 11, "mine")]));
  const later = saveDoc("e1", doc("a", 12, "later"));
  await Promise.all([saving, later]);
  assert.deepEqual(await notes(), { a: "later" });
});
test("an older one, or one from before the trip was replaced, does not count", async () => {
  const db = database();
  openCopy(db.use);
  await saveCopy(copy([doc("a", 1, "old")]));
  await saveDoc("e1", doc("a", 11, "mine"));
  const mine = [...db.disk].find(([k]) => k.startsWith("doc:"));
  await saveCopy(copy([doc("a", 12, "someone's")]));
  db.disk.set(...mine); // left by another tab
  assert.deepEqual(await notes(), { a: "someone's" });
  await saveCopy(copy([doc("a", 3, "imported")], "e2"));
  db.disk.set(...mine);
  assert.deepEqual(await notes(), { a: "imported" });
  assert.equal(await saveDoc("e1", doc("a", 12, "x")), false);
  assert.equal(await saveDoc("", doc("a", 12, "x")), false);
});
test("another tab has saved the trip as it is since it was replaced: a document beside that would not count, so all has to be saved", async () => {
  const db = database();
  openCopy(db.use);
  await saveCopy(copy([doc("a", 1, "old")]));
  db.disk.set("copy", copy([doc("a", 1, "old")], "e2")).set("epoch", "e2");
  assert.equal(await saveDoc("e1", doc("a", 11, "mine")), false);
});
test("an edit of a large trip writes the document, not the trip", async () => {
  const db = database();
  openCopy(db.use);
  await saveCopy(copy(Array.from({ length: 1000 }, (_, i) => doc(`p${i}`, i, "x".repeat(700)))));
  db.written = 0;
  for (let i = 0; i < 50; i++) await saveDoc("e1", doc(`p${i}`, 2000 + i, "mine"));
  assert.ok(db.written < 20_000, `${db.written} characters for 50 edits`);
});
