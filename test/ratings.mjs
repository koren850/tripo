// Star ratings, crowd levels, top-rated sort and the "Not crowded" filter. Runs on the test copy; cleans up.
//   test/local.sh ratings    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/ratings.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch(); const c = await b.newContext({ serviceWorkers: "block",  ...devices["iPhone 15"] }); const p = await c.newPage();
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn).catch(() => false)) return true; await p.waitForTimeout(200); } return false; };
const api = (path, body, method) => p.evaluate(async ([path, body, method]) => (await fetch(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).status, [path, body, method]);
const cards = () => p.evaluate(() => [...document.querySelectorAll("#scroll .card")].map((x) => x.dataset.id));
await p.goto(BASE + `/join/${T.Anna}`); await until(() => document.querySelectorAll("#scroll .card").length > 100, 30000);
await p.evaluate(() => localStorage.removeItem("sort"));
const F = [
  ["r-top", { name: "R Top Café", cat: "sweets", sub: "cakes", lat: 38.79, lng: -9.13, rating: 4.9, ratingCount: 2300, ratingSrc: "Google", crowd: "packed", crowdTimes: "Busiest 14–17; go at 9:00.", tr: { ru: { crowdTimes: "Больше всего людей 14–17; приходите в 9:00." } } }],
  ["r-mid", { name: "R Mid Café", cat: "sweets", sub: "cakes", lat: 38.7851, lng: -9.1191, rating: 4.2, ratingCount: 120, ratingSrc: "Tripadvisor", crowd: "quiet", crowdTimes: "Rarely busy." }],
];
for (const [id, d] of F) await api(`/api/doc/places/${id}`, { ...d, by: "claude" }, "PUT");
await until(() => !!document.querySelector('[data-id="r-top"]'));
const card = await p.evaluate(() => document.querySelector('[data-id="r-top"]').textContent);
ok("cards show the stars and crowd level", /★ 4\.9/.test(card) && /Packed/.test(card), card.slice(0, 80));
await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /^Cafés/.test(x.textContent)).click()); await p.waitForTimeout(400);
let ids = await cards();
ok("by default the nearer place comes first", ids.indexOf("r-mid") < ids.indexOf("r-top"));
await p.evaluate(() => document.querySelector("#sortBtn").click()); await p.waitForTimeout(400);
ids = await cards();
ok("“top rated first” puts 4.9 before 4.2", ids.indexOf("r-top") < ids.indexOf("r-mid"), ids.slice(0, 3).join());
ok("the order choice is remembered", await p.evaluate(() => localStorage.getItem("sort") === "rating"));
await p.evaluate(() => document.querySelector("#fOpen").click()); await until(() => !!document.querySelector("#fpanel"));
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /Not crowded/.test(x.textContent)).click()); await p.waitForTimeout(300);
ids = await cards();
ok("🤫 Not crowded hides packed places", ids.includes("r-mid") && !ids.includes("r-top"));
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /Not crowded/.test(x.textContent)).click());
await p.evaluate(() => document.querySelector('[data-id="r-top"]').click()); await until(() => !!document.querySelector("#rc"));
const rc = await p.evaluate(() => document.querySelector("#rc").textContent);
ok("the page shows rating, reviews and source", /4\.9/.test(rc) && /2\.3k reviews/.test(rc) && /Google/.test(rc), rc.slice(0, 90));
ok("…and how crowded, with the best time", /Packed/.test(rc) && /go at 9:00/.test(rc));
ok("4 crowd bars lit for “packed”", (await p.evaluate(() => document.querySelectorAll("#rc .crowdlvl i.on").length)) === 4);
await p.evaluate(() => document.querySelector("#sortNear")?.click() ?? null);
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "ru" }) }));
await p.reload(); await until(() => document.documentElement.lang === "ru" && document.querySelectorAll("#scroll .card").length > 0, 30000);
await p.evaluate(() => document.querySelector('[data-id="r-top"]').click()); await until(() => !!document.querySelector("#rc"));
ok("crowd times are translated (Russian)", await until(() => /приходите в 9:00/.test(document.querySelector("#rc")?.textContent || "")), await p.evaluate(() => document.querySelector("#rc")?.textContent.slice(-60)));
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }) }));
await p.evaluate(() => localStorage.removeItem("sort"));
for (const [id] of F) await api(`/api/doc/places/${id}`, null, "DELETE");
await b.close(); console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
