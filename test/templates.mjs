// Templates and the category editor (Admin → Categories): a trip starts from a template (nature, road trip, beach, ski,
// city) and the owner reshapes categories, icons, colours, sub-categories, quick filters and search ideas in the app.
// Restores the trip's settings at the end. Runs on the test copy.
//   test/local.sh templates    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/templates.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
import { tripCategories, checkTripConfig } from "../lib/shared.js";
import { PRESETS, presetConfig } from "../lib/presets.js";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };

// every template is a valid setting, and "none" means only its own categories (plus stays)
for (const k of Object.keys(PRESETS)) {
  const c = presetConfig(k), body = Object.fromEntries(Object.entries(c).filter(([, v]) => v !== null));
  ok(`template "${k}" passes the settings check`, checkTripConfig(body) === null, checkTripConfig(body) || "");
}
ok("a template's categories replace the built-in ones", Object.keys(tripCategories(presetConfig("nature"))).join() === "trail,peak,water,hut,nature,village,practical,stay");
ok("without a template: the built-in city categories", Object.keys(tripCategories({})).includes("food"));
ok("an emoji icon is allowed, markup is not", checkTripConfig({ categories: { x1: { name: "X", icon: "🦌" } } }) === null && checkTripConfig({ categories: { x1: { name: "X", icon: "<img>" } } }) !== null);

const b = await chromium.launch();
const until = async (p, fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(250); } return false; };
const open = async (path, dev = "Pixel 7") => { const c = await b.newContext({ serviceWorkers: "block", ...devices[dev] }); const p = await c.newPage(); await p.goto(BASE + path); await until(p, () => document.querySelectorAll("#scroll .card").length > 50); return { c, p }; };
const api = (p, path, body, method) => p.evaluate(async ([path, body, method]) => { const r = await fetch(path, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) }; }, [path, body, method]);
const click = (p, s) => p.evaluate((s) => document.querySelector(s).click(), s);
const chips = (p) => p.evaluate(() => [...document.querySelectorAll("#chips .chip")].map((c) => c.textContent.trim()));
const cfgNow = async (p) => (await api(p, "/api/docs?since=0")).j.docs.find((d) => d.col === "trip" && d.id === "config")?.data || {};

const A = await open(`/join/${T.Anna}`), B = await open(`/join/${T.Ben}`, "iPhone 15");
const before = await cfgNow(A.p);
try {
  await click(A.p, "#adminBtn"); await until(A.p, () => !!document.querySelector("#at-cats")); await click(A.p, "#at-cats");
  ok("Admin has a Categories tab listing the trip's categories", await until(A.p, () => document.querySelectorAll(".catrow").length >= 5));
  await A.p.evaluate(() => { document.querySelector(".cated details").open = true; });
  await A.p.evaluate(() => [...document.querySelectorAll(".tpl")].find((x) => x.textContent.includes("Nature")).click());
  ok("picking a template warns how many places don't fit it", await until(A.p, () => /places use a category/.test(document.querySelector(".cated .rollbox")?.textContent || "")));
  await click(A.p, "#tplApply");
  ok("applying it: the editor shows the template's categories", await until(A.p, () => document.querySelector(".catrow b")?.textContent === "Trails"));
  ok("…and every phone's category chips change live", await until(B.p, () => [...document.querySelectorAll("#chips .chip")].some((c) => c.textContent.includes("Trails"))), (await chips(B.p)).slice(0, 6).join(" | "));
  ok("places from categories it doesn't have still show (under the first)", (await B.p.evaluate(() => document.querySelectorAll("#scroll .card").length)) > 50);

  // edit: rename the first, give it an emoji icon and a colour, add a sub-category, add a category, a filter, save
  await A.p.evaluate(() => document.querySelector(".catrow .cattop").click());
  await until(A.p, () => !!document.querySelector(".catbody"));
  await A.p.fill(".catbody label input", "Walks");
  await A.p.fill(".catbody .emojiin", "🥾");
  await A.p.evaluate(() => { const i = document.querySelector(".catbody input[type=color]"); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set; set.call(i, "#112233"); i.dispatchEvent(new Event("input", { bubbles: true })); });
  await A.p.evaluate(() => [...document.querySelectorAll(".catbody .btn")].find((x) => x.textContent.includes("Sub-category")).click());
  await A.p.locator(".catbody .subrow input").last().fill("Night walks");
  await click(A.p, "#catAdd");
  await until(A.p, () => document.querySelectorAll(".catbody").length === 1 && document.querySelector(".catbody label input")?.value === "New category");
  await A.p.fill(".catbody label input", "Wild swimming");
  await click(A.p, "#catSave");
  const c1 = await until(A.p, async () => { const d = (await (await fetch("/api/docs?since=0")).json()).docs.find((x) => x.id === "config").data; return d.categories?.trail?.name === "Walks"; });
  const cfg = await cfgNow(A.p);
  ok("saved: renamed, emoji icon, colour, new sub-category", c1 && cfg.categories.trail.icon === "🥾" && cfg.categories.trail.color === "#112233" && cfg.categories.trail.subs.some((s) => s[1] === "Night walks"), JSON.stringify(cfg.categories?.trail).slice(0, 120));
  ok("saved: the new category, last", Object.values(cfg.categories).at(-1)?.name === "Wild swimming");
  ok("the other phone shows the new names", await until(B.p, () => [...document.querySelectorAll("#chips .chip")].some((c) => c.textContent.includes("Walks"))));
  
  // a bad setting from the API is refused with the reason
  const r = await api(A.p, "/api/doc/trip/config", { categories: { trail: { name: "X", icon: "<script>" } } }, "PATCH");
  ok("a bad icon is refused", r.status === 400 && /icon/.test(r.j?.message || ""));
  ok("editors can't change categories", (await api(B.p, "/api/doc/trip/config", { base: "none" }, "PATCH")).status === 403);
  // back to the city defaults
  await A.p.evaluate(() => { document.querySelector(".cated details").open = true; });
  await A.p.evaluate(() => [...document.querySelectorAll(".tpl")].find((x) => x.textContent.includes("City")).click());
  await click(A.p, "#tplApply");
  ok("the city template brings back the built-in categories", await until(B.p, () => [...document.querySelectorAll("#chips .chip")].some((c) => c.textContent.includes("Food"))));
} finally {
  // put the trip's settings back exactly
  const { updatedAt, updatedBy, ...orig } = before;
  await api(A.p, "/api/doc/trip/config", orig, "PUT");
  for (const x of [A, B]) await api(x.p, "/api/me", null, "DELETE").catch(() => {});
  await b.close();
}
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
