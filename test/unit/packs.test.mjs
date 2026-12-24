// The ready-made translations a phone keeps (web/src/i18n/packs.ts), with the network and the browser's cache replaced.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({ resolve: (s, c, next) => next(/lib\/own$/.test(s) ? `${s}.ts` : s, c) });
const kept = new Map();
const abs = (k) => new URL(typeof k === "string" ? k : k.url, "https://trip.example").href;
const bare = (u) => u.split("?")[0];
let full = false;
let answer;
const cache = {
  match: async (k, o) => {
    for (const [u, r] of kept) if (o?.ignoreSearch ? bare(u) === bare(abs(k)) : u === abs(k)) return r.clone();
  },
  keys: async (k, o) =>
    [...kept.keys()].filter((u) => (o?.ignoreSearch ? bare(u) === bare(abs(k)) : u === abs(k))).map((url) => ({ url })),
  put: async (k, r) => {
    if (full) throw new DOMException("full", "QuotaExceededError");
    kept.set(abs(k), r);
  },
  delete: async (k, o) => {
    let any = false;
    for (const u of [...kept.keys()])
      if (o?.ignoreSearch ? bare(u) === bare(abs(k)) : u === abs(k)) any = kept.delete(u);
    return any;
  },
};
globalThis.caches = /** @type {any} */ ({ open: async () => cache });
globalThis.fetch = /** @type {any} */ (async (u) => answer(u));
globalThis.__PACKS__ = { he: "new", ru: "1" };
const { newPack, savedPack } = await import("../../web/src/i18n/packs.ts");
const OLD = "/assets/lang-he.json?v=old";
const start = () => {
  kept.clear();
  full = false;
  kept.set(abs(OLD), Response.json({ Save: "old" }));
};

test("a new version of the texts takes the place of the old one", async () => {
  start();
  answer = () => Response.json({ Save: "new" });
  assert.deepEqual(await newPack("he"), { Save: "new" });
  assert.deepEqual(await savedPack("he"), { Save: "new" });
  assert.equal(kept.size, 1);
  answer = () => {
    throw new TypeError("offline");
  };
  assert.equal(await newPack("he"), null, "it has them");
});
test("a full phone, no connection, a busy server or a hotel's page: the older texts stay", async () => {
  start();
  full = true;
  answer = () => Response.json({ Save: "new" });
  assert.deepEqual(await newPack("he"), { Save: "new" }, "used now all the same");
  assert.deepEqual(await savedPack("he"), { Save: "old" });
  for (const a of [
    () => {
      throw new TypeError("offline");
    },
    () => new Response("busy", { status: 503 }),
    () => new Response("<h1>hotel</h1>", { headers: { "content-type": "text/html" } }),
  ]) {
    start();
    answer = a;
    assert.equal(await newPack("he"), null);
    assert.deepEqual(await savedPack("he"), { Save: "old" });
  }
});
test("the app was closed after the new texts were stored and before the old ones went: the new ones count", async () => {
  start();
  kept.set(abs("/assets/lang-he.json?v=new"), Response.json({ Save: "new" }));
  assert.equal(await newPack("he"), null, "it has them");
  assert.deepEqual(await savedPack("he"), { Save: "new" });
});
