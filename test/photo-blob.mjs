// Uploaded photos are served as images (not the app page).
//   test/local.sh photo-blob    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/photo-blob.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch(); const c = await b.newContext({ serviceWorkers: "block",  ...devices["iPhone 15"] }); const p = await c.newPage();
await p.goto(BASE + `/join/${T.Anna}`); await p.waitForFunction(() => document.querySelectorAll("#scroll .card").length > 100, null, { timeout: 30000 });
const jpg = fs.readFileSync(new URL("./fixtures/photo-s.jpg", import.meta.url)).toString("base64");
const r = await p.evaluate(async (b64) => {
  const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)), f = new FormData();
  f.append("full", new File([bytes], "x.jpg", { type: "image/jpeg" }));
  const up = await (await fetch("/api/upload", { method: "POST", body: f })).json();
  const check = async (u) => { const r = await fetch(u), t = r.headers.get("content-type"); const im = new Image(); im.src = u; let w = 0; try { await im.decode(); w = im.naturalWidth; } catch {} return { t, w }; };
  return { id: up.id, full: await check(`/_blob/${up.id}`), small: await check(`/_blob/${up.id}-s`), stat: await check(`/_blob/${"1".padStart(32, "a")}-s`) };
}, jpg);
ok("an uploaded photo is served as an image", /^image\//.test(r.full.t) && r.full.w > 0, JSON.stringify(r.full));
ok("its small version falls back to the photo", /^image\//.test(r.small.t) && r.small.w > 0, JSON.stringify(r.small));
ok("photos stored with the trip load (the sample trip's first photo)", /^image\//.test(r.stat.t) && r.stat.w > 0, JSON.stringify(r.stat));
// A gallery: the main photo plus more, swiped sideways on the place page; the form lists them.
const id = await p.evaluate(() => document.querySelector("#scroll .card").dataset.id);
const a = `asset:${r.id}`, st = `asset:${"1".padStart(32, "a")}`;
const g = await p.evaluate(async ([id, a, st]) => (await fetch(`/api/doc/places/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ img: st, imgs: [a, st, a] }) })).status, [id, a, st]);
await p.evaluate((id) => document.querySelector(`[data-id="${id}"]`).click(), id);
await p.waitForFunction(() => document.querySelectorAll(".gstrip img").length > 0, null, { timeout: 10000 }).catch(() => {});
const shown = await p.evaluate(() => ({ n: document.querySelectorAll(".gstrip img").length, dots: document.querySelectorAll(".gdots button").length }));
ok("a place with a gallery shows its photos to swipe, with dots (main first, no repeats)", g === 200 && shown.n === 2 && shown.dots === 2, JSON.stringify({ g, ...shown }));
await p.evaluate(() => document.querySelector("#edit")?.click());
await p.waitForFunction(() => !!document.querySelector("#f-gallery"), null, { timeout: 5000 }).catch(() => {});
ok("the edit form lists the gallery photos", (await p.evaluate(() => document.querySelectorAll("#f-gallery .galthumb").length)) === 3);
await p.evaluate(async (id) => fetch(`/api/doc/places/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ imgs: null }) }), id);
await b.close(); console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
