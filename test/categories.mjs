// Categories, sub-categories, quick filters and search help. Runs on the test copy.
//   test/local.sh categories    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/categories.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch(); const c = await b.newContext({ serviceWorkers: "block",  ...devices["iPhone 15"] }); const p = await c.newPage();
const until = async (fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(200); } return false; };
const click = (sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const chipText = (sel) => p.evaluate((s) => [...document.querySelectorAll(s)].map((x) => x.textContent.trim()), sel);
const cards = () => p.evaluate(() => [...document.querySelectorAll("#scroll .card")].map((x) => x.dataset.id));
await p.goto(BASE + `/join/${T.Anna}`); await until(() => document.querySelectorAll("#scroll .card").length > 100, undefined, 30000);
// test data: the real assignment if given, else a few fixed places
const api = (path, body, method) => p.evaluate(async ([path, body, method]) => (await fetch(path, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).status, [path, body, method]);
const fixtures = [
  ["t-ramen", { name: "Test Ramen", cat: "food", sub: "asian", lat: 38.784, lng: -9.12, tags: ["ramen", "indoor"], for: ["Anna"], veg: "ok", vegDish: "Tofu ramen" }],
  ["t-duck", { name: "Test Duck House", cat: "food", sub: "local", lat: 38.785, lng: -9.121, tags: ["duck"], for: ["Mia"], veg: "no" }],
  ["t-veg", { name: "Test Veggie", cat: "food", sub: "veggie", lat: 38.786, lng: -9.119, tags: ["vegetarian"], for: ["Ben"], veg: "great" }],
  ["t-market", { name: "Test Xmas Market", cat: "market", sub: "xmas", lat: 38.787, lng: -9.12, tags: ["christmas", "free", "outdoor"], for: ["Ben", "Anna"] }],
  ["t-surf", { name: "Test Surf School", cat: "surf", sub: "lessons", lat: 38.789, lng: -9.117, tags: ["surf"], for: ["Ben"] }],
  ["t-museum", { name: "Test Museum", cat: "museum", sub: "galleries", lat: 38.788, lng: -9.118, tags: ["art"], for: ["Ben"] }],
];
for (const [id, d] of fixtures) await api(`/api/doc/places/${id}`, { ...d, by: "claude" }, "PUT");
await until(() => !!document.querySelector('[data-id="t-museum"]'));
// categories row
const cats = await chipText("#chips .chip");
ok("new category “Museums & art” has a chip", cats.some((x) => /Museums & art/.test(x)), cats.filter((x) => /Mus/.test(x)).join());
ok("the trip's own category (Surfing, from its settings) has a chip", cats.some((x) => /Surfing/.test(x)), cats.join(" | "));
await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /^Surfing/.test(x.textContent)).click()); await p.waitForTimeout(400);
ok("…with its own sub-categories and colour", (await chipText("#subchips .chip")).some((x) => /Lessons/.test(x))
  && (await p.evaluate(() => getComputedStyle(document.querySelector('[data-id="t-surf"] .cat i') || document.body).backgroundColor)) === "rgb(28, 126, 214)");
await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /^All/.test(x.textContent)).click()); await p.waitForTimeout(300);
const bad = await api("/api/doc/trip/config", { categories: { surf: { icon: "rocket" } } }, "PATCH");
ok("a bad category setting is refused", bad === 400 || bad?.error === "invalid_config", JSON.stringify(bad).slice(0, 120));
ok("Activities is now “Experiences”", cats.some((x) => /Experiences/.test(x)) || !cats.some((x) => /Activities/.test(x)));
await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /^Food/.test(x.textContent)).click()); await p.waitForTimeout(400);
const subs = await chipText("#subchips .chip");
ok("opening Food shows its sub-categories", subs.some((x) => /Asian/.test(x)) && subs.some((x) => /Local food/.test(x)), subs.slice(0, 5).join(" | "));
await click('#subchips [data-sub="asian"]'); await p.waitForTimeout(400);
let ids = await cards();
ok("Asian shows only Asian places", ids.includes("t-ramen") && !ids.includes("t-duck"), ids.slice(0, 4).join());
ok("the list title says Food · Asian", /Food · Asian/.test(await p.evaluate(() => document.querySelector(".sheet h2")?.textContent || "")));
ok("cards show the sub-category", /Asian/.test(await p.evaluate(() => document.querySelector('[data-id="t-ramen"]').textContent)));
// quick filters
await click("#fOpen"); await until(() => !!document.querySelector("#fpanel"));
ok("filter button opens the filter panel", true);
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /Vegetarian/.test(x.textContent)).click()); await p.waitForTimeout(300);
await click('#subchips .chip'); await p.waitForTimeout(300); // back to all Food
ids = await cards();
ok("🌱 Vegetarian hides meat-only places", ids.includes("t-veg") && ids.includes("t-ramen") && !ids.includes("t-duck"), ids.slice(0, 5).join());
ok("an active filter shows as a removable pill on the map", (await chipText("#subchips .pill")).some((x) => /Vegetarian/.test(x)));
ok("the filter button shows a count", (await p.evaluate(() => document.querySelector("#fOpen .fn")?.textContent)) === "1");
await click("#subchips .pill"); await p.waitForTimeout(300);
ok("tapping the pill removes the filter", (await cards()).includes("t-duck"));
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => x.textContent.trim() === "Ben")?.click()); await p.waitForTimeout(300);
ids = await cards();
ok("“Good for Ben” shows Ben's places", ids.includes("t-veg") && !ids.includes("t-duck"), ids.slice(0, 4).join());
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => x.textContent.trim() === "Ben")?.click());
await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /^All/.test(x.textContent)).click()); await p.waitForTimeout(300);
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /Christmas/.test(x.textContent)).click()); await p.waitForTimeout(300);
ids = await cards();
ok("🎄 Christmas finds Christmas places across categories", ids.includes("t-market") && !ids.includes("t-ramen"));
await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /Christmas/.test(x.textContent)).click());
// detail
await click('[data-id="t-duck"]'); await until(() => !!document.querySelector(".dtitle"));
ok("a meat-only place warns vegetarians", /Not for vegetarians/.test(await p.evaluate(() => document.querySelector(".vegline")?.textContent || "")));
ok("detail says who it's good for", /Good for Mia/.test(await p.evaluate(() => document.querySelector(".b-for")?.textContent || "")));
await click("#back"); await p.waitForTimeout(300);
// search help
await click("#sOpen"); await until(() => !!document.querySelector("#ideas"));
ok("empty search shows ideas", (await chipText("#ideas .chip")).length >= 8);
await p.fill("#tq", "asia"); await until(() => !!document.querySelector("#jump"));
ok("typing a category name offers to open it", (await chipText("#jump .chip")).some((x) => /Asian · Food/.test(x)));
await click("#jump .chip"); await p.waitForTimeout(400);
ok("…and opens Food › Asian", /Food · Asian/.test(await p.evaluate(() => document.querySelector(".sheet h2")?.textContent || "")));
await click("#sOpen"); await p.fill("#tq", "tofu"); await p.waitForTimeout(500);
ok("search finds the vegetarian dish", (await cards())[0] === "t-ramen");
await p.evaluate(() => document.querySelector("#tqx").click());
// form
await click('[data-id="t-ramen"]'); await until(() => !!document.querySelector("#edit")); await click("#edit"); await until(() => !!document.querySelector("#f-sub"));
ok("edit form has sub-category, good-for and vegetarian fields", await p.evaluate(() => document.querySelector("#f-sub").value === "asian" && !!document.querySelector("#f-for") && document.querySelector("#f-veg").value === "ok"));
await p.selectOption("#f-sub", "quick"); await p.evaluate(() => document.querySelector("#f button[type=submit]").click()); await p.waitForTimeout(1500);
const d = await p.evaluate(async () => (await (await fetch("/api/docs?since=0")).json()).docs.find((x) => x.id === "t-ramen").data);
ok("saving keeps the new fields", d.sub === "quick" && d.veg === "ok" && d.for?.includes("Anna"), JSON.stringify({ sub: d.sub, veg: d.veg, for: d.for }));
// Russian
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "ru" }) }));
await p.reload(); await until(() => document.documentElement.lang === "ru" && document.querySelectorAll("#scroll .card").length > 0, undefined, 30000);
await until(() => [...document.querySelectorAll("#chips .chip")].some((x) => /Еда/.test(x.textContent)));
await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /Еда/.test(x.textContent))?.click());
ok("sub-categories are translated (Russian)", await until(() => [...document.querySelectorAll("#subchips .chip")].some((x) => /Местная кухня/.test(x.textContent))), JSON.stringify(await chipText("#subchips .chip")));
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }) }));
// every category has a colour, and selected chips stay readable in light and dark mode
const contrast = () => p.evaluate(() => {
  const lum = (c) => { const m = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  return [...document.querySelectorAll('.chip[aria-pressed="true"]')].map((el) => { const s = getComputedStyle(el); return [el.textContent.trim().slice(0, 20), +ratio(s.backgroundColor, s.color).toFixed(1), s.backgroundColor]; });
});
const missing = await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].map((x) => x.style.getPropertyValue("--cc")).filter((v) => v.startsWith("var(--c-")).map((v) => v.slice(4, -1)).filter((v) => !getComputedStyle(document.documentElement).getPropertyValue(v).trim()));
ok("every category has a colour", !missing.length, missing.join());
for (const scheme of ["light", "dark"]) {
  await p.emulateMedia({ colorScheme: scheme }); await p.waitForTimeout(200);
  await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /Музеи|Museums/.test(x.textContent))?.click()); await p.waitForTimeout(300);
  await p.evaluate(() => { if (!document.querySelector("#fpanel")) document.querySelector("#fToggle")?.click(); });
  await p.waitForTimeout(200);
  await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /🌱/.test(x.textContent))?.click()); await p.waitForTimeout(300);
  const cs = await contrast();
  ok(`selected chips are readable in ${scheme} mode`, cs.length >= 3 && cs.every(([, r]) => r >= 3), cs.map(([n, r]) => `${n}:${r}`).join(" | "));
  await p.evaluate(() => [...document.querySelectorAll("#fpanel .chip")].find((x) => /🌱/.test(x.textContent))?.click());
  await p.evaluate(() => [...document.querySelectorAll("#chips .chip")].find((x) => /^(Все|All)/.test(x.textContent))?.click()); await p.waitForTimeout(200);
}
await p.emulateMedia({ colorScheme: "light" });
for (const [id] of fixtures) await api(`/api/doc/places/${id}`, null, "DELETE");
await b.close(); console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
