// Live-sync latency: phone A changes a field, phone B is listening on the WebSocket. Prints the breakdown.
//   BASE=<url> TOKENS_FILE=<file> node test/latency.mjs   (writes + undoes a test field on the test copy)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
const b = await chromium.launch();
const open = async (tok) => { const c = await b.newContext({ serviceWorkers: "block",  ...devices["Pixel 7"], bypassCSP: true }); const p = await c.newPage(); await p.goto(`${BASE}/join/${tok}`); await p.waitForFunction(() => document.querySelector(".livedot.on")); return p; };
const A = await open(T.Anna), B = await open(T.Ben);
await B.evaluate(() => { window.__got = []; const ws = new WebSocket(`wss://${location.host}/api/live`); ws.onmessage = (e) => { if (e.data !== "pong") window.__got.push([performance.timeOrigin + performance.now(), e.data.slice(0, 60)]); }; return new Promise((r) => (ws.onopen = r)); });
const res = [];
for (let i = 0; i < 6; i++) {
  const r = await A.evaluate(async (i) => { const t0 = performance.timeOrigin + performance.now(); const x = await fetch("/api/doc/places/pastelaria", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fav: i % 2 === 0 }) }); await x.json(); return { t0, t1: performance.timeOrigin + performance.now() }; }, i);
  await B.waitForTimeout(1500);
  const got = await B.evaluate(() => { const g = window.__got.filter(([, d]) => d.includes('"doc"')).pop(); window.__got = []; return g?.[0]; });
  res.push({ write: Math.round(r.t1 - r.t0), arrive: got ? Math.round(got - r.t0) : null });
}
console.table(res);
await A.evaluate(() => fetch("/api/doc/places/pastelaria", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ fav: false }) }));
await b.close();
