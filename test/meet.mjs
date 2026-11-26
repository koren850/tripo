// "Meet here": a person shares a pin (from GPS or the map) with a note; the others see it live (toast, banner, map pin),
// can open it for directions; viewers can share too; only its owner or an admin removes it; bad input is refused.
//   test/local.sh meet    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/meet.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const until = async (p, fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(250); } return false; };
const LIS = { latitude: 38.7105, longitude: -9.1366 };
const open = async (path, dev = "Pixel 7") => { const c = await b.newContext({ serviceWorkers: "block", geolocation: LIS, permissions: ["geolocation"], ...devices[dev] }); const p = await c.newPage(); await p.goto(BASE + path); await until(p, () => document.querySelectorAll("#scroll .card").length > 100); return { c, p }; };
const api = (p, path, body, method) => p.evaluate(async ([path, body, method]) => { const r = await fetch(path, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) }; }, [path, body, method]);
const click = (p, s) => p.evaluate((s) => document.querySelector(s).click(), s);

const A = await open(`/join/${T.Anna}`), B = await open(`/join/${T.Ben}`, "iPhone 15");
await click(A.p, "#meetBtn"); await until(A.p, () => !!document.querySelector("#meetGps"));
await click(A.p, "#meetGps");
ok("“where I am now” sets the point from GPS", await until(A.p, () => !document.querySelector("#meetShare").disabled));
await A.p.fill("#meetNote", "by the tram stop"); await click(A.p, "#meetShare");
ok("shared: the sharer is back on the list with the banner", await until(A.p, () => document.querySelector(".meetbar")?.textContent.includes("tram stop")));
ok("the other phone gets a toast", await until(B.p, () => /shared where to meet/.test(document.querySelector("#toast")?.textContent || "")));
ok("…a banner on the list", await until(B.p, () => document.querySelector(".meetbar")?.textContent.includes("Anna")));
ok("…and a pin on the map with name and time", await until(B.p, () => /Anna · \d/.test(document.querySelector(".meetpin span")?.textContent || "")));
await click(B.p, ".meetbar .meetrow");
ok("opening it shows the note and directions", await until(B.p, () => document.querySelector(".meetnote")?.textContent.includes("tram stop") && /destination=38\.71/.test(document.querySelector(".meet-open a.btn")?.getAttribute("href") || "")));
const anna = (await api(A.p, "/api/people")).j.find((p) => p.name === "Anna");
ok("someone else can't remove it", (await api(B.p, `/api/meet?id=${anna.id}`, null, "DELETE")).status === 403);
ok("bad points are refused", (await api(B.p, "/api/meet", { lat: "x", lng: 1 })).status === 400 && (await api(B.p, "/api/meet", { lat: 95, lng: 1 })).status === 400);
// Ben picks a point on the map instead
await B.p.evaluate(() => document.querySelector("#back")?.click());
await click(B.p, "#meetBtn"); await until(B.p, () => !!document.querySelector("#meetPick")); await click(B.p, "#meetPick");
await B.p.waitForTimeout(400); const box = await B.p.locator(".leaflet-container").boundingBox();
await B.p.mouse.click(box.x + box.width / 2, box.y + box.height / 3);
ok("“pick on the map” sets the point", await until(B.p, () => !document.querySelector("#meetShare")?.disabled));
await click(B.p, "#meetShare");
ok("both pins show on the map", await until(A.p, () => document.querySelectorAll(".meetpin").length === 2));
ok("a new pin from the same person replaces their old one", (await api(A.p, "/api/meet", { lat: 38.712, lng: -9.14, hours: 1 })).status === 200 && await until(A.p, () => document.querySelectorAll(".meetpin").length === 2));
ok("it's in the activity", (await api(A.p, "/api/activity?limit=10")).j.some((e) => e.col === "meet"));
// remove: own, and an admin removes someone else's
ok("the owner of a pin removes it", (await api(B.p, "/api/meet", null, "DELETE")).status === 200);
ok("an admin can remove anyone's", (await api(A.p, `/api/meet?id=${anna.id}`, null, "DELETE")).status === 200);
ok("removed pins go from every phone", await until(B.p, () => !document.querySelector(".meetpin") && !document.querySelector(".meetbar")));
for (const x of [A, B]) await api(x.p, "/api/me", null, "DELETE").catch(() => {});
await b.close();
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
