// The service worker (web/sw.template.js) with the network and the browser's caches replaced by stand-ins: what it keeps
// of the app, what it refuses to keep, and what tabs of the version before still get.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const CODE = readFileSync(new URL("../../web/sw.template.js", import.meta.url), "utf8");
const ORIGIN = "https://trip.example";
/** A phone's caches: they outlive a version of the service worker. */
function phone() {
  const stores = new Map();
  const path = (k) => {
    const u = new URL(typeof k === "string" ? k : k.url, ORIGIN);
    return u.pathname;
  };
  const one = (m) => ({
    match: async (k) => m.get(path(k))?.clone(),
    put: async (k, r) => {
      if (p.full) throw new DOMException("full", "QuotaExceededError");
      m.set(path(k), r);
    },
  });
  const p = {
    stores,
    full: false,
    caches: {
      open: async (n) => {
        if (!stores.has(n)) stores.set(n, new Map());
        return one(stores.get(n));
      },
      has: async (n) => stores.has(n),
      keys: async () => [...stores.keys()],
      delete: async (n) => stores.delete(n),
      match: async (k, o) => {
        for (const [n, m] of stores)
          if (!o?.cacheName || o.cacheName === n) {
            const r = m.get(path(k));
            if (r) return r.clone();
          }
      },
    },
  };
  return p;
}
const html = (body) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
const js = () => new Response("1", { headers: { "content-type": "text/javascript" } });
/** The files of a version on the server. */
const site = (v) => ({
  "/precache.json": () => Response.json({ version: v, shell: ["/", `/assets/a-${v}.js`] }),
  "/home": () => html(`<script src="/assets/a-${v}.js"></script>`),
  [`/assets/a-${v}.js`]: js,
});
/** Version v of the service worker on this phone. files: the server's; null: no connection. */
function worker(p, v, files) {
  const on = {};
  const self = {
    addEventListener: (n, f) => {
      on[n] = f;
    },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const w = { files, asked: [] };
  const fetch = async (r) => {
    const path = new URL(typeof r === "string" ? r : r.url, ORIGIN).pathname;
    w.asked.push(path);
    if (!w.files) throw new TypeError("offline");
    return (w.files[path] || (() => html("the app page, for a file that isn't there")))();
  };
  vm.runInNewContext(CODE.replaceAll("__VERSION__", v), {
    self,
    fetch,
    caches: p.caches,
    location: { origin: ORIGIN },
    URL,
    Response,
    Map,
    Promise,
    JSON,
    Error,
  });
  const happen = (name) => {
    let done;
    on[name]({
      waitUntil: (x) => {
        done = x;
      },
    });
    return done;
  };
  return Object.assign(w, {
    install: () => happen("install"),
    activate: () => happen("activate"),
    /** What a page gets; undefined: the service worker leaves it to the browser. */
    get: async (path, mode = "cors") => {
      let r;
      on.fetch({
        request: { method: "GET", url: ORIGIN + path, mode },
        respondWith: (x) => {
          r = x;
        },
      });
      return r && (await r);
    },
  });
}
const installed = async (p, v) => {
  const w = worker(p, v, site(v));
  await w.install();
  await w.activate();
  return w;
};

test("installed: every page address opens without a connection; the server's own pages never come from here", async () => {
  const w = await installed(phone(), "v1");
  w.files = null;
  for (const path of ["/", "/lisbon-2027/", "/lisbon-2027/?x=1"])
    assert.match(await (await w.get(path, "navigate")).text(), /a-v1\.js/);
  assert.equal((await w.get("/assets/a-v1.js")).status, 200);
  for (const path of [
    "/join/abc",
    "/setup",
    "/mcp/x",
    "/t/abc",
    "/t/abc/api/docs",
    "/api/me/trips",
    "/sw.js",
    "/assets/lang-he.json",
  ])
    assert.equal(await w.get(path, "navigate"), undefined, path);
});
for (const [what, wrong] of /** @type {[string, any][]} */ ([
  ["the page is a hotel's sign-in page", { "/home": () => html("<h1>Welcome to the hotel</h1>") }],
  [
    "everything is a hotel's sign-in page",
    { "/precache.json": () => html("hotel"), "/home": () => html("hotel"), "/assets/a-v2.js": () => html("hotel") },
  ],
  ["the list is of another version", { "/precache.json": site("v1")["/precache.json"] }],
  ["the page is of another version", { "/home": site("v1")["/home"] }],
  ["a file isn't there", { "/assets/a-v2.js": undefined }],
  ["the server is busy (503)", { "/assets/a-v2.js": () => new Response("", { status: 503 }) }],
  [
    "the connection breaks",
    {
      "/assets/a-v2.js": () => {
        throw new TypeError("offline");
      },
    },
  ],
  ["the phone is full", { full: true }],
]))
  test(`a new version is not installed when ${what}; the one before goes on, and the next try works`, async () => {
    const p = phone();
    const old = await installed(p, "v1");
    p.full = !!wrong.full;
    await assert.rejects(worker(p, "v2", { ...site("v2"), ...wrong }).install());
    p.full = false;
    old.files = null;
    assert.match(await (await old.get("/x/", "navigate")).text(), /a-v1\.js/);
    const next = await installed(p, "v2");
    next.files = null;
    assert.match(await (await next.get("/x/", "navigate")).text(), /a-v2\.js/);
  });
test("two tabs on two versions: the older one still gets its files, and only one older version is kept", async () => {
  const p = phone();
  await installed(p, "v1");
  const two = await installed(p, "v2");
  two.files = null;
  assert.equal((await two.get("/assets/a-v1.js")).status, 200);
  await assert.rejects(worker(p, "v3", { ...site("v3"), "/assets/a-v3.js": undefined }).install()); // a try that broke off is not "the one before"
  await installed(p, "v4");
  assert.deepEqual([...p.stores.keys()].sort(), ["tm-shell-v2", "tm-shell-v4"]);
});
test("photos: a picture is kept, once for all who ask; a sign-in page, a refusal, and one of a trip that left the phone are not", async () => {
  const p = phone();
  const w = await installed(p, "v1");
  const at = (n) => `/t/abc/api/blob/${String(n).repeat(32)}-s`;
  const kept = () => [...(p.stores.get("tm-media-abc") || new Map()).keys()];
  const picture = () => new Response("x", { headers: { "content-type": "image/webp" } });
  w.files = {
    [at(1)]: picture,
    [at(2)]: () => html("hotel"),
    [at(3)]: () => Response.json({ error: "unauthorized" }, { status: 401 }),
  };
  await w.get(at(1));
  assert.deepEqual(kept(), []);
  assert.ok(!p.stores.has("tm-media-abc"), "signed out: a late photo doesn't bring the cache back");
  await p.caches.open("tm-media-abc");
  w.asked.length = 0;
  const both = await Promise.all([w.get(at(1)), w.get(at(1))]);
  assert.deepEqual(await Promise.all(both.map((r) => r.text())), ["x", "x"]);
  assert.equal(w.asked.length, 1);
  assert.equal((await w.get(at(2))).status, 200);
  assert.equal((await w.get(at(3))).status, 401);
  assert.deepEqual(kept(), [at(1)]);
  w.files = null;
  assert.equal(await (await w.get(at(1))).text(), "x");
  await assert.rejects(w.get(at(2)));
});
