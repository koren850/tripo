// Smoke test for any trip, also a real one on Cloudflare: nothing is public, and the app takes its name, area and photos
// from the trip. It changes nothing, stays light on requests, and signs its device out at the end.
//   test/local.sh trip-config
//   BASE=https://<site> CODE_FILE=<file with an “add this phone” code> node test/trip-config.mjs
// The code (10 minutes, once) comes from the app of someone in the trip; the test signs in as that person.
import { readFileSync } from "node:fs";
import { join } from "./api/helpers.mjs";
import { BASE, device, done, invite, mapDrawn, must, ok, phone, sampleTrip, until } from "./helpers.mjs";

/** Without CODE_FILE: a code for a new sample trip, from someone whose app is in Russian, where the trip has another title. */
async function sampleCode() {
  const t = await sampleTrip();
  must(await t.api(t.owner, "PATCH", "people/ben", { lang: "ru" }));
  return must(await t.api(await join(phone(), await invite(t, "ben")), "POST", "me/code", {})).code;
}
const file = process.env.CODE_FILE;
const code = file ? readFileSync(file, "utf8").trim() : await sampleCode();
let used = 0;
const D = await device({ model: "iPhone 15", who: "the smoke test" });
D.ctx.on("request", (r) => {
  if (r.url().startsWith(BASE) && /^\/(api|t|join|setup|mcp)(\/|$)/.test(new URL(r.url()).pathname)) used++;
});
await D.p.goto(`${BASE}/i18n-keys.json`);
const r = await D.p.evaluate(async (code) => {
  const x = await fetch("/api/code", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code }),
  });
  return { status: x.status, ...(await x.json()) };
}, code);
if (r.status !== 200) throw new Error(`the code was refused (${r.status} ${r.error}): make a new one`);
D.trip = { id: r.id, slug: r.slug };
await D.p.goto(`${BASE}/${r.slug}/`);
await D.loaded(file ? 1 : 100);
const { id, slug } = D.trip;
const at = `/t/${id}`;

for (const u of [`${at}/api/docs`, `${at}/api/media`, `${at}/manifest.webmanifest`])
  ok(`signed out: ${u.replace(id, "…")} is private`, (await fetch(BASE + u)).status === 401);
ok(
  "signed out: the address doesn't say whether there is a trip",
  (await (await fetch(`${BASE}/api/at/${slug}`)).text()) ===
    (await (await fetch(`${BASE}/api/at/no-such-trip-here`)).text()),
);
const { m, media, docs } = await D.p.evaluate(async (at) => {
  const j = async (u) => (await fetch(at + u)).json();
  return {
    m: await j("/manifest.webmanifest"),
    media: (await j("/api/media")).media,
    docs: (await j("/api/docs")).docs,
  };
}, at);
const c = docs.find((d) => d.col === "trip" && d.id === "config")?.data || {};
const places = docs.filter((d) => d.col === "places" && !d.deleted);
ok("the trip has its settings (title, city, map area)", !!(c.title && c.city && c.bounds));
// The page has the title in the person's language, when the trip has one; the app switches to it just after signing in.
const page = () => D.p.evaluate(() => ({ lang: document.documentElement.lang, title: document.title }));
if (!file) ok("the app is in the person's language", await until(async () => (await page()).lang === "ru"));
ok(
  "page and installed app are called what the trip is called",
  (await until(async () => {
    const p = await page();
    return p.title === (c.local?.[p.lang]?.title || c.title);
  })) && m.name === c.title,
  `${(await page()).lang}: ${(await page()).title} · ${m.name}`,
);
ok("the installed app opens the trip's page and keeps its id", m.start_url === `/${slug}/` && m.id === `${at}/`);
ok(
  "the list shows the trip's places",
  (await D.cards()).length === places.filter((p) => p.data.cat !== "stay").length,
  `${(await D.cards()).length} of ${places.length}, stays apart`,
);
if (media.length) {
  const p = await D.p.evaluate(async (u) => {
    const r = await fetch(u);
    return [r.status, r.headers.get("content-type"), r.headers.get("cache-control")];
  }, `${at}/api/blob/${media[0].id}`);
  ok(
    "a photo is served as an image that the browser itself keeps no copy of",
    p[0] === 200 && /^image\//.test(p[1]) && /private.*no-store/.test(p[2]),
    p.join(" · "),
  );
}
// Against a real site the map's services are stand-ins here too: the check is that the app asks for the map and draws it.
ok("the map is drawn", await mapDrawn(D, 60_000));
const out = await D.p.evaluate(async (at) => {
  await fetch(`${at}/api/me`, { method: "DELETE" });
  return (await fetch(`${at}/api/docs`)).status;
}, at);
ok(
  "the test signs its device out again",
  out === 401 && (await until(async () => !(await D.ctx.cookies()).some((x) => x.name.includes(id)))),
  String(out),
);
console.log(`(${used} requests that ran the Worker)`);
await done();
