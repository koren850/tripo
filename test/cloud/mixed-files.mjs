// A phone opens the site for the first time in the seconds of a deploy when Cloudflare still answers "/" with the old page
// and everything else with new files (test/cloud/rollout.mjs sees that happen). Later the app must start on it.
// On this computer only, with two builds and a small file server; no Worker, no trip:
//   node test/cloud/mixed-files.mjs <folder of an older build> <folder of a newer build>
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import { extname, join } from "node:path";
import { chromium } from "playwright";

const [OLD, NEW] = process.argv.slice(2);
if (![OLD, NEW].every((d) => d && existsSync(join(d, "index.html")))) { console.error("node test/cloud/mixed-files.mjs <older build> <newer build>"); process.exit(1); }
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2", ".ico": "image/x-icon" };
let mixed = true, fails = 0;
const ok = (name, yes) => { console.log(`${yes ? "  ✓" : "  ✗"} ${name}`); if (!yes) fails++; };
const server = http.createServer((req, res) => {
  const p = new URL(req.url || "/", "http://localhost").pathname;
  if (p.startsWith("/api/")) { const mine = p === "/api/me/trips"; res.writeHead(mine ? 200 : 401, { "content-type": "application/json" }).end(mine ? '{"trips":[]}' : '{"error":"unauthorized"}'); return; }
  const file = p !== "/" && [NEW, ...(mixed ? [OLD] : [])].map((d) => join(d, p)).find((f) => existsSync(f)); // (a file that isn't there: the page, as on Cloudflare)
  res.writeHead(200, { "content-type": file ? TYPES[extname(p)] || "application/octet-stream" : "text/html", "cache-control": "no-cache" }).end(readFileSync(file || join(mixed ? OLD : NEW, "index.html")));
});
await new Promise((r) => { server.listen(0, "127.0.0.1", () => r(0)); });
const base = `http://localhost:${/** @type {any} */ (server.address()).port}/`, browser = await chromium.launch();
const starts = async (page) => { await page.goto(base); return page.waitForSelector(".getin", { timeout: 10_000 }).then(() => true, () => false); };
const phone = await (await browser.newContext()).newPage();
ok("opened during the deploy: the app starts", await starts(phone));
// Either it installed (and then must be whole) or it refused the mixed files: both are fine, what counts is the next start.
await Promise.race([phone.evaluate(() => navigator.serviceWorker.ready.then(() => 1)), new Promise((r) => setTimeout(r, 5000))]);
mixed = false;
ok("afterwards: another phone's app starts", await starts(await (await browser.newContext()).newPage()));
for (const n of ["the next time", "and the time after"]) { ok(`afterwards, ${n}: this phone's app starts`, await starts(phone)); await phone.waitForTimeout(3000); }
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : "all passed");
process.exit(fails ? 1 : 0);
