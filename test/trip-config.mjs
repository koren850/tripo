// Smoke test for any trip: the app takes its name, map area and media from the trip's database, and nothing is public.
// Light on requests (no offline download). Works on any trip's preview (or live site) with one person's link:
//   BASE=https://v2.<trip>.pages.dev TOKENS_FILE=.tokens-<trip>-preview.json node test/trip-config.mjs
// TOKENS_FILE: {"<link token>": "<name>"} (scripts/new-trip.mjs writes one); OWNER=<name> picks the person (default: the first).
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = process.env.BASE, T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE, "utf8"))).map(([k, v]) => [v, k]));
const WHO = process.env.OWNER || Object.keys(T)[0];
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const c = await b.newContext({ serviceWorkers: "block",  ...devices["iPhone 15"] }); const p = await c.newPage();
// count what this run costs on the free plan (app code files under /assets/ don't count: static/_routes.json)
let used = 3; c.on("request", (r) => { if (r.url().startsWith(BASE) && !new URL(r.url()).pathname.startsWith("/assets/")) used++; });
// signed out: nothing leaks
for (const u of ["/tiles/14/8848/5552.jpg", "/api/media", "/manifest.webmanifest"]) ok(`signed out: ${u} is private`, (await (await fetch(BASE + u)).status) === 401);
await p.goto(BASE + `/join/${T[WHO]}`); await p.waitForSelector("#scroll", { timeout: 30000 }); await p.waitForTimeout(2000);
const cfg = await p.evaluate(async () => {
  const m = await (await fetch("/manifest.webmanifest")).json(), md = await (await fetch("/api/media")).json();
  const docs = (await (await fetch("/api/docs?since=0&lang=en")).json()).docs;
  const c = docs.find((d) => d.col === "trip" && d.id === "config")?.data || {};
  return { m, md: Object.keys(md.media), c, places: docs.filter((d) => d.col === "places" && !d.deleted).length };
});
const title = cfg.c.title || "Trip map";
ok("home-screen name comes from the trip settings", cfg.m.name === title, JSON.stringify(cfg.m.name));
ok("page title comes from the trip settings", (await p.title()) === title, await p.title());
ok("the trip has its settings (title, city, map area)", !!(cfg.c.title && cfg.c.city && cfg.c.bounds), JSON.stringify({ title: cfg.c.title, city: cfg.c.city }));
const tiles = cfg.md.filter((u) => u.startsWith("/tiles/")), photos = cfg.md.filter((u) => u.startsWith("/_blob/"));
ok("offline list: map tiles of the trip area", cfg.c.offline ? tiles.length > 0 && tiles.length <= 1500 : tiles.length === 0, `${tiles.length}`);
ok("offline list: place photos (main photo and small version, plus small gallery photos)", photos.length <= 8 * cfg.places, `${photos.length} for ${cfg.places} places`);
if (tiles.length) {
const t1 = await p.evaluate(async (u) => { const r = await fetch(u); return [r.status, r.headers.get("content-type"), (await r.arrayBuffer()).byteLength]; }, tiles[0]);
ok("a stored tile is served from the database", t1[0] === 200 && t1[1] === "image/jpeg" && t1[2] > 30000, JSON.stringify(t1));
}
if (photos.length) {
const ph = await p.evaluate(async (u) => { const r = await fetch(u); return [r.status, r.headers.get("content-type")]; }, photos[0]);
ok("a photo is served from the database", ph[0] === 200 && /^image\//.test(ph[1]), JSON.stringify(ph));
}
ok("bad tile address → 404", (await p.evaluate(() => fetch("/tiles/99/1/1.jpg").then((r) => r.status))) === 404);
ok("no place still points at a bundled photo file", await p.evaluate(() => ![...document.querySelectorAll("#scroll .card img")].some((i) => /\/(photos|sm|thumbs)\//.test(i.src))));
const shown = await p.evaluate(() => [...document.querySelectorAll(".leaflet-tile")].filter((i) => i.complete && i.naturalWidth > 0).length);
ok("the map draws its tiles", shown > 3, `${shown}`);
// signed-in devices are checked again every 10 s on each server, so the refusal can take that long to reach all of them
const out = await p.evaluate(async () => { await fetch("/api/me", { method: "DELETE" }); let s = 0;
  for (let i = 0; i < 6 && s !== 401; i++) { if (i) await new Promise((r) => setTimeout(r, 2500)); s = (await fetch("/api/docs?since=999999999")).status; } return s; });
ok("the test signs its device out again", out === 401, String(out)); // leaves no device behind on a real trip
await b.close();
console.log(`(${used} Cloudflare requests)`);
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
