// Smoke test for any trip, also a real one on Cloudflare: nothing is public, and the app takes its name, area and photos
// from the trip. It changes nothing, stays light on requests, and signs its device out at the end.
//   test/local.sh trip-config
//   BASE=https://<site> CODE_FILE=<file with an “add this phone” code> node test/trip-config.mjs
// The code (10 minutes, once) comes from the app of someone in the trip; the test signs in as that person.
import { readFileSync } from "node:fs";
import { BASE, device, done, mapDrawn, ok, open, sampleTrip, until } from "./helpers.mjs";

let D, used = 0;
const file = process.env.CODE_FILE, count = (d) => d.ctx.on("request", (r) => { if (r.url().startsWith(BASE) && /^\/(api|t|join|setup|mcp)(\/|$)/.test(new URL(r.url()).pathname)) used++; });
if (file) {
  D = await device({ model: "iPhone 15", who: "the smoke test" }); count(D);
  await D.p.goto(`${BASE}/i18n-keys.json`);
  const r = await D.p.evaluate(async (code) => { const x = await fetch("/api/code", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code }) }); return { status: x.status, ...await x.json() }; }, readFileSync(file, "utf8").trim());
  if (r.status !== 200) throw new Error(`the code was refused (${r.status} ${r.error}): make a new one`);
  D.trip = { id: r.id, slug: r.slug };
  await D.p.goto(`${BASE}/${r.slug}/`); await D.loaded(1);
} else { D = await open(await sampleTrip(), "ben", { model: "iPhone 15" }); count(D); }
const { id, slug } = D.trip, at = `/t/${id}`;

for (const u of [`${at}/api/docs`, `${at}/api/media`, `${at}/manifest.webmanifest`]) ok(`signed out: ${u.replace(id, "…")} is private`, (await fetch(BASE + u)).status === 401);
ok("signed out: the address doesn't say whether there is a trip", await (await fetch(`${BASE}/api/at/${slug}`)).text() === await (await fetch(`${BASE}/api/at/no-such-trip-here`)).text());
const { m, media, docs } = await D.p.evaluate(async (at) => { const j = async (u) => (await fetch(at + u)).json(); return { m: await j("/manifest.webmanifest"), media: (await j("/api/media")).media, docs: (await j("/api/docs")).docs }; }, at);
const c = docs.find((d) => d.col === "trip" && d.id === "config")?.data || {}, places = docs.filter((d) => d.col === "places" && !d.deleted);
ok("the trip has its settings (title, city, map area)", !!(c.title && c.city && c.bounds));
ok("page and installed app are called what the trip is called", (await D.p.title()) === c.title && m.name === c.title);
ok("the installed app opens the trip's page and keeps its id", m.start_url === `/${slug}/` && m.id === `${at}/`);
ok("the list shows the trip's places", (await D.cards()).length === places.filter((p) => p.data.cat !== "stay").length, `${(await D.cards()).length} of ${places.length}, stays apart`);
if (media.length) {
  const p = await D.p.evaluate(async (u) => { const r = await fetch(u); return [r.status, r.headers.get("content-type"), r.headers.get("cache-control")]; }, `${at}/api/blob/${media[0].id}`);
  ok("a photo is served as an image that phones may keep", p[0] === 200 && /^image\//.test(p[1]) && /immutable/.test(p[2]), p.join(" · "));
}
// Against a real site the map's services are stand-ins here too: the check is that the app asks for the map and draws it.
ok("the map is drawn", await mapDrawn(D, 60_000));
const out = await D.p.evaluate(async (at) => { await fetch(`${at}/api/me`, { method: "DELETE" }); return (await fetch(`${at}/api/docs`)).status; }, at);
ok("the test signs its device out again", out === 401 && await until(async () => !(await D.ctx.cookies()).some((x) => x.name.includes(id))), String(out));
console.log(`(${used} requests that ran the Worker)`);
await done();
