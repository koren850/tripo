// Map gestures on a slow phone (4x slower CPU): pinch in, pinch out, drag. Measures smoothness (frame times and long
// tasks), jumps, and whether the pins stay on the map under them.   test/local.sh pinch
import { cpus, loadavg } from "node:os";
import { done, mapDrawn, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const K = await open(await sampleTrip()), { p } = K;
await K.until(() => !!/** @type {any} */ (window).__map);
await p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7115, -9.1393], 14, { animate: false }));
await mapDrawn(K, 60_000);
const cdp = await K.ctx.newCDPSession(p);
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
await p.evaluate(() => { // every frame: the time and where the map's pane is
  const w = /** @type {any} */ (window), m = w.__map, pane = m.getPane("mapPane");
  w.__rec = { frames: [], long: [], on: true };
  new PerformanceObserver((l) => { for (const e of l.getEntries()) w.__rec.long.push(e.duration); }).observe({ type: "longtask" });
  const tick = (t) => { const r = pane.getBoundingClientRect(); w.__rec.frames.push({ t, x: r.left, y: r.top, z: m.getZoom() }); if (w.__rec.on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
});
/** Until the map stands still. */
const still = async () => { let last = ""; await until(async () => { const now = await p.evaluate(() => { const m = /** @type {any} */ (window).__map; return JSON.stringify([m.getZoom(), m.getCenter(), m.getPane("mapPane").getBoundingClientRect().left]); }), same = now === last; last = now; if (!same) await sleep(250); return same; }); };
const box = await p.locator("#map").boundingBox(), fx = Math.round(box.x + box.width / 2), fy = Math.round(box.y + 220); // above the drawer
const drift = [];
for (const scaleFactor of [2.2, 0.45, 1.6]) {
  const at = [fx - box.x, fy - box.y], ll = await p.evaluate((q) => { const { lat, lng } = /** @type {any} */ (window).__map.containerPointToLatLng(q); return [lat, lng]; }, at);
  await cdp.send("Input.synthesizePinchGesture", { x: fx, y: fy, scaleFactor, relativeSpeed: 600, gestureSourceType: "touch" });
  await still();
  const now = await p.evaluate((l) => { const q = /** @type {any} */ (window).__map.latLngToContainerPoint(l); return [q.x, q.y]; }, ll);
  drift.push(Math.round(Math.hypot(now[0] - at[0], now[1] - at[1])));
}
for (const [xDistance, yDistance] of [[-220, -160], [260, 120]]) { await cdp.send("Input.synthesizeScrollGesture", { x: fx, y: fy, xDistance, yDistance, speed: 900, gestureSourceType: "touch" }); await still(); }

const rec = await p.evaluate(() => { const r = /** @type {any} */ (window).__rec; r.on = false; return r; });
const gaps = rec.frames.slice(1).map((f, i) => f.t - rec.frames[i].t), slow = gaps.filter((g) => g > 50).length;
const moves = rec.frames.slice(1).map((f, i) => (f.z === rec.frames[i].z ? Math.hypot(f.x - rec.frames[i].x, f.y - rec.frames[i].y) : 0));
const blocking = rec.long.reduce((s, d) => s + Math.max(0, d - 50), 0);
console.log(`frames ${gaps.length}, 95th percentile ${Math.round([...gaps].sort((a, b) => a - b)[Math.floor(gaps.length * 0.95)] || 0)} ms, ${slow} over 50 ms · long tasks ${rec.long.length}`);
ok("a pinch keeps the spot under the fingers (no jump after letting go)", Math.max(...drift) <= 12, `drift ${drift.join(", ")} px`);
// The finger moves 900 px a second: a frame that took longer may move further, never much more than the finger did.
const jump = Math.max(...moves.map((m, i) => m - 1.35 * gaps[i]));
ok("no sudden jump while dragging", jump < 100, `biggest move in one frame ${Math.round(Math.max(...moves))} px`);
// Speed says something about the app only while this computer has time to run it.
if (loadavg()[0] > cpus().length) console.log(`  – smoothness NOT CHECKED: this computer is too busy (load ${Math.round(loadavg()[0])} on ${cpus().length} cores). Run test/local.sh pinch again later`);
else {
  ok("smooth on a slow phone: few frames over 50 ms", slow <= gaps.length * 0.1, `${slow} of ${gaps.length}`);
  ok("the page isn't blocked during gestures", blocking < 400, `${Math.round(blocking)} ms`);
}
await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
// after a jump of more than a screen the pins are still there (W2B: Leaflet's canvas wiped them until the next move)
await p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7215, -9.1293], 15, { animate: false })); await still();
ok("after a jump of more than a screen the pins are drawn", await K.until(() => [...document.querySelectorAll("#map canvas:not(.maplibregl-canvas)")].some((c) => { const x = /** @type {any} */ (c), { data } = x.getContext("2d").getImageData(0, 0, x.width, x.height); for (let i = 3; i < data.length; i += 4) if (data[i]) return true; return false; })));
await done();
