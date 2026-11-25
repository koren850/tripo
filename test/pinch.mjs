// Map gestures on a slow phone (4x slower CPU): pinch in, pinch out, drag. Measures smoothness (frame times and long
// tasks) and jumps: how far the spot under the fingers ends up from the fingers after a pinch, and the biggest move of
// the map in a single frame.   test/local.sh pinch   (or BASE=… TOKENS_FILE=… node test/pinch.mjs)
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
const BASE = process.env.BASE || "http://localhost:8788";
const tokens = JSON.parse(readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"));
const TOKEN = Object.keys(tokens).find((k) => tokens[k] === "Anna") || Object.keys(tokens)[0];
const until = async (page, fn, timeout) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await page.evaluate(fn).catch(() => false)) return true; await page.waitForTimeout(250); } return false; };
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };

const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
const p = await ctx.newPage();
p.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); fails++; });
await p.goto(`${BASE}/join/${TOKEN}`);
await until(p, () => document.querySelectorAll("#scroll .card").length > 50 && window.__map, 30000);
await p.evaluate(() => window.__map.setView([38.7115, -9.1393], 15, { animate: false }));
await p.waitForTimeout(4000); // tiles
const cdp = await ctx.newCDPSession(p);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });

// Recorder: every frame, the time and where a fixed spot of the map is on screen.
await p.evaluate(() => {
  const m = window.__map; window.__rec = { frames: [], long: [] };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__rec.long.push(e.duration); }).observe({ type: "longtask" });
  const pane = m.getPane("mapPane");
  const tick = (t) => {
    // The map's real on-screen position (its pane's transform, which includes zoom animations).
    const r = pane.getBoundingClientRect(), tr = getComputedStyle(m.getPane("tilePane").firstElementChild || pane).transform;
    window.__rec.frames.push({ t, x: r.left, y: r.top, z: m.getZoom() });
    if (window.__rec.on) requestAnimationFrame(tick);
  };
  window.__rec.on = true; requestAnimationFrame(tick);
});

const box = await p.locator("#map").boundingBox();
const fx = Math.round(box.x + box.width / 2), fy = Math.round(box.y + 220); // above the drawer
const drift = [];
const pinch = async (scale) => {
  const ll = await p.evaluate(([x, y]) => { const q = window.__map.containerPointToLatLng([x, y]); return [q.lat, q.lng]; }, [fx - box.x, fy - box.y]);
  await cdp.send("Input.synthesizePinchGesture", { x: fx, y: fy, scaleFactor: scale, relativeSpeed: 600, gestureSourceType: "touch" });
  await p.waitForTimeout(1500); // let any snap animation finish
  const pt = await p.evaluate((ll) => { const q = window.__map.latLngToContainerPoint(ll); return [q.x, q.y]; }, ll);
  drift.push(Math.round(Math.hypot(pt[0] - (fx - box.x), pt[1] - (fy - box.y))));
};
await pinch(2.2);
await pinch(0.45);
await pinch(1.6);
await cdp.send("Input.synthesizeScrollGesture", { x: fx, y: fy, xDistance: -220, yDistance: -160, speed: 900, gestureSourceType: "touch" });
await p.waitForTimeout(1500);
await cdp.send("Input.synthesizeScrollGesture", { x: fx, y: fy, xDistance: 260, yDistance: 120, speed: 900, gestureSourceType: "touch" });
await p.waitForTimeout(1500);

const rec = await p.evaluate(() => { window.__rec.on = false; return window.__rec; });
const gaps = rec.frames.slice(1).map((f, i) => f.t - rec.frames[i].t);
const sorted = [...gaps].sort((a, b) => a - b), p95 = sorted[Math.floor(sorted.length * 0.95)] || 0;
const slow = gaps.filter((g) => g > 50).length;
const moves = rec.frames.slice(1).map((f, i) => (f.z === rec.frames[i].z ? Math.hypot(f.x - rec.frames[i].x, f.y - rec.frames[i].y) : 0));
const blocking = rec.long.reduce((s, d) => s + Math.max(0, d - 50), 0);
const tiles = await p.evaluate(() => document.querySelectorAll(".leaflet-tile").length);
console.log(`frames ${gaps.length}, p95 ${Math.round(p95)} ms, ${slow} over 50 ms · long tasks ${rec.long.length}, blocking ${Math.round(blocking)} ms · tiles in page ${tiles}`);
ok("pinch keeps the spot under the fingers (no jump after letting go)", Math.max(...drift) <= 12, `drift ${drift.join(", ")} px`);
ok("no sudden jump while dragging", Math.max(...moves) < 150, `biggest move in one frame ${Math.round(Math.max(...moves))} px`);
ok("smooth on a slow phone: few frames over 50 ms", slow <= gaps.length * 0.1, `${slow} of ${gaps.length}`);
ok("main thread not blocked during gestures", blocking < 400, `${Math.round(blocking)} ms`);
ok("tiles kept in the page stay modest (phone memory)", tiles <= 40, `${tiles}`);
await b.close();
console.log(fails ? `${fails} FAILED` : "pinch: all good");
process.exit(fails ? 1 : 0);
