// "Where am I" button, with a faked phone GPS, on the sample trip (Lisbon).
//   test/local.sh locate    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/locate.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const until = async (p, fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(200); } return false; };
const SQUARE = { latitude: 38.71390, longitude: -9.13940, accuracy: 15 }, RIVERSIDE = { latitude: 38.70760, longitude: -9.13650, accuracy: 25 }; // both inside the sample trip (Lisbon)
const FAR_AWAY = { latitude: 51.5074, longitude: -0.1278, accuracy: 20 }; // London
const open = async (geo, perms = ["geolocation"]) => {
  const c = await b.newContext({ serviceWorkers: "block",  ...devices["iPhone 15"], geolocation: geo, permissions: perms });
  const p = await c.newPage(); const sent = [];
  p.on("request", (r) => { const d = r.postData() || ""; if (/38\.713|9\.139|9\.136/.test(d + r.url())) sent.push(r.url()); });
  await p.goto(BASE + `/join/${T.Anna}`); await until(p, () => document.querySelectorAll("#scroll .card").length > 100, undefined, 30000);
  await p.waitForTimeout(1500); // let the map finish its first zoom to all places
  return { c, p, sent };
};
const tap = (p) => p.evaluate(() => document.querySelector("#locBtn").click());
const toast = (p) => p.evaluate(() => document.querySelector("#toast")?.textContent || "");
const centre = (p) => p.evaluate(() => window.__mapCenter);

// 1. In the trip area
let { c, p, sent } = await open(SQUARE);
ok("button is there and off", await p.evaluate(() => document.querySelector("#locBtn")?.getAttribute("aria-pressed") === "false"));
ok("no blue dot before tapping", !(await p.evaluate(() => !!document.querySelector("#meDot"))));
await tap(p);
ok("tap shows the blue dot", await until(p, () => !!document.querySelector("#meDot")));
ok("button turns on", await until(p, () => document.querySelector("#locBtn").classList.contains("on")));
await p.waitForTimeout(700);
let ce = await centre(p);
const near = (a, b, m) => Math.hypot((a.lat - b.latitude) * 111000, (a.lng - b.longitude) * 71000) < m;
// the map centres the dot above the drawer, so the map centre is a little south of me; within ~600 m
ok("map moves to where I am (the square)", near(ce, SQUARE, 400), `${ce.lat.toFixed(4)},${ce.lng.toFixed(4)}`);
ok("the dot is in the middle of the screen", await p.evaluate(() => { const d = document.querySelector("#meDot").getBoundingClientRect(); return Math.abs(d.x + d.width / 2 - innerWidth / 2) < 30; }));
ok("accuracy ring is drawn", await p.evaluate(() => !!document.querySelector("path.mering")));
// walking: the phone reports a new position
await c.setGeolocation(RIVERSIDE); await p.waitForTimeout(1500);
ce = await centre(p);
ok("as I walk (to the riverside) the map follows me", near(ce, RIVERSIDE, 400) && await p.evaluate(() => { const d = document.querySelector("#meDot").getBoundingClientRect(); return Math.abs(d.x + d.width / 2 - innerWidth / 2) < 30; }), `${ce.lat.toFixed(4)},${ce.lng.toFixed(4)}`);
// drag the map away, tap → centres again
// a finger drag (real touch events, like a phone)
const cdp = await c.newCDPSession(p), touch = (type, x, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
await touch("touchStart", 200, 250); for (let i = 1; i <= 8; i++) { await touch("touchMove", 200 + i * 20, 250 + i * 15); await p.waitForTimeout(16); } await touch("touchEnd");
await p.waitForTimeout(500);
const dragged = await centre(p);
await c.setGeolocation({ ...RIVERSIDE, latitude: RIVERSIDE.latitude + 0.0003 }); await p.waitForTimeout(1200);
ok("after I move the map myself, it stops following", Math.abs((await centre(p)).lat - dragged.lat) < 1e-6);
await tap(p); await p.waitForTimeout(800);
ce = await centre(p);
ok("after moving the map, tapping centres on me again", near(ce, { ...RIVERSIDE, latitude: RIVERSIDE.latitude + 0.0003 }, 400));
ok("…and it stays on", await p.evaluate(() => document.querySelector("#locBtn").classList.contains("on")));
await tap(p); await p.waitForTimeout(300);
ok("tapping again while centred turns it off", await p.evaluate(() => !document.querySelector("#meDot") && document.querySelector("#locBtn").classList.contains("off")));
ok("says Location off", /Location off/.test(await toast(p)), await toast(p));
ok("my position was never sent to the server", sent.length === 0, sent.join(" "));
// remembered: turn on, reload → comes back by itself
await tap(p); await until(p, () => !!document.querySelector("#meDot"));
await p.reload(); await until(p, () => document.querySelectorAll("#scroll .card").length > 100, undefined, 30000);
ok("after reopening the app it is still on (no new prompt)", await until(p, () => !!document.querySelector("#meDot")));
await c.close();

// 2. Not there yet (far away)
({ c, p } = await open(FAR_AWAY));
await tap(p);
ok("outside the area: explains it works once you are there", await until(p, () => /once you’re in Lisbon\./.test(document.querySelector("#toast")?.textContent || "")), await toast(p));
ok("outside the area: no dot, button off", await p.evaluate(() => !document.querySelector("#meDot") && document.querySelector("#locBtn").classList.contains("off")));
await c.close();

// 3. Location permission refused
({ c, p } = await open(SQUARE, []));
await tap(p);
ok("blocked: tells how to allow it", await until(p, () => /blocked/.test(document.querySelector("#toast")?.textContent || "")), await toast(p));
ok("blocked: no dot", !(await p.evaluate(() => !!document.querySelector("#meDot"))));
await c.close();

// 4. Russian phone
({ c, p } = await open(FAR_AWAY));
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "ru" }) }));
await p.reload(); await until(p, () => document.documentElement.lang === "ru" && document.querySelectorAll("#scroll .card").length > 100, undefined, 30000);
await p.waitForTimeout(1000); // the map finishes its first zoom
await tap(p);
ok("message is translated (Russian)", await until(p, () => /на месте \(Лиссабон\)/.test(document.querySelector("#toast")?.textContent || "")), await toast(p));
ok("button label translated", /сейчас|меня/.test(await p.evaluate(() => document.querySelector("#locBtn").getAttribute("aria-label"))));
await p.evaluate(() => fetch("/api/me", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lang: "en" }) }));
await c.close();

await b.close();
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
