// The offline outbox when the phone's storage fails (web/src/data/outbox.ts, with IndexedDB replaced by a Map).
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stub = `export const disk = new Map(); export const ctl = { set: 0, del: 0, read: 0 };
const fail = (k) => { if (ctl[k] > 0) { ctl[k]--; throw new Error("test"); } };
export const createStore = () => ({});
export const entries = async () => { fail("read"); return [...disk]; };
export const set = async (k, v) => { fail("set"); disk.set(k, structuredClone(v)); };
export const del = async (k) => { fail("del"); disk.delete(k); };`;
const url = "data:text/javascript," + encodeURIComponent(stub);
registerHooks({ resolve: (s, c, next) => (s === "idb-keyval" ? { url, shortCircuit: true } : next(s, c)) });
const { disk, ctl } = await import(url);
const box = await import("../../web/src/data/outbox.ts");

const join = (a, b) => ({ ...a, ...b });
const add = (id, body = { n: 1 }, who = "Anna") => box.add({ kind: "patch", col: "places", id, body, at: 1, who }, join);
const queued = async () => (await box.snapshot()).ops.map((o) => o.id).join("");
const stored = (prefix = "op:") => [...disk].filter(([k]) => k.startsWith(prefix)).map(([, v]) => v.id).sort().join("");
const empty = async () => { for (let op; (op = await box.claim()); ) await box.sent(op.key); assert.equal(disk.size, 0); };

test("edits to one place join while they wait, but never into one on its way or another person's", async () => {
  await add("a"); await add("a", { m: 2 });
  assert.deepEqual((await box.snapshot()).ops.map((o) => o.body), [{ n: 1, m: 2 }]);
  const op = await box.claim();
  await add("a", { n: 3 }); await add("a", { n: 4 }, "Ben");
  assert.deepEqual((await box.snapshot()).ops.map((o) => o.body.n), [1, 3, 4]);
  await box.sent(op.key);
  await empty();
});
test("a failed write keeps the edit and is stored later", async () => {
  ctl.set = 1; await add("a");
  assert.equal(await queued(), "a");
  await add("b");
  assert.equal(stored(), "ab");
  await empty();
});
test("a failed delete does not send the edit again", async () => {
  await add("a"); await add("b");
  const op = await box.claim(); ctl.del = 1; await box.sent(op.key);
  assert.equal(await queued(), "b");
  assert.equal(stored(), "b");
  await empty();
});
test("a failed read keeps what is known, in order", async () => {
  await add("a"); await add("b"); ctl.read = 1; await add("c");
  assert.equal(await queued(), "abc");
  await empty();
});
test("refuse, retry (at the end of the queue) and discard", async () => {
  await add("a"); await add("b");
  await box.reject(await box.claim(), { status: 400, error: "x" });
  let s = await box.snapshot();
  assert.deepEqual([s.ops.map((o) => o.id), s.rejected.map((o) => o.id)], [["b"], ["a"]]);
  await box.retry(s.rejected[0].key, "Anna");
  assert.equal(await queued(), "ba");
  await box.reject(await box.claim(), { status: 400, error: "x" });
  s = await box.snapshot(); await box.discard(s.rejected[0].key);
  assert.equal(stored("no:"), "");
  await empty();
});
test("the old queue goes ahead of newer edits, and moving it twice changes nothing", async () => {
  await add("c");
  const old = ["a", "b"].map((id) => ({ key: id, kind: "patch", col: "places", id, at: 1 }));
  assert.equal(await box.adopt(old), true); await box.adopt(old);
  assert.equal(await queued(), "abc");
  ctl.set = 99;
  assert.equal(await box.adopt([{ ...old[0], key: "z", id: "z" }]), false);
  ctl.set = 0;
  await empty();
});
