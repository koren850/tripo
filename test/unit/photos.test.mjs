// Keeping a trip's photos on the phone (keepPhotos in web/src/data/media.ts), with the app's state, the network, the
// browser's cache and the clock replaced: when it asks about mobile data, how much it asks for at once, when it tries again.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const stub = `export const kept = new Map(), state = { places: new Map(), loaded: true, lastSync: 1, importing: false, signedOut: false, deleted: false, toastMsg: null, toast: (x) => said.push(x) }, said = [], subs = [];
export const t = (x) => x, tk = t, lang = () => "en", locale = () => "en-GB", tn = (n, one, more) => (n === 1 ? one : more).replace("{n}", n);
export const api = (p) => "/t/abc/api/" + p, photoCache = () => "tm-media-abc", local = { get: (k) => kept.get(k) ?? null, set: (k, v) => kept.set(k, v) };
export const useApp = { getState: () => state, setState: () => {}, subscribe: (f) => subs.push(f) };
export const snapshot = async () => ({ ops: [], rejected: [] });`;
const url = "data:text/javascript," + encodeURIComponent(stub);
registerHooks({
  resolve: (s, c, next) =>
    ["../i18n", "./here", "./store", "./outbox"].includes(s)
      ? { url, shortCircuit: true }
      : next(s.startsWith(".") && !/\.\w+$/.test(s) && c.parentURL?.includes("/web/src/") ? `${s}.ts` : s, c),
});
const { kept, state, said, subs } = await import(url);
const { pack } = await import("../../lib/archive.ts");

/* The phone. */
const stores = new Map();
const on = {};
const timers = new Map();
const connection = Object.assign(new EventTarget(), { type: "wifi" });
const path = (r) => new URL(typeof r === "string" ? r : r.url, "https://trip.example").pathname;
let ids = 0;
let asked = 0;
let answer = false;
const store = (m) => ({
  keys: async () => [...m.keys()].map((p) => ({ url: `https://trip.example${p}` })),
  put: async (k, r) => {
    m.set(path(k), r);
  },
  delete: async (k) => m.delete(path(k)),
  match: async (k) => m.get(path(k)),
});
const caches = {
  open: async (n) => {
    if (!stores.has(n)) stores.set(n, new Map());
    return store(stores.get(n));
  },
};
const wait = (f, ms) => {
  timers.set(++ids, [f, ms]);
  return ids;
};
Object.defineProperty(globalThis, "navigator", { value: { onLine: true, connection }, configurable: true });
Object.assign(globalThis, {
  caches,
  confirm: () => {
    asked++;
    return answer;
  },
  addEventListener: (n, f) => {
    on[n] = f;
  },
  clearTimeout: (t) => timers.delete(t),
  window: { caches, setTimeout: wait },
});
/** The next timer goes off; its waiting time. */
const tick = async () => {
  const [id, [f, ms]] = [...timers][0] || [0, []];
  if (!id) return null;
  timers.delete(id);
  await f();
  return ms;
};
const rest = async () => {
  while ((await tick()) !== null);
};

/* The server. */
const packs = [];
/** Photos without a small version: the whole one comes in its place. */
const whole = new Set();
const sent = [];
let fail = () => null;
let upload = () => {};
globalThis.fetch = /** @type {any} */ (
  async (to, { body }) => {
    if (to.endsWith("upload")) {
      upload();
      return Response.json({ id: "f".repeat(32) });
    }
    const asks = JSON.parse(body).ids;
    packs.push(asks.length);
    const e = fail();
    if (e) throw e;
    sent.push(...asks);
    const head = (id) => ({ id, type: "image/webp", ...(whole.has(id) ? { whole: true } : {}) });
    return new Response(pack(asks.map((id) => ({ head: head(id), bytes: new Uint8Array(whole.has(id) ? 9 : 1) }))));
  }
);
let round = 0;
const id = (i) => `${round}${String(i).padStart(31, "0")}`;
/** The trip now has n places with a photo each. */
const show = (n) => {
  const was = { ...state };
  state.places = new Map(Array.from({ length: n }, (_, i) => [`p${i}`, { img: `asset:${id(i)}` }]));
  for (const f of subs) f(state, was);
};
/** Another trip, on an empty phone. */
const start = (type) => {
  round++;
  stores.clear();
  kept.clear();
  timers.clear();
  said.length = packs.length = sent.length = asked = 0;
  whole.clear();
  answer = false;
  fail = () => null;
  connection.type = type;
  show(0);
};
const { keepPhotos, uploadPhoto } = await import("../../web/src/data/media.ts");
keepPhotos();

test("mobile data: a trip that had no photos yet, or only one sent from this phone, still asks before the first download", async () => {
  start("cellular");
  on.online();
  await rest();
  show(300);
  await rest();
  assert.equal(asked, 1, "no photos before");
  assert.deepEqual(packs, []);
  start("cellular");
  show(1);
  const c = await caches.open("tm-media-abc");
  for (const s of ["", "-s"]) await c.put(`/t/abc/api/blob/${id(0)}${s}`, new Response());
  await rest();
  show(300);
  await rest();
  assert.equal(asked, 1, "its own before");
  assert.deepEqual(packs, []);
  answer = true;
  kept.delete("cellularOk");
  show(301);
  await rest();
  assert.deepEqual(packs, [200, 100, 200, 100]);
  assert.equal(kept.get("offline"), "1");
});
test("photos come without a message: the panel of the offline map says it", async () => {
  start("wifi");
  show(3);
  await rest();
  show(5);
  await rest();
  assert.equal(stores.get("tm-media-abc").size, 10);
  assert.deepEqual(said, []);
});
test("a photo without a small version is downloaded once, and kept as both", async () => {
  start("wifi");
  for (const i of [0, 250]) whole.add(`${id(i)}-s`);
  show(300);
  await rest();
  const once = [id(0), id(250)];
  assert.equal(sent.length, 598);
  assert.ok(!once.some((x) => sent.includes(x)));
  const has = stores.get("tm-media-abc");
  assert.equal(has.size, 600);
  for (const x of once.flatMap((x) => [x, `${x}-s`]))
    assert.equal((await has.get(`/t/abc/api/blob/${x}`).arrayBuffer()).byteLength, 9);
});
test("after a break: again a minute later, in packs as big as before (small ones cost many more requests)", async () => {
  start("wifi");
  show(300);
  fail = () => new TypeError("offline");
  await tick();
  assert.deepEqual(packs, [200, 100]);
  assert.ok(!kept.has("offline"));
  packs.length = 0;
  fail = () => null;
  assert.equal(await tick(), 60_000);
  assert.deepEqual(packs, [200, 100, 200, 100]);
  assert.equal(kept.get("offline"), "1");
  assert.equal(timers.size, 0);
});
test("too slow for a pack: a quarter of it the next time, so that something comes", async () => {
  start("wifi");
  show(300);
  fail = () => new DOMException("too slow", "TimeoutError");
  await tick();
  packs.length = 0;
  fail = () => null;
  await tick();
  assert.equal(packs[0], 25);
  assert.equal(kept.get("offline"), "1");
});
test("a photo that was just sent is kept; one whose answer comes after signing out brings nothing back onto the phone", async () => {
  start("wifi");
  Object.assign(globalThis, {
    createImageBitmap: async () => ({ width: 9, height: 9 }),
    document: {
      createElement: () => ({
        getContext: () => ({ drawImage() {} }),
        toBlob: (f, type) => f(new Blob(["x"], { type })),
      }),
    },
  });
  await uploadPhoto(new File(["x"], "a.jpg"));
  assert.equal(stores.get("tm-media-abc").size, 2);
  stores.clear();
  upload = () => {
    state.signedOut = true;
  };
  await uploadPhoto(new File(["x"], "a.jpg"));
  assert.equal(stores.size, 0);
  state.signedOut = false;
  upload = () => {};
});
