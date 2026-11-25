// Proves cached photos can't get stuck: pretend one cached photo is an old version, ask the service worker to sync,
// and check that exactly that file is downloaded again. Usage: BASE=<url> TOKENS_FILE=<file> node test/cache-refresh.mjs
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), tok = Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).find(([, v]) => v === "Anna")[0];
const b = await chromium.launch(); const ctx = await b.newContext({ ...devices["Pixel 7"], bypassCSP: true }); const pg = await ctx.newPage();
await pg.goto(`${BASE}/join/${tok}`);
await pg.waitForFunction(() => localStorage.getItem("pt.offline") === "1", null, { timeout: 240000 });
const res = await pg.evaluate(async () => {
  const c = await caches.open("pt-media-v2"), idx = await (await c.match("/__media-index")).json();
  const url = Object.keys(idx).find((u) => u.startsWith("/photos/"));
  idx[url] = "stale-old-hash"; await c.put(url, new Response("old photo bytes")); await c.put("/__media-index", new Response(JSON.stringify(idx)));
  const got = new Promise((r) => navigator.serviceWorker.addEventListener("message", (e) => e.data?.final && r(e.data)));
  navigator.serviceWorker.controller.postMessage({ type: "sync-media" });
  const d = await got;
  const body = await (await c.match(url)).blob();
  return { url, refetched: d.fetched, isRealImage: body.type.startsWith("image/") && body.size > 1000 };
});
console.log(res.refetched === 1 && res.isRealImage ? `  ✓ changed photo re-downloaded (${res.url}), nothing else` : `  ✗ ${JSON.stringify(res)}`);
await b.close();
