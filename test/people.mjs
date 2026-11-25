// People and devices: only the owner manages access; new links work; signing a device out cuts it off at once;
// view-only people can't change anything; removing someone locks every device. Runs on the test copy.
//   test/local.sh people    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/people.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const until = async (p, fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(250); } return false; };
const open = async (path, dev = "Pixel 7") => { const c = await b.newContext({ serviceWorkers: "block",  ...devices[dev] }); const p = await c.newPage(); await p.goto(BASE + path); return { c, p }; };
const api = (p, path, body) => p.evaluate(async ([path, body]) => { const r = await fetch(path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) }; }, [path, body]);

const K = await open(`/join/${T.Anna}`); await until(K.p, () => document.querySelectorAll("#scroll .card").length > 100);
const Ty = await open(`/join/${T.Ben}`, "iPhone 15"); await until(Ty.p, () => document.querySelectorAll("#scroll .card").length > 100);

let r = await api(Ty.p, "/api/people", { name: "Sneaky", role: "editor" });
ok("only the owner can add people", r.status === 403);
r = await api(Ty.p, "/api/people");
ok("others don't see devices", Array.isArray(r.j) && r.j.every((p) => !("devices" in p)));
r = await api(K.p, "/api/people", { name: "Quiet" + Date.now().toString(36).slice(-4) });
ok("someone added without a role can only view", r.j?.person?.role === "viewer", r.j?.person?.role);
if (r.j?.person?.id) await api(K.p, `/api/people/${r.j.person.id}`, { action: "revoke" });

// owner adds Mom (view-only) through the screen
await K.p.evaluate(() => document.querySelector("#tripBtn2").click());
await until(K.p, () => document.querySelector("#peopleBtn")); await K.p.evaluate(() => document.querySelector("#peopleBtn").click());
await until(K.p, () => document.querySelector(".addperson input"));
const name = "TestMom" + Date.now().toString(36).slice(-4);
await K.p.fill(".addperson input", name); await K.p.selectOption(".addperson select", "viewer"); await K.p.click(".addperson button");
await until(K.p, () => document.querySelector(".linkbox code"));
const link = await K.p.textContent(".linkbox code");
ok("owner makes a link from the People screen", /\/join\/[A-Za-z0-9_-]{20,}$/.test(link), link.replace(/join\/.+/, "join/…"));

// Mom opens it on a phone
const M = await open(link.replace(BASE, ""), "iPhone 15");
ok("the new link signs Mom in", await until(M.p, () => document.querySelectorAll("#scroll .card").length > 100));
ok("view-only: no edit or add buttons", await M.p.evaluate(() => { document.querySelector("[data-id]").click(); return new Promise((r) => setTimeout(() => r(!document.querySelector("#addBtn") && !document.querySelector("#tDone") && !document.querySelector("#edit")), 600)); }));
r = await api(M.p, "/api/doc/places/pastelaria", undefined).catch(() => null);
const w = await M.p.evaluate(async () => (await fetch("/api/doc/places/pastelaria", { method: "PATCH", headers: { "content-type": "application/json" }, body: '{"fav":true}' })).status);
ok("view-only: the server refuses changes", w === 403, String(w));

// owner sees Mom's device online, then signs it out
await K.p.evaluate(() => document.querySelector("#back").click()); await K.p.waitForTimeout(300);
await K.p.evaluate(() => document.querySelector("#adminBtn").click()); // the owner's People live in Admin
await until(K.p, (n) => [...document.querySelectorAll(".prow")].some((x) => x.textContent.includes(n) && x.querySelector(".dot.on")), name);
const row = await K.p.evaluate((n) => [...document.querySelectorAll(".prow")].find((x) => x.textContent.includes(n))?.textContent, name);
ok("owner sees Mom's device, online, with its type", /iPhone/.test(row || "") && /online/.test(row || ""), (row || "").slice(0, 90));
await K.p.evaluate((n) => [...document.querySelectorAll(".prow")].find((x) => x.textContent.includes(n)).querySelector(".devs button").click(), name);
ok("signed-out phone is cut off immediately", await until(M.p, () => !!document.querySelector(".signedout"), undefined, 8000));
await M.p.waitForTimeout(11000); // login caches expire
const after = await M.p.evaluate(async () => (await fetch("/api/docs?since=0")).status);
ok("signed-out phone can't load data any more", after === 401, String(after));
const again = await open(link.replace(BASE, ""), "iPhone 15");
ok("the link still works for a new sign-in", await until(again.p, () => document.querySelectorAll("#scroll .card").length > 100));

// remove Mom: link and devices stop
const people = (await api(K.p, "/api/people")).j, mom = people.find((p) => p.name === name);
r = await api(K.p, `/api/people/${mom.id}`, { action: "revoke" });
ok("owner removes Mom", r.status === 200);
ok("her device is cut off", await until(again.p, () => !!document.querySelector(".signedout"), undefined, 8000));
const gone = await open(link.replace(BASE, ""));
ok("her link no longer works: it says expired and who to ask", /expired/i.test(await gone.p.content()) && (await gone.p.content()).includes("Anna"));
r = await api(K.p, "/api/activity?limit=5");
ok("access changes are in the history", r.j.some((e) => e.action === "revoke" && e.name === name) && r.j.some((e) => e.action === "signout"));
// owner can't remove themselves
const me = people.find((p) => p.role === "owner");
r = await api(K.p, `/api/people/${me.id}`, { action: "revoke" });
ok("owner can't remove themselves", r.status === 400);

console.log(fails ? `${fails} FAILED` : "ALL PASS");
await b.close(); process.exit(fails ? 1 : 0);
