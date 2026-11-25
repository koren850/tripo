// Stays (each person's own home) and languages. Runs on the test copy; cleans up after itself.
//   test/local.sh stays-lang    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/stays-lang.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const until = async (p, fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(250); } return false; };
const open = async (path, dev = "Pixel 7") => { const c = await b.newContext({ serviceWorkers: "block",  ...devices[dev] }); const p = await c.newPage(); await p.goto(BASE + path); await until(p, () => document.querySelectorAll("#scroll .card").length > 100, undefined, 30000); return { c, p }; };
const api = (p, path, body, method) => p.evaluate(async ([path, body, method]) => { const r = await fetch(path, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) }; }, [path, body, method]);
const click = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const text = (p, sel) => p.evaluate((s) => document.querySelector(s)?.textContent || "", sel);
const walkOf = (p, id) => p.evaluate((id) => document.querySelector(`[data-id="${id}"] .meta span:last-child`)?.textContent || "", id);

const K = await open(`/join/${T.Anna}`);
ok("stays are not in the list", !(await K.p.evaluate(() => !!document.querySelector('[data-id="our-flat"],[data-id="family-stay"]'))));
await click(K.p, "#homeBtn"); await until(K.p, () => document.querySelector(".dtitle"));
ok("home button opens my stay, called “Our Airbnb”", /Our Airbnb/.test(await text(K.p, ".dtitle")), await text(K.p, ".dtitle"));
ok("a stay has no wishlist/done buttons", await K.p.evaluate(() => !document.querySelector("#tDone") && !document.querySelector("#tMust")));
ok("it shows who stays there", /Anna and Ben/.test(await text(K.p, ".staybox")));
await click(K.p, "#back"); await K.p.waitForTimeout(300);
const kWalk = await walkOf(K.p, "pastelaria");

// Mom: Russian, staying at the family apartment
const name = "TestMom" + Date.now().toString(36).slice(-4);
const r = await api(K.p, "/api/people", { name, role: "editor", lang: "ru" });
await api(K.p, "/api/doc/places/family-stay", { guests: [name] }, "PATCH");
const M = await open(new URL(r.j.link).pathname, "iPhone 15");
ok("Mom's app opens in her language (Russian)", await until(M.p, () => document.documentElement.lang === "ru"));
await click(M.p, "#homeBtn"); await until(M.p, () => document.querySelector(".staybox"));
ok("Mom's home button opens her own stay", (await text(M.p, ".staybox")).includes(name));
ok("Mom's stay is the big house on her map", await M.p.evaluate(() => document.querySelectorAll(".home.mine").length === 1));
await click(M.p, "#back"); await M.p.waitForTimeout(300);
const mWalk = await walkOf(M.p, "pastelaria");
ok("distances are from each person's own stay", kWalk && mWalk && kWalk !== mWalk, `Anna: ${kWalk} · Mom: ${mWalk}`);
await M.p.evaluate(() => document.querySelector('[data-id="pastelaria"]').click()); await until(M.p, () => document.querySelector(".dtitle"));
const line = await M.p.evaluate(() => document.querySelector(".dtitle + .meta")?.textContent || "");
ok("the distance line names her own stay", line.includes("🏠") && /квартира/.test(line), line);
await click(M.p, "#back"); await M.p.waitForTimeout(300);
await click(K.p, '[data-id="pastelaria"]'); await until(K.p, () => document.querySelector(".dtitle"));
const kline = await K.p.evaluate(() => document.querySelector(".dtitle + .meta")?.textContent || "");
ok("Anna's line says from our Airbnb", /from our Airbnb/.test(kline), kline);
await click(K.p, "#back"); await K.p.waitForTimeout(300);
const label = await M.p.evaluate(() => document.querySelector(".home.fam")?.closest(".leaflet-marker-icon")?.getAttribute("title") || [...document.querySelectorAll(".leaflet-marker-icon")].map((x) => x.getAttribute("title")).join(" / "));
ok("others see the Airbnb as Anna and Ben's", /Anna/.test(label) && /Ben/.test(label), label);

// Editing in Russian saves a translation; the English stays
const before = (await api(K.p, "/api/doc/places/pastelaria")).j;
await M.p.evaluate(() => document.querySelector('[data-id="pastelaria"]').click()); await until(M.p, () => document.querySelector("#edit"));
await click(M.p, "#edit"); await until(M.p, () => document.querySelector("#f-about"));
await M.p.fill("#f-about", "Паштел-де-ната из печи."); await M.p.evaluate(() => document.querySelector("#f button[type=submit]").click());
await M.p.waitForTimeout(2500);
let d = (await api(K.p, "/api/docs?since=0")).j.docs.find((x) => x.id === "pastelaria").data;
ok("Russian edit is saved as the Russian translation", d.tr?.ru?.about === "Паштел-де-ната из печи." && d.about === (before?.about ?? d.about), d.tr?.ru?.about);
ok("Anna still sees English", !(await K.p.evaluate(() => document.querySelector('[data-id="pastelaria"] .line2')?.textContent.includes("Паштел"))));
// changing the English text drops the outdated translation
await api(K.p, "/api/doc/places/pastelaria", { about: d.about + " (test)" }, "PATCH");
d = (await api(K.p, "/api/docs?since=0")).j.docs.find((x) => x.id === "pastelaria").data;
ok("changing the English drops the outdated translation", !d.tr?.ru?.about);
await api(K.p, "/api/doc/places/pastelaria", { about: d.about.replace(" (test)", "") }, "PATCH");

// Anna switches language; it is saved to the person, so their other devices follow
await click(K.p, "#tripBtn2"); await until(K.p, () => document.querySelector(".langsel"));
await K.p.evaluate(() => [...document.querySelectorAll(".langsel button")].find((x) => x.textContent === "Slovenčina").click());
ok("language switch applies at once", await until(K.p, () => document.documentElement.lang === "sk"));
await K.p.waitForTimeout(1500);
ok("language is saved to the person", (await api(K.p, "/api/docs?since=999999999")).j.lang === "sk");
await K.p.evaluate(() => [...document.querySelectorAll(".langsel button")].find((x) => x.textContent === "English").click());
await K.p.waitForTimeout(1500);
ok("back to English", (await api(K.p, "/api/docs?since=999999999")).j.lang === "en");

// Locked page in the browser's language
const c2 = await b.newContext({ serviceWorkers: "block",  locale: "uk-UA" }); const lp = await c2.newPage(); await lp.goto(BASE + "/");
ok("private page in the visitor's language", (await lp.content()).includes("Ця мапа приватна"));

// cleanup
await api(K.p, "/api/doc/places/family-stay", { guests: [] }, "PATCH");
const ppl = (await api(K.p, "/api/people")).j; await api(K.p, `/api/people/${ppl.find((p) => p.name === name).id}`, { action: "revoke" });
console.log(fails ? `${fails} FAILED` : "ALL PASS");
await b.close(); process.exit(fails ? 1 : 0);
