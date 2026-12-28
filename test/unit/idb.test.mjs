// A database of the browser (web/src/data/idb.ts), with IndexedDB replaced by a stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import { storeOf } from "../../web/src/data/idb.ts";

test("a connection that the browser closed without saying so is replaced by a new one", async () => {
  const opened = [];
  const connection = () => ({
    dead: false,
    close() {},
    transaction() {
      if (this.dead) throw new DOMException("The database connection is closing.", "InvalidStateError");
      return { objectStore: () => "the store" };
    },
  });
  Object.defineProperty(globalThis, "indexedDB", {
    configurable: true,
    value: {
      open: () => {
        const request = { result: connection(), onsuccess: () => {} };
        opened.push(request.result);
        queueMicrotask(() => request.onsuccess());
        return request;
      },
    },
  });
  const use = storeOf("tm-sample", "kv");
  const store = () => use("readwrite", (s) => Promise.resolve(s));
  assert.equal(/** @type {any} */ (await store()), "the store");
  opened[0].dead = true; // (no "close" event)
  assert.equal(/** @type {any} */ (await store()), "the store");
  assert.equal(/** @type {any} */ (await store()), "the store");
  assert.equal(opened.length, 2);
});
