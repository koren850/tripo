// Phone performance: 4x slower CPU + slow 4G (1.6 Mbps, 150 ms). Cold start (nothing cached), warm start (cached),
// main-thread blocking during pinch-zoom, and JS heap. Usage:
//   BASE=<url> TOKENS_FILE=<file> node test/perf.mjs
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), tok = Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).find(([, v]) => v === "Anna")[0];
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"], bypassCSP: true });
const pg = await ctx.newPage();
const cdp = await ctx.newCDPSession(pg);
await pg.goto(`${BASE}/join/${tok}`); await pg.waitForFunction(() => document.querySelectorAll("#scroll .card").length > 100);
// log in first, then measure from a clean cache
await cdp.send("Network.clearBrowserCache");
const regs = await pg.evaluate(async () => { for (const r of await navigator.serviceWorker?.getRegistrations?.() || []) await r.unregister(); for (const k of await caches.keys()) await caches.delete(k); try { indexedDB.deleteDatabase("trip-map"); } catch {} ; localStorage.clear(); return true; });
await cdp.send("Network.enable");
await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 });
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
const load = async (label) => {
  const t0 = Date.now();
  await pg.goto(`${BASE}/`, { waitUntil: "commit" });
  await pg.waitForFunction(() => document.querySelectorAll("#scroll .card").length > 100, null, { timeout: 120000, polling: 100 });
  const ready = Date.now() - t0;
  const m = await pg.evaluate(() => { const p = performance.getEntriesByType("paint").find((x) => x.name === "first-contentful-paint"); const n = performance.getEntriesByType("navigation")[0]; return { fcp: Math.round(p?.startTime || 0), bytes: performance.getEntriesByType("resource").reduce((s, r) => s + (r.transferSize || 0), n?.transferSize || 0) }; });
  console.log(`${label}: list ready ${ready} ms · first paint ${m.fcp} ms · downloaded ${(m.bytes / 1024).toFixed(0)} KB`);
};
await load("cold start (nothing cached)");
await pg.waitForTimeout(4000);
await load("warm start (cached)");
// zoom jank
await pg.evaluate(() => { window.__lt = []; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt.push(e.duration); }).observe({ type: "longtask", buffered: false }); });
const box = await pg.locator("#map").boundingBox();
for (let i = 0; i < 4; i++) { await pg.mouse.move(box.x + box.width / 2, box.y + 200); await pg.mouse.wheel(0, i % 2 ? 300 : -300); await pg.waitForTimeout(700); }
const lt = await pg.evaluate(() => window.__lt);
const heap = await pg.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null);
console.log(`zooming: ${lt.length} long tasks, worst ${Math.round(Math.max(0, ...lt))} ms, total blocking ${Math.round(lt.reduce((s, d) => s + Math.max(0, d - 50), 0))} ms · JS heap ${heap} MB`);
await b.close();
