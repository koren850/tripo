// Request budget: how many requests run a Function (each counts toward Cloudflare's free 100,000 a day) on one phone.
//   test/local.sh requests   (or BASE=… TOKENS_FILE=… node test/requests.mjs)
// A new phone that saves the whole trip for offline use, coming back to the app, and reopening it.
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
const BASE = process.env.BASE || "http://localhost:8788";
const tokens = JSON.parse(readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"));
const TOKEN = Object.keys(tokens).find((k) => tokens[k] === "Anna") || Object.keys(tokens)[0];
const until = async (page, fn, timeout) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await page.evaluate(fn).catch(() => false)) return true; await page.waitForTimeout(250); } return false; };
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };

// Served without a Function (static/_routes.json): free.
const STATIC = /^\/(assets\/|icon-[\w-]+\.png$|favicon[\w.-]*$|sw\.js$|precache\.json$)/;
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["Pixel 7"] });
let calls = [];
// What reached the server: requests answered from the phone's own copy (by the service worker) don't count.
ctx.on("requestfinished", async (r) => {
  const u = new URL(r.url());
  if (u.origin !== new URL(BASE).origin || STATIC.test(u.pathname)) return;
  if ((await r.response())?.fromServiceWorker()) return;
  const st = (await r.response())?.status();
  calls.push(`${r.serviceWorker() ? "sw " : ""}${r.method()} ${u.pathname}${st === 200 ? "" : ` (${st})`}`);
});
// Requests still on their way (the page's and the service worker's): quiet() waits until none has been for 3 s.
const open = new Set(); let lastDone = Date.now();
ctx.on("request", (r) => { open.add(r); });
for (const e of ["requestfinished", "requestfailed"]) ctx.on(e, (r) => { open.delete(r); lastDone = Date.now(); });
const quiet = async () => { await p.waitForTimeout(3000); const end = Date.now() + 60000; while ((open.size || Date.now() - lastDone < 3000) && Date.now() < end) await p.waitForTimeout(250); };
const p = await ctx.newPage();

// 1. A new phone: sign in, load, save the map and photos for offline use.
await p.goto(`${BASE}/join/${TOKEN}`);
await until(p, () => document.querySelectorAll("#scroll .card").length > 50, 30000);
await until(p, () => localStorage.getItem("pt.offline") === "1", 240000);
const files = await p.evaluate(async () => (await (await caches.open("pt-media-v2")).keys()).length);
const sw = calls.filter((c) => c.startsWith("sw ")), packs = sw.filter((c) => c === "sw POST /api/pack").length;
// The page itself shows what's on screen before offline mode is on (a first visit only); saving the rest is the
// service worker's job, in packs.
ok("new phone: whole trip saved for offline in packs", files > 50 && sw.length <= files / 10 + 5,
  `${files} files saved with ${sw.length} requests (${packs} packs); the first screen took ${calls.length - sw.length} more`);

// 2. Coming back to the app while the live connection is still up: nothing to fetch.
await p.waitForTimeout(5000); // let the start-up settle
calls = [];
for (let i = 0; i < 3; i++) {
  await p.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); });
  await p.waitForTimeout(300);
  await p.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); document.dispatchEvent(new Event("visibilitychange")); dispatchEvent(new Event("focus")); });
  await p.waitForTimeout(1500);
}
ok("back to the app 3 times (live connection up): no requests", calls.length === 0, calls.join(", "));

// 3. Reopening the app (twice: the first time also saves what the first screen showed before offline mode was on):
// the page and everything on screen come from the phone; one catch-up and the live connection.
await p.reload();
await until(p, () => document.querySelectorAll("#scroll .card").length > 50, 20000);
// The first screen's far-out tiles may still be on their way (a slow or busy computer): they are what gets saved now.
await quiet();
calls = [];
await p.reload();
await until(p, () => document.querySelectorAll("#scroll .card").length > 50, 20000);
await p.waitForTimeout(6000);
ok("reopen with nothing changed: everything from the phone (only the live connection)", calls.length === 0, calls.join(", ") || "no requests");
// Something changed meanwhile (on another phone): the live connection's hello makes this one catch up (one request).
const all = await (await ctx.request.get(`${BASE}/api/docs?since=0`)).json();
const before = all.docs.find((d) => d.col === "places" && !d.deleted && d.data?.name);
const edit = (notes) => ctx.request.patch(`${BASE}/api/doc/places/${encodeURIComponent(before.id)}`, { headers: { "content-type": "application/json", Origin: BASE }, data: { notes } });
await edit(`requests test ${Date.now()}`);
calls = [];
await p.reload();
await until(p, () => document.querySelectorAll("#scroll .card").length > 50, 20000);
await p.waitForTimeout(6000);
ok("reopen after a change elsewhere: one catch-up", calls.filter((c) => c.includes("/api/docs")).length === 1 && calls.length === 1, calls.join(", "));
await edit(before.data.notes ?? null); // put it back

await b.close();
console.log(fails ? `${fails} FAILED` : "requests: all good");
process.exit(fails ? 1 : 0);
