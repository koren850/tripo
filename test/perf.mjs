// A slow phone (4x slower CPU, 1.6 Mbps, 150 ms): first start, second start, zooming, memory. Prints numbers, checks
// nothing. By hand: test/local.sh perf
import { done, open, sampleTrip, savedPhotos, sleep, until } from "./helpers.mjs";

const D = await open(await sampleTrip(), "anna", { worker: true }), cdp = await D.ctx.newCDPSession(D.p), url = D.p.url();
await until(async () => await savedPhotos(D) >= 80, 120_000);
// signed in, but with nothing kept
await D.p.goto(new URL("/i18n-keys.json", url).href);
await D.p.evaluate(async () => { for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); localStorage.clear(); });
await cdp.send("Network.enable"); await cdp.send("Network.clearBrowserCache");
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
for (const start of ["first start (nothing kept)", "second start"]) {
  const t0 = Date.now();
  await D.p.goto(url, { waitUntil: "commit" }); await D.loaded(100, 120_000);
  const ready = Date.now() - t0, m = await D.p.evaluate(() => ({ paint: Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0), kb: Math.round(performance.getEntriesByType("resource").reduce((s, r) => s + (/** @type {any} */ (r).transferSize || 0), 0) / 1024) }));
  console.log(`${start}: list ready ${ready} ms · first paint ${m.paint} ms · ${m.kb} KB`);
  await until(async () => await savedPhotos(D) >= 80, 120_000);
}
await D.p.evaluate(() => { /** @type {any} */ (window).__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) /** @type {any} */ (window).__lt.push(e.duration); }).observe({ type: "longtask" }); });
const box = await D.p.locator("#map").boundingBox();
await D.p.mouse.move(box.x + box.width / 2, box.y + 200);
for (let i = 0; i < 4; i++) { await D.p.mouse.wheel(0, i % 2 ? 300 : -300); await sleep(700); }
const [long, heap] = await D.p.evaluate(() => [/** @type {any} */ (window).__lt, Math.round((/** @type {any} */ (performance).memory?.usedJSHeapSize || 0) / 1048576)]);
console.log(`zooming: ${long.length} long tasks, worst ${Math.round(Math.max(0, ...long))} ms, blocking ${Math.round(long.reduce((s, d) => s + Math.max(0, d - 50), 0))} ms · memory ${heap} MB`);
await done();
