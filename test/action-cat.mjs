// The "Action & fun" category: filter chip, pin colour, name in every language. Runs on the test copy; cleans up.
//   test/local.sh action-cat    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/action-cat.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch(); const c = await b.newContext({ serviceWorkers: "block",  ...devices["iPhone 15"] }); const p = await c.newPage();
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await p.waitForTimeout(200); } return false; };
await p.goto(BASE + `/join/${T.Anna}`); await until(() => document.querySelectorAll("#scroll .card").length > 100, 30000);
const put = (body) => p.evaluate(async (b) => (await fetch("/api/doc/places/test-karting", { method: b ? "PUT" : "DELETE", headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined })).status, body);
await put({ name: "Test karting", cat: "action", lat: 38.78, lng: -9.13, tags: ["karting"], by: "claude" });
ok("an action place appears live", await until(() => !!document.querySelector('[data-id="test-karting"]')));
const chip = await p.evaluate(() => [...document.querySelectorAll(".chip")].map((x) => x.textContent).find((t) => /Action/.test(t)) || "");
ok("there is an “Action & fun” filter", /Action & fun/.test(chip), chip);
const card = await p.evaluate(() => document.querySelector('[data-id="test-karting"]').textContent);
ok("the card says Action & fun", /Action & fun/.test(card), card.slice(0, 60));
const dot = await p.evaluate(() => getComputedStyle(document.querySelector('[data-id="test-karting"] .cat i')).backgroundColor);
ok("it has its own red colour", dot === "rgb(224, 49, 49)", dot);
await p.evaluate(() => [...document.querySelectorAll(".chip")].find((x) => /Action/.test(x.textContent)).click()); await p.waitForTimeout(600);
ok("the filter shows only action places", await p.evaluate(async () => { const docs = (await (await fetch("/api/docs?since=0")).json()).docs; const cat = Object.fromEntries(docs.map((d) => [d.id, d.data?.cat])); const ids = [...document.querySelectorAll("#scroll .card")].map((x) => x.dataset.id); return ids.includes("test-karting") && ids.every((id) => cat[id] === "action"); }));
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "ru" }) }));
await p.reload(); await until(() => document.documentElement.lang === "ru" && document.querySelectorAll("#scroll .card").length > 0, 30000);
// (the saved English copy shows first; the Russian texts arrive with the catch-up)
ok("in Russian it’s “Экстрим и веселье”", await until(() => [...document.querySelectorAll(".chip")].some((x) => /Экстрим/.test(x.textContent))));
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }) }));
await put(null);
await b.close(); console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
