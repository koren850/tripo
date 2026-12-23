// How long a trip takes to open on a deployed Worker, and how many requests that costs: a new phone, the same phone again,
// and what it fetches to keep the whole trip.
//   BASE=https://… SETUP_SECRET=… TRIP=<address of a big invented trip> node test/cloud/load.mjs
// TRIP: test/cloud/import.mjs makes one of 80 MB. Its owner's passkeys are replaced. Without it: the small sample trip.
// SLOW=1: as on a phone network (10 Mbit/s, 60 ms more each way) and a processor four times slower.
import { createPasskey, join } from "../api/helpers.mjs";
import { BASE, device, done, must, ok, phone, requestsSoFar, sampleTrip, savedPhotos, sleep, theHost, until, withPasskey } from "../helpers.mjs";

/** The owner of a trip that is there already, by an invitation from the host. */
async function existing(slug) {
  const host = await theHost(), { id } = must(await host.get("/api/trips")).trips.find((t) => t.slug === slug);
  const owner = await join(phone(), must(await host.post(`/api/trips/${id}/owner-link`)).join);
  owner.key = await createPasskey(owner, `/t/${id}/api`);
  return { id, slug, owner, api: (p, m, path, b, h) => p.call(m, `/t/${id}/api/${path}`, b, h) };
}
const t = process.env.TRIP ? await existing(process.env.TRIP) : await sampleTrip(), slow = process.env.SLOW === "1";
const { places, media } = { places: must(await t.api(t.owner, "GET", "docs")).docs.filter((d) => d.col === "places" && !d.deleted && d.data.cat !== "stay").length, media: must(await t.api(t.owner, "GET", "media")).media.length };
const D = await device({ who: "a new phone", worker: true }); D.trip = t;
const cdp = await D.ctx.newCDPSession(D.p);
await withPasskey(D, t.owner.key);
if (slow) { await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 120, downloadThroughput: 10e6 / 8, uploadThroughput: 3e6 / 8 }); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 }); }
/** @type {{worker: string[], files: number, bytes: number}} */
let seen = { worker: [], files: 0, bytes: 0 };
D.ctx.on("requestfinished", async (r) => {
  const u = new URL(r.url()), res = await r.response().catch(() => null), mine = seen;
  if (u.origin !== BASE || !res || res.fromServiceWorker()) return;
  if (/^\/(api|t|join|setup|mcp)(\/|$)/.test(u.pathname)) mine.worker.push(`${r.method()} ${u.pathname.replace(`/t/${t.id}/api`, "")}`); else mine.files++;
  mine.bytes += (await r.sizes().catch(() => null))?.responseBodySize || 0;
});
const go = async (how) => {
  seen = { worker: [], files: 0, bytes: 0 }; const from = Date.now(); await how();
  const all = await D.loaded(1, 120_000), list = Date.now() - from; await D.live(); const live = Date.now() - from;
  const paint = await D.p.evaluate(() => Math.round(performance.getEntriesByName("first-contentful-paint")[0]?.startTime || 0));
  return { all, text: `first paint ${paint} ms, list ${list} ms, live ${live} ms` };
};
const sum = (s) => { const n = new Map(); for (const w of s.worker) { const k = w.replace(/\/blob\/.*/, "/blob/…").replace(/\/at\/.*/, "/at/…"); n.set(k, (n.get(k) || 0) + 1); } return `${s.worker.length} requests to the Worker (${[...n].map(([k, v]) => `${v} × ${k}`).join(", ")}), ${s.files} files, ${(s.bytes / 1e6).toFixed(2)} MB`; };
console.log(`${places} places, ${media} photo files${slow ? ", on a slow phone" : ""}`);
let r = await go(() => D.p.goto(`${BASE}/${t.slug}/`));
ok("the first time", r.all, `${r.text}; ${sum(seen)}`);
const from = Date.now(); let n = -1;
await until(async () => { const now = await savedPhotos(D); const same = now === n && now > 0; n = now; await sleep(5000); return same; }, 300_000);
ok("the whole trip is on the phone", n > 0, `${n} photo files after ${Math.round((Date.now() - from) / 1000)} s; ${sum(seen)}`);
await D.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
for (const what of ["again", "and again"]) { r = await go(() => D.p.reload()); await sleep(4000); ok(what, r.all, `${r.text}; ${sum(seen)}`); }
if (!slow) { await D.ctx.setOffline(true); const f = Date.now(); await D.p.reload(); ok("without a connection", await D.loaded(1), `list ${Date.now() - f} ms`); }
console.log(`(${requestsSoFar()} requests ran the Worker)`);
await done();
