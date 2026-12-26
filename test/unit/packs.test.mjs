// The ready-made translations a phone keeps (web/src/i18n/packs.ts), with the network and the browser's cache replaced.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

registerHooks({
  resolve: (s, c, next) =>
    s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/")
      ? next(s.endsWith("/i18n") ? `${s}/index.ts` : `${s}.ts`, c)
      : next(s, c),
});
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
const shelf = new Map();
globalThis.localStorage = /** @type {any} */ ({
  getItem: (k) => shelf.get(k) ?? null,
  setItem: (k, v) => shelf.set(k, v),
});
globalThis.document = /** @type {any} */ ({ documentElement: { dataset: {} } });
const speaks = (/** @type {string[]} */ ...languages) =>
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { onLine: true, languages } });
speaks("en");
await import("../../web/src/data/store.ts"); // first, as in the app: these files import each other
const { newPack, savedPack } = await import("../../web/src/i18n/packs.ts");
const { bootLang, deviceLang, lang, locale, setLang } = await import("../../web/src/i18n/index.ts");
const { HERE } = await import("../../web/src/data/here.ts");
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

test("a page without a trip starts in the browser's language, if there are texts for it", async () => {
  const first = (/** @type {string[]} */ ...languages) => {
    speaks(...languages);
    return bootLang();
  };
  shelf.clear();
  assert.equal(first("he-IL", "en"), "he");
  assert.equal(first("de-DE", "ru-RU", "en"), "ru");
  assert.equal(first("en-GB", "he-IL"), "en", "English listed first means English");
  assert.equal(first("de-DE"), "en");
  assert.equal(first(), "en");
  await setLang(first("he-IL"));
  assert.deepEqual([lang(), shelf.get("pt.chosenLang")], ["he", undefined], "a guess is not kept");
  HERE.id = "sample";
  assert.equal(first("he-IL"), "en", "inside a trip the person's language arrives with its data");
  await setLang("en");
  assert.equal(shelf.get("pt.chosenLang"), undefined, "nor one that a trip came with");
  HERE.id = "";
});
test("times are on a clock of 24 hours with the digits 0-9, as opening hours are", async () => {
  HERE.id = "sample";
  for (const l of ["en", "ar", "ur", "hi", "bn", "he"]) {
    await setLang(l);
    const time = new Intl.DateTimeFormat(locale(), { hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
    assert.deepEqual([time.format(0), time.format(17.5 * 3_600_000)], ["00:00", "17:30"], l);
  }
  await setLang("en");
  HERE.id = "";
});
test("a language that was chosen on such a page is kept, and wins", async () => {
  shelf.clear();
  speaks("he-IL");
  await setLang("en", true);
  assert.equal(shelf.get("pt.chosenLang"), "en");
  assert.equal(bootLang(), "en");
});
test("what an older version kept is only a start, not the person's choice", async () => {
  shelf.clear();
  speaks("en");
  shelf.set("pt.lang", "he");
  assert.deepEqual([bootLang(), deviceLang()], ["he", null]);
  await setLang("en", true);
  assert.deepEqual([bootLang(), deviceLang()], ["en", "en"]);
});
