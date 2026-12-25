// Phones in Node, for the tests of the app's data layer: the real web/src/data/ (sync.ts, outbox.ts and what they use) runs
// here, against the real rules of the server (worker/routes/, on node:sqlite). Made up is only what lies between and below:
// the clock, the network, the browser's storage, locks and tabs. All of it takes its chances from one seed, so the same
// seed plays the same story again. A closed tab stops where it stands, also in the middle of a write.
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { build } from "vite";
import "./workers-stub.mjs";

const { sqliteDb, getMeta, newEpoch, setMeta } = await import("../../worker/trip/db.js");
const { createTrip } = await import("../../worker/trip/migrations.js");
const { write } = await import("../../worker/trip/store.js");
const routes = Object.assign(
  {},
  ...(await Promise.all(["docs", "doc", "restore", "activity"].map((f) => import(`../../worker/routes/${f}.js`)))).map(
    (m) => m.routes,
  ),
);

/* ---------- the app, as one function of its browser ---------- */
const web = fileURLToPath(new URL("../../web/src/", import.meta.url));
const ENTRY = "phone-entry";
const IDB = "\0phone-idb";
const BROWSER = [
  "globalThis",
  "window",
  "document",
  "navigator",
  "location",
  "history",
  "localStorage",
  "sessionStorage",
  "indexedDB",
  "caches",
  "fetch",
  "WebSocket",
  "BroadcastChannel",
  "AbortSignal",
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "requestAnimationFrame",
  "addEventListener",
  "removeEventListener",
  "dispatchEvent",
  "Date",
  "crypto",
  "__idb",
];
const bundled = await build({
  configFile: false,
  logLevel: "silent",
  define: { __PACKS__: "{}", "process.env.NODE_ENV": '"production"' },
  build: { write: false, minify: false, target: "esnext", lib: { entry: ENTRY, formats: ["iife"], name: "phone" } },
  plugins: [
    {
      name: "phone",
      enforce: "pre",
      resolveId: (id) =>
        id.endsWith(ENTRY) ? ENTRY : id === "idb-keyval" || /^\.\.?\/idb$/.test(id) ? IDB : undefined,
      load: (id) =>
        id === ENTRY
          ? `export { useApp } from "${web}data/store.ts"; export { lang, setLang } from "${web}i18n/index.ts"; export * from "${web}data/sync.ts"; export { HERE } from "${web}data/here.ts";`
          : id === IDB
            ? `export const storeOf = (db) => Object.assign((mode, fn) => __idb.transaction(db, fn), { db }); export const hasDb = async () => false; export const promisifyRequest = () => {}; ${["get", "set", "del", "entries", "clear"].map((f) => `export const ${f} = (...a) => __idb.${f}(...a);`).join(" ")}`
            : undefined,
    },
  ],
});
const code = /** @type {any} */ (Array.isArray(bundled) ? bundled[0] : bundled).output[0].code;
const app = new Function(...BROWSER, `${code}\nreturn phone;`);

/** Numbers between 0 and 1 from a seed (mulberry32). */
export function chance(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clone = (x) => (x === undefined ? undefined : structuredClone(x));

/** One world: a clock, a server with one trip, and phones. */
export class World {
  now = 1_800_000_000_000;
  /** @type {{at: number, n: number, run: () => void, off?: boolean}[]} */
  todo = [];
  n = 0;
  sockets = new Set();
  /** @type {Error[]} */ errors = [];
  constructor(seed) {
    this.random = chance(seed);
    this.db = sqliteDb(new DatabaseSync(":memory:"));
    createTrip(this.db);
    this.write("host", "create", "trip", "config", { title: "Sample trip" });
  }
  /** Something between a and b. */
  some(a, b) {
    return a + this.random() * (b - a);
  }
  pick(list) {
    return list[Math.floor(this.random() * list.length)];
  }
  after(ms, run) {
    const e = { at: this.now + Math.max(0, ms), n: this.n++, run, off: false };
    this.todo.push(e);
    return e;
  }
  /** Let this much time pass. watch: called after everything that happened. */
  async run(ms, watch) {
    const end = this.now + ms;
    await new Promise(setImmediate);
    for (;;) {
      let e; // the earliest
      for (const x of this.todo)
        if (!x.off && x.at <= end && (!e || x.at < e.at || (x.at === e.at && x.n < e.n))) e = x;
      if (!e) break;
      this.todo = this.todo.filter((x) => x !== e && !x.off);
      this.now = Math.max(this.now, e.at);
      e.run();
      await new Promise(setImmediate); // every promise that can go on now has gone on
      watch?.();
    }
    this.now = end;
  }

  /* ---------- the server ---------- */
  actor(id, role = "owner") {
    return { id, name: id, role };
  }
  /** An edit of someone without a phone here. */
  write(who, mode, col, id, body, more) {
    const actor = this.actor(who);
    const r = /** @type {any} */ (write(this.db, { actor, mode, col, id, body, ...more }));
    if (r.ok && r.action !== "none")
      this.broadcast({
        type: "doc",
        col,
        id,
        version: r.version,
        seq: r.seq,
        deleted: !r.data,
        data: r.data,
        by: who,
        byId: who,
        action: r.action,
      });
    return r;
  }
  broadcast = (m) => {
    for (const s of [...this.sockets]) s.fromServer(m);
  };
  /** The whole trip is replaced. */
  replace() {
    newEpoch(this.db);
    this.broadcast({ type: "epoch" });
  }
  status(status) {
    setMeta(this.db, "status", status);
    if (status === "deleted") {
      this.broadcast({ type: "deleted" });
      for (const s of this.sockets) s.end();
    } else this.broadcast({ type: "status", status });
  }
  /** An import begins, or ends (like worker/routes/archive.js). */
  importing(on) {
    setMeta(this.db, "importing", on ? "{}" : null);
    if (on) this.broadcast({ type: "status", status: "active", importing: true });
    else this.replace();
  }
  hello(p) {
    return {
      type: "hello",
      epoch: getMeta(this.db, "epoch"),
      seq: Number(getMeta(this.db, "seq")),
      status: getMeta(this.db, "status"),
      ...(getMeta(this.db, "importing") ? { importing: true } : {}),
      me: { id: p.who, name: p.who, role: p.role },
      sid: "s",
      lang: p.langs[p.who],
    };
  }
  /** @returns {Promise<{status: number, body: any}>} */
  async answer(phone, method, path, { headers = {}, body = undefined } = {}) {
    if (getMeta(this.db, "status") === "deleted") return { status: 410, body: { error: "trip_deleted" } };
    if (!phone.who) return { status: 401, body: { error: "unauthorized" } };
    if (phone.broken) return { status: 503, body: { error: "unavailable" } };
    const [route] = path.split("?");
    if (method === "POST" && route === "me") {
      phone.langs[phone.who] = JSON.parse(body).lang;
      return { status: 200, body: { ok: true } };
    }
    const [, col, id] = route.split("/");
    const key = route.startsWith("doc/") ? `${method} doc/:col/:id` : `${method} ${route}`;
    if (!routes[key]) return { status: 404, body: { error: "no_route" } };
    const req = new Request(`https://trips.example/t/sample/api/${path}`, { method, headers, body });
    const res = await routes[key](req, {
      db: this.db,
      actor: this.actor(phone.who, phone.role),
      now: Date.now(),
      broadcast: this.broadcast,
      params: { col, id: id && decodeURIComponent(id) },
    });
    const j = await res.json();
    if (j.me && phone.langs[phone.who]) j.lang = phone.langs[phone.who];
    if (j.me && phone.passkey) j.me.passkey = phone.passkey;
    return { status: res.status, body: j };
  }
  docs() {
    return Object.fromEntries(
      this.db
        .all("SELECT col, id, data FROM docs WHERE deleted = 0")
        .map((r) => [`${r.col}/${r.id}`, JSON.parse(String(r.data))]),
    );
  }
}

/** One phone (one browser): what it keeps, its connection, who is signed in, its tabs. */
export class Phone {
  onLine = true;
  reach = true; // reach: whether anything gets through; onLine: what the browser believes
  loseNext = 0; // so many answers get lost after the server has done its work
  full = false; // the database refuses to write
  shelfFull = false; // localStorage too
  broken = false; // the server answers 503
  noLive = false; // no live connection is possible, only requests
  passkey = ""; // what the server asks of an owner: "create" or "confirm"
  slow = 1;
  /** @type {Map<string, Map<string, any>>} */ disks = new Map();
  /** @type {Map<string, string>} */ shelf = new Map();
  /** @type {Map<string, {tab: Tab, run: () => void}[]>} */ locks = new Map();
  /** @type {Tab[]} */ tabs = [];
  busy = new Map();
  sent = [];
  /** @type {Record<string, string>} */ langs = {};
  constructor(world, who, role = "owner") {
    this.world = world;
    this.who = who;
    this.role = role;
  }
  disk(db) {
    if (!this.disks.has(db)) this.disks.set(db, new Map());
    return /** @type {Map<string, any>} */ (this.disks.get(db));
  }
  /** The documents of the trip as this phone would show them without a connection (web/src/data/copy.ts). */
  kept() {
    const d = this.disk("tm-sample");
    const { docs, epoch } = d.get("copy");
    const all = new Map(docs.map((x) => [`${x.col}/${x.id}`, x]));
    for (const [k, v] of d)
      if (k.startsWith("doc:") && v.epoch === epoch && !(all.get(`${v.doc.col}/${v.doc.id}`)?.seq >= v.doc.seq))
        all.set(`${v.doc.col}/${v.doc.id}`, v.doc);
    return [...all.values()];
  }
  open() {
    const t = new Tab(this);
    this.tabs.push(t);
    return t;
  }
  /** The connection comes or goes. told: whether the browser notices. */
  line(up, told = true) {
    this.reach = up;
    if (!up)
      for (const s of this.world.sockets)
        if (s.tab.phone === this) {
          s.cut = true;
          if (told && this.world.random() < 0.5) s.tab.later(this.world.some(100, 5000), () => s.end());
        }
    const was = this.onLine;
    if (told) this.onLine = up;
    if (up) this.onLine = true;
    if (was !== this.onLine) for (const t of this.tabs) t.fire(this.onLine ? "online" : "offline");
  }
}

/** The app, open in one tab. */
export class Tab {
  alive = true;
  visible = true;
  timers = new Map();
  nextTimer = 1;
  /** @type {Map<string, Set<Function>>} */ heard = new Map();
  /** @type {(() => void)[]} */ frames = [];
  constructor(phone) {
    this.phone = phone;
    const w = phone.world;
    const tab = this;
    const listen = (e, f, o) => {
      if (!this.heard.has(e)) this.heard.set(e, new Set());
      /** @type {any} */ (f).once = o?.once;
      this.heard.get(e)?.add(f);
    };
    const timer = (f, ms = 0, again = false) => {
      const id = this.nextTimer++;
      const go = () => {
        if (again) this.timers.set(id, this.later(ms, go));
        else this.timers.delete(id);
        f();
      };
      this.timers.set(id, this.later(ms, go));
      return id;
    };
    const clearTimer = (id) => {
      const e = this.timers.get(id);
      if (e) e.off = true;
      this.timers.delete(id);
    };
    class Clock extends Date {
      constructor(...a) {
        super(.../** @type {[any]} */ (a.length ? a : [Math.floor(w.now)]));
      }
      static now() {
        return Math.floor(w.now);
      }
    }
    const doc = {
      get visibilityState() {
        return tab.visible ? "visible" : "hidden";
      },
      title: "",
      documentElement: { lang: "", dir: "", dataset: {} },
      querySelector: () => null,
      addEventListener: listen,
      removeEventListener: (e, f) => this.heard.get(e)?.delete(f),
    };
    const locks = {
      request: (name, fn) =>
        new Promise((yes, no) => {
          if (!phone.locks.has(name)) phone.locks.set(name, []);
          const line = phone.locks.get(name);
          const mine = {
            tab,
            run: () =>
              tab.later(w.some(0, 2), async () => {
                try {
                  yes(await fn());
                } catch (e) {
                  no(e);
                } finally {
                  if (line[0] === mine) {
                    line.shift();
                    line[0]?.run();
                  }
                }
              }),
          };
          line.push(mine);
          if (line[0] === mine) mine.run();
        }),
      query: async () => ({ held: [...phone.locks].filter(([, line]) => line.length).map(([name]) => ({ name })) }),
    };
    const shelf = new Proxy(
      {},
      {
        ownKeys: () => [...phone.shelf.keys()],
        getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
        get: (_, k) =>
          ({
            setItem: (n, v) => {
              if (phone.shelfFull) throw new Error("QuotaExceededError");
              phone.shelf.set(n, String(v));
            },
            getItem: (n) => phone.shelf.get(n) ?? null,
            removeItem: (n) => phone.shelf.delete(n),
          })[/** @type {string} */ (k)],
      },
    );
    class Channel {
      constructor(name) {
        this.name = name;
        (tab.channels ??= []).push(this);
      }
      at = 0;
      onmessage = /** @type {any} */ (null);
      postMessage(data) {
        data = clone(data);
        for (const t of phone.tabs)
          if (t !== tab)
            for (const c of t.channels || [])
              if (c.name === this.name) {
                c.at = Math.max(c.at + 0.001, w.now + w.some(0, 1));
                t.later(c.at - w.now, () => c.onmessage?.({ data }));
              }
      }
    }
    /** @type {any} */ const g = {
      document: doc,
      navigator: {
        get onLine() {
          return phone.onLine;
        },
        locks,
        storage: { persist: async () => true },
      },
      location: { protocol: "https:", host: "trips.example", pathname: "/sample/", search: "", hash: "", reload() {} },
      history: { state: null, replaceState() {} },
      localStorage: shelf,
      sessionStorage: { getItem: () => null, setItem() {} },
      indexedDB: {
        deleteDatabase: (n) => {
          const q = /** @type {any} */ ({});
          this.later(1, () => {
            phone.disks.delete(n);
            q.onsuccess?.();
          });
          return q;
        },
      },
      caches: { delete: async () => true },
      fetch: (url, init) => this.fetch(url, init),
      WebSocket: socketOf(this),
      BroadcastChannel: Channel,
      AbortSignal: { timeout: (ms) => ({ ms }) },
      setTimeout: (f, ms) => timer(f, ms),
      clearTimeout: clearTimer,
      setInterval: (f, ms) => timer(f, ms, true),
      clearInterval: clearTimer,
      requestAnimationFrame: (f) => {
        this.visible ? this.later(16, f) : this.frames.push(f);
        return 1;
      },
      addEventListener: listen,
      removeEventListener: (e, f) => this.heard.get(e)?.delete(f),
      dispatchEvent: (e) => this.fire(e.type),
      Date: Clock,
      crypto: {
        randomUUID: () =>
          `${"xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g, () => Math.floor(w.random() * 16).toString(16))}`,
      },
      __idb: this.idb(),
    };
    g.window = g.globalThis = g;
    this.app = app(...BROWSER.map((k) => g[k]));
    this.app.HERE.id = "sample";
    this.app.HERE.slug = "sample";
    const lang = phone.shelf.get("tm.sample.lang"); // as web/src/main.tsx does it
    (lang ? this.app.setLang(lang) : Promise.resolve()).then(() => this.app.start()).catch((e) => w.errors.push(e));
  }
  get state() {
    return this.app.useApp.getState();
  }
  place(id) {
    return this.state.places.get(id);
  }
  /** Later, if the tab is still open then. */
  later(ms, run) {
    return this.phone.world.after(ms, () => {
      if (this.alive) run();
    });
  }
  fire(type) {
    if (this.alive)
      for (const f of [...(this.heard.get(type) || [])]) {
        if (/** @type {any} */ (f).once) this.heard.get(type)?.delete(f);
        this.later(0, () => f({ type }));
      }
  }
  /** The tab comes to the front or goes behind. */
  show(on) {
    if (this.visible === on) return;
    this.visible = on;
    this.fire("visibilitychange");
    if (on) for (const f of this.frames.splice(0)) this.later(16, f);
  }
  /** Closed, or stopped by the phone, without a word. */
  close() {
    this.alive = false;
    this.phone.tabs = this.phone.tabs.filter((t) => t !== this);
    for (const s of [...this.phone.world.sockets]) if (s.tab === this) this.phone.world.sockets.delete(s);
    for (const [, line] of this.phone.locks) {
      const first = line[0];
      for (let i = line.length; i--;) if (line[i].tab === this) line.splice(i, 1);
      if (line[0] && line[0] !== first) line[0].run();
    }
  }
  /** One operation of a database after the other. What was asked for when the tab closed may still happen, or not. */
  idb() {
    const p = this.phone;
    const w = p.world;
    const ask = (db, writes, run) =>
      new Promise((yes, no) => {
        const at = Math.max(p.busy.get(db) || 0, w.now + w.some(0, 15));
        p.busy.set(db, at);
        w.after(at - w.now, () => {
          if (!this.alive && !(writes && w.random() < 0.5)) return;
          if (writes && p.full) {
            if (this.alive) no(new Error("QuotaExceededError"));
            return;
          }
          const r = run(p.disk(db));
          if (this.alive) yes(r);
        });
      });
    return {
      transaction: (db, fn) => {
        const all = [];
        fn({
          put: (v, k) => {
            v = clone(v);
            all.push((d) => d.set(k, v));
          },
          delete: (k) => all.push((d) => d.delete(k)),
        });
        return ask(db, true, (d) => {
          for (const f of all) f(d);
        });
      }, // all of it, or nothing
      get: (k, s) => ask(s.db, false, (d) => clone(d.get(k))),
      entries: (s) => ask(s.db, false, (d) => clone([...d])),
      set: (k, v, s) => {
        v = clone(v);
        return ask(s.db, true, (d) => void d.set(k, v));
      },
      del: (k, s) => ask(s.db, true, (d) => void d.delete(k)),
      clear: (s) => ask(s.db, true, (d) => d.clear()),
    };
  }
  fetch(url, init = {}) {
    const p = this.phone;
    const w = p.world;
    const method = init.method || "GET";
    const path = url.replace("/t/sample/api/", "");
    const wait = () => (w.random() < 0.05 ? w.some(1000, 9000) : w.some(5, 300)) * p.slow;
    if (!url.startsWith("/t/sample/api/")) return Promise.reject(new Error("no such file"));
    return new Promise((yes, no) => {
      let done = false;
      const end = (f, x) => {
        if (!done) {
          done = true;
          f(x);
        }
      };
      const lost = () => {
        if (!p.onLine || w.random() < 0.5) this.later(w.some(1, 500), () => end(no, new TypeError("Failed to fetch")));
      }; // else it hangs until its time is over
      if (init.signal?.ms) this.later(init.signal.ms, () => end(no, new Error("TimeoutError")));
      if (!p.reach) return lost();
      w.after(wait(), async () => {
        // on its way: closing the tab doesn't take it back
        if (!p.reach) return lost();
        const { status, body } = await w.answer(p, method, path, init);
        p.sent.push({ at: w.now, method, path, status });
        if (p.loseNext && method !== "GET") {
          p.loseNext--;
          return lost();
        }
        this.later(wait(), () => {
          if (!p.reach) return lost();
          end(yes, { ok: status >= 200 && status < 300, status, json: async () => clone(body) });
        });
      });
    });
  }
}

const socketOf = (tab) =>
  class Socket {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = 0;
    cut = false;
    tab = tab;
    at = 0;
    onopen = /** @type {any} */ (null);
    onmessage = /** @type {any} */ (null);
    onclose = /** @type {any} */ (null);
    onerror = /** @type {any} */ (null);
    constructor() {
      const p = tab.phone;
      const w = p.world;
      tab.later(w.some(5, 400), async () => {
        if (!p.reach) {
          if (!p.onLine) this.end();
          return;
        } // else it tries for a long time
        if (this.readyState) return;
        if (!p.who || p.broken || p.noLive || getMeta(w.db, "status") === "deleted") return this.end();
        this.readyState = 1;
        w.sockets.add(this);
        this.onopen?.();
        this.fromServer(w.hello(p));
      });
    }
    fromServer(m) {
      if (this.cut || !tab.phone.reach) {
        this.cut = true;
        return;
      }
      const w = tab.phone.world;
      const text = JSON.stringify(m);
      this.at = Math.max(this.at + 0.001, w.now + w.some(1, 200)); // in order
      tab.later(this.at - w.now, () => {
        if (this.cut) return;
        if (this.readyState === 1) this.onmessage?.({ data: text });
      });
    }
    send(text) {
      if (this.readyState === 1 && text === "ping" && !this.cut && tab.phone.reach)
        tab.later(tab.phone.world.some(5, 300), () => {
          if (this.readyState === 1 && !this.cut) this.onmessage?.({ data: "pong" });
        });
    }
    /** A browser says "closed" only when the other side has answered; over a dead line it waits for that a long time. */
    close() {
      if (this.readyState > 1) return;
      this.readyState = 2;
      tab.phone.world.sockets.delete(this);
      tab.later(this.cut ? 60_000 : 50, () => this.end());
    }
    end() {
      tab.phone.world.sockets.delete(this);
      if (this.readyState === 3) return;
      this.readyState = 3;
      if (tab.alive) this.onclose?.();
    }
  };
