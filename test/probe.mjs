// TEMPORARY: how often does the form stay open after Back, and what happened then? (removed again after one run)
import { devices } from "playwright";
import { BASE, browser, done, emptyTrip, must, sleep } from "./helpers.mjs";
const end = Date.now() + 4 * 60_000;
let bad = 0, ran = 0, t;
for (let i = 0; Date.now() < end && bad < 5; i++) {
  if (i % 30 === 0) {
    t = await emptyTrip({ name: "Alpha", config: { city: "Lisbon", center: { lat: 38.71, lng: -9.14 }, bounds: [[38.6, -9.3], [38.8, -9]] } });
    for (const n of [1, 2, 3]) must(await t.api(t.owner, "PUT", `doc/places/a${n}`, { name: `p${n}`, cat: "food", lat: 38.71 + n / 1000, lng: -9.14 }));
  }
  const who = must(await t.api(t.owner, "POST", "people", { name: `P${i}`, role: "editor" }));
  const ctx = await browser.newContext({ ...devices["Pixel 7"], serviceWorkers: "block" });
  await ctx.route((u) => u.origin !== BASE, (r) => r.abort());
  const page = await ctx.newPage(), net = [], t0 = Date.now(), errors = [];
  page.on("framenavigated", (f) => net.push(`${Date.now() - t0} ${f.url().slice(-20)}`)); page.on("pageerror", (e) => errors.push(String(e.stack || e))); page.on("console", (m) => { if (m.type() !== "log") errors.push(m.text().slice(0, 200)); });
  await page.addInitScript(() => {
    const w = window; w.__l = []; const L = (x) => w.__l.push(Math.round(performance.now()) + " " + x);
    for (const k of ["back", "pushState", "replaceState"]) { const f = History.prototype[k]; History.prototype[k] = function (...a) { L(k + " st=" + JSON.stringify(history.state) + " n=" + history.length + " " + document.readyState); return f.apply(this, a); }; }
    addEventListener("popstate", () => L("pop " + JSON.stringify(history.state)), true); addEventListener("load", () => L("load"));
    let was = ""; const see = () => { const v = (s) => !!document.querySelector(s); const now = `f=${v("#f")} back=${v("#back")} card=${v(".card")}`; if (now !== was) { L(now); was = now; } };
    new MutationObserver(see).observe(document, { childList: true, subtree: true });
  });
  await page.goto(who.join); await page.locator("form button").click(); await page.locator('[data-id="a1"]').first().waitFor({ state: "attached" });
  await page.locator("#addBtn").evaluate((e) => e.click()); await page.locator("#f").waitFor(); await page.evaluate(() => { document.querySelector("#back")?.click(); });
  const gone = await page.locator("#f").waitFor({ state: "detached", timeout: 5000 }).then(() => true, () => false); ran++;
  if (!gone || i < 2) { if (!gone) bad++; console.log(i, gone ? "ok" : "STAYED", await page.evaluate(() => `${window.__l.join(", ")} | now st=${JSON.stringify(history.state)} n=${history.length} back=${!!document.querySelector("#back")} ${document.querySelector("#sheethead")?.innerText}`), net.join(" "), errors.join(" ; ").slice(0, 900));
    if (!gone) { await page.evaluate(() => document.querySelector("#back")?.click()); await sleep(1000); console.log("  a second Back:", await page.evaluate(() => `${!!document.querySelector("#f")} ${window.__l.slice(-4).join(", ")}`)); } }
  await ctx.close();
}
console.log(JSON.stringify({ ran, bad }));
await done();
