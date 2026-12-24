// A slow phone (4x slower CPU, 1.6 Mbps, 150 ms): starts, gestures, live changes, edits, memory. Prints numbers, checks
// nothing. By hand:
//   test/local.sh perf                 the sample trip (130 places)
//   PLACES=1000 test/local.sh perf     as many places, up to 810 of them with a photo of their own
// "work" is what the page's main thread really computed (thread time, times 4), so other programs on this computer hardly
// change it; "ms" on the clock does depend on them. A later start that takes seconds: the map of the page before was still
// being drawn, which the processor does here for lack of a graphics card (never seen in 16 starts without the drawn map).
import { done, open, sampleTrip, savedPhotos, sleep, until, waiting } from "./helpers.mjs";
import { manyPlaces } from "./fixtures/sample.mjs";

const SLOW = 4;
const more = Math.max(0, Number(process.env.PLACES || 0) - 130);
const photos = Math.min(810, more);
const t = await sampleTrip("Sample trip", manyPlaces(more, photos), photos);
const D = await open(t, "anna", { worker: true });
const { p } = D;
const url = p.url();
const total = await D.count("#scroll .card");
const cdp = await D.ctx.newCDPSession(p);
console.log(`${total} places in the list, ${40 + photos} photos`);
/** Until the phone keeps every photo's small version and nothing more comes. */
const settled = async () => {
  let had = -1;
  let same = 0;
  await until(async () => {
    const n = await savedPhotos(D);
    same = n === had && n > 0 ? same + 1 : 0;
    had = n;
    await sleep(1000);
    return same >= 5;
  }, 300_000);
  return had;
};
console.log(`${await settled()} photo files kept`);

// Every write to this phone's database, and how large.
await p.addInitScript(() => {
  const w = /** @type {any} */ (window);
  const put = IDBObjectStore.prototype.put;
  w.__puts = [];
  IDBObjectStore.prototype.put = function (/** @type {any} */ v, /** @type {any} */ k) {
    if (w.__count)
      w.__puts.push([
        this.transaction.db.name.replace(/^tm-(edits-)?.*/, (_, e) => (e ? "edits" : "copy")),
        String(k),
        JSON.stringify(v).length,
      ]);
    return put.call(this, v, k);
  };
  w.__lt = [];
  new PerformanceObserver((l) => {
    for (const e of l.getEntries()) w.__lt.push(e.duration);
  }).observe({ type: "longtask", buffered: true });
});
await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
const metrics = async () =>
  Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((m) => [m.name, m.value]));
const ms = (s) => Math.round(s * 1000 * SLOW);
/** What the main thread does during fn. */
async function work(name, fn, per = 1) {
  await p.evaluate(() => {
    /** @type {any} */ (window).__lt = [];
  });
  const a = await metrics();
  const t0 = Date.now();
  const info = await fn();
  const clock = Date.now() - t0;
  const b = await metrics();
  const of = (k) => ms((b[k] - a[k]) / per);
  const long = await p.evaluate(() => /** @type {any} */ (window).__lt);
  console.log(
    `${name}${per > 1 ? ` (each of ${per})` : ""}: work ${of("TaskDuration")} ms (script ${of("ScriptDuration")}, style ${of("RecalcStyleDuration")}, layout ${of("LayoutDuration")}) · ${clock} ms on the clock · longest task ${Math.round(Math.max(0, ...long))} ms${info ? ` · ${info}` : ""}`,
  );
}
/** Writes to the phone's database during fn. */
async function writes(fn) {
  await p.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__puts = [];
    w.__count = true;
  });
  await fn();
  const puts = await p.evaluate(() => {
    const w = /** @type {any} */ (window);
    w.__count = false;
    return w.__puts;
  });
  const of = (db) => puts.filter((x) => x[0] === db);
  const kb = (l) => Math.round(l.reduce((n, x) => n + x[2], 0) / 1024);
  return `phone's database: copy ${of("copy").length} writes, ${kb(of("copy"))} KB; edits ${of("edits").length} writes, ${kb(of("edits"))} KB`;
}

/* ---------- starts ---------- */
await p.goto(new URL("/i18n-keys.json", url).href); // signed in, but with nothing kept
await p.evaluate(async () => {
  for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
  for (const k of await caches.keys()) await caches.delete(k);
  for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name);
  localStorage.clear();
});
await cdp.send("Network.enable");
await cdp.send("Network.clearBrowserCache");
await cdp.send("Network.emulateNetworkConditions", {
  offline: false,
  latency: 150,
  downloadThroughput: 1.6e6 / 8,
  uploadThroughput: 750e3 / 8,
});
await cdp.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
// Bytes over the network, those of the service worker too.
let got = 0;
const site = new URL(url).origin;
D.ctx.on("requestfinished", async (r) => {
  if (!r.url().startsWith(site) || (await r.response().catch(() => null))?.fromServiceWorker()) return;
  const z = await r.sizes().catch(() => null);
  if (z) got += z.responseBodySize + z.responseHeadersSize;
});
for (const start of ["first start (nothing kept)", "second start", "third start", "fourth start", "fifth start"]) {
  const t0 = Date.now();
  let ready = 0;
  await p.goto(url, { waitUntil: "commit" });
  await D.loaded(total, 180_000);
  ready = Date.now() - t0;
  const m = await p.evaluate(() => {
    const all = /** @type {any[]} */ (performance.getEntriesByType("resource"));
    const kb = (l) => Math.round(l.reduce((s, r) => s + (r.transferSize || 0), 0) / 1024);
    const n = /** @type {any} */ (performance.getEntriesByType("navigation")[0]);
    return {
      page: Math.round(n.responseEnd),
      sw: Math.round(n.workerStart),
      ready: Math.round(n.domContentLoadedEventStart),
      paint: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0),
      kb: kb(all),
      last: Math.round(
        Math.max(
          0,
          ...all
            .filter((r) => /\.js$/.test(r.name) && r.startTime < n.domContentLoadedEventStart)
            .map((r) => r.responseEnd),
        ),
      ),
      code: kb(all.filter((r) => /\.m?js$/.test(r.name))),
      docs: kb(all.filter((r) => /\/docs\?/.test(r.name))),
      long: /** @type {any} */ (window).__lt,
    };
  });
  const w = await metrics();
  console.log(
    `${start}: list ready ${ready} ms · worker asked ${m.sw}, page there ${m.page}, its code there ${m.last}, run ${m.ready}, first paint ${m.paint} ms · ${m.kb} KB (code ${m.code}, places ${m.docs}) · work ${ms(w.TaskDuration)} ms (script ${ms(w.ScriptDuration)}, style ${ms(w.RecalcStyleDuration)}, layout ${ms(w.LayoutDuration)}) · longest task ${Math.round(Math.max(0, ...m.long))} ms`,
  );
  if (start.startsWith("first")) {
    await until(() => p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.active), 120_000);
    const down = got;
    await sleep(1000);
    console.log(
      `  the whole visit, until the app is kept for offline use: ${Math.round((Date.now() - t0) / 1000)} s, ${Math.round(down / 1024)} KB (without the map's tiles)`,
    );
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 0,
      downloadThroughput: -1,
      uploadThroughput: -1,
    });
    await settled();
    await cdp.send("Network.emulateNetworkConditions", {
      offline: false,
      latency: 150,
      downloadThroughput: 1.6e6 / 8,
      uploadThroughput: 750e3 / 8,
    });
  }
  await D.live();
  await sleep(3000);
}

/* ---------- gestures: without the drawn map, which has no graphics card here and says nothing about phones (see pinch.mjs) ---------- */
await p.addInitScript(() => {
  const get = HTMLCanvasElement.prototype.getContext;
  /** @type {any} */ (HTMLCanvasElement.prototype).getContext = function (
    /** @type {any} */ kind,
    /** @type {any} */ ...a
  ) {
    return /^webgl/.test(kind) ? null : get.call(this, kind, ...a);
  };
});
await p.goto(url);
await D.loaded(total, 60_000);
await D.has(".nomap", 30_000);
await D.live();
await sleep(3000);
await D.click("#hintx").catch(() => {});
const frame = () => p.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(0))));
const touch = (type, pts) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) });
async function drag(x, y1, y2, steps = 30, dx = 0) {
  await touch("touchStart", [[x, y1]]);
  for (let i = 1; i <= steps; i++) {
    await touch("touchMove", [[x + (dx * i) / steps, y1 + ((y2 - y1) * i) / steps]]);
    await frame();
  }
  await touch("touchEnd", []);
  await sleep(500);
}
const top = async (sel) => (await p.locator(sel).first().boundingBox()).y + 8;
await work("drawer up and down, 60 moves", async () => {
  const y = await top("#sheethead");
  await drag(200, y, 120);
  await drag(200, await top("#sheethead"), y);
});
await work("map: panning, 60 moves", async () => {
  await drag(200, 200, 300, 30, 100);
  await drag(300, 300, 200, 30, -100);
});
await p.evaluate(() => {
  const m = /** @type {any} */ (window).__map;
  m.setZoom(14, { animate: false });
});
await sleep(1000);
await work("map: zooming, 4 steps", async () => {
  const box = await p.locator("#map").boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + 200);
  for (let i = 0; i < 4; i++) {
    await p.mouse.wheel(0, i % 2 ? 300 : -300);
    await sleep(700);
  }
});
await work("list: scrolling to its end in 40 steps", () =>
  p.evaluate(async () => {
    const s = document.getElementById("scroll");
    for (let i = 1; i <= 40; i++) {
      s.scrollTop = (s.scrollHeight * i) / 40;
      await new Promise((r) => requestAnimationFrame(r));
    }
    s.scrollTop = 0;
  }),
);
await D.click("#sOpen");
await D.has("#tq");
await work("search: 5 letters", async () => {
  await p.locator("#tq").pressSequentially("verde", { delay: 100 });
  await sleep(800);
});
await D.click("#tqx");
await D.loaded(total, 20_000);

/* ---------- changes ---------- */
const place = (i) => `sample-${(i % 100) + 1}`;
const change = (i) => t.api(t.owner, "PATCH", `doc/places/${place(i)}`, { notes: `change ${i}` });
await work(
  "a live change from another phone",
  async () =>
    writes(async () => {
      for (let i = 0; i < 10; i++) {
        const { body } = await change(i);
        await D.heard("places", place(i), body.version);
      }
      await sleep(1500);
    }),
  10,
);
await work(
  "a live change, 2 s apart",
  async () =>
    writes(async () => {
      for (let i = 0; i < 5; i++) {
        await change(100 + i);
        await sleep(2000);
      }
    }),
  5,
);
const doneBox = async (i) => {
  await D.openPlace(place(i));
  await D.click("#tWant");
  await D.toList();
};
const none = () => until(async () => !(await waiting(D)).length, 120_000);
await work("one own edit, sent at once", async () =>
  writes(async () => {
    await doneBox(1);
    await none();
    await sleep(1500);
  }),
);
await D.ctx.setOffline(true);
await cdp.send("Network.emulateNetworkConditions", {
  offline: true,
  latency: 0,
  downloadThroughput: -1,
  uploadThroughput: -1,
});
await work(
  "50 edits without a connection",
  async () =>
    writes(async () => {
      for (let i = 10; i < 60; i++) await doneBox(i);
      await sleep(1500);
    }),
  50,
);
console.log(`waiting: ${(await waiting(D)).length}`);
await cdp.send("Network.emulateNetworkConditions", {
  offline: false,
  latency: 150,
  downloadThroughput: 1.6e6 / 8,
  uploadThroughput: 750e3 / 8,
});
await work("sent when the connection is back", async () =>
  writes(async () => {
    await D.ctx.setOffline(false);
    await none();
    await sleep(1500);
  }),
);

/* ---------- memory ---------- */
const heap = async () => {
  await cdp.send("HeapProfiler.collectGarbage");
  await cdp.send("HeapProfiler.collectGarbage");
  const m = await metrics();
  return `${(m.JSHeapUsedSize / 1048576).toFixed(1)} MB, ${m.Nodes} nodes, ${m.JSEventListeners} listeners`;
};
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
console.log(`memory: ${await heap()}`);
for (let round = 0; round < 3; round++) {
  for (let i = 0; i < 90; i++) {
    await change(1000 + round * 90 + i);
    if (i % 10 === 0) {
      await D.openPlace(place(i));
      await D.toList();
    }
  }
  await sleep(round < 2 ? 25_000 : 2000); // the server takes 300 changes a minute from one phone
  console.log(`  after ${(round + 1) * 90} changes and ${(round + 1) * 9} places opened: ${await heap()}`);
}
await done();
