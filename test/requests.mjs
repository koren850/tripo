// Request budget: how many requests run the Worker (each counts toward the free plan's 100,000 a day) on one phone.
//   test/local.sh requests
// A new phone that keeps the whole trip for offline use, coming back to the app, and reopening it.
import { BASE, done, get, must, ok, open, sampleTrip, savedPhotos, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const { media } = must(await t.api(t.owner, "GET", "media"));
const K = await open(t, "anna", { worker: true });
// What reached the Worker (wrangler.jsonc, run_worker_first); files and the app page are served without it. Requests the
// service worker answers from the phone's own copy don't count. The first ones, up to here, are read from the page.
const RUNS = /^\/(api|t|join|setup|mcp)(\/|$)/;
let calls = [];
let last = Date.now();
const flying = new Set();
K.ctx.on("request", (r) => {
  if (new URL(r.url()).origin === new URL(BASE).origin) flying.add(r);
});
K.ctx.on("requestfailed", (r) => {
  flying.delete(r);
});
K.ctx.on("requestfinished", async (r) => {
  flying.delete(r);
  const u = new URL(r.url());
  const res = await r.response().catch(() => null);
  if (u.origin !== new URL(BASE).origin || !RUNS.test(u.pathname) || res?.fromServiceWorker()) return;
  last = Date.now();
  calls.push(
    `${r.serviceWorker() ? "sw " : ""}${r.method()} ${u.pathname.replace(`/t/${t.id}/api`, "")}${res?.status() === 200 ? "" : ` (${res?.status()})`}`,
  );
});
/** Until nothing has asked the Worker for 3 seconds. */
const quiet = () => until(() => !flying.size && Date.now() - last > 3000, 60_000);

ok(
  "a new phone keeps every photo",
  await until(async () => (await savedPhotos(K)) >= media.length, 120_000),
  `${await savedPhotos(K)} of ${media.length}`,
);
await quiet();
// Counted by the browser itself, so nothing before the listener is missed (a photo shown on the first screen may be asked for once more).
const seen = await K.p.evaluate(() => performance.getEntriesByType("resource").map((e) => new URL(e.name).pathname));
const first = seen.filter((p) => RUNS.test(p)).length + calls.filter((c) => c.startsWith("sw ")).length;
ok(
  "a new phone gets its photos with far fewer requests than photos",
  first < 45,
  `${first} requests for ${media.length} photos and ${(await K.cards()).length} places`,
);

// Coming back to the app while the live connection is up: nothing to fetch.
await K.live();
calls = [];
last = Date.now();
for (let i = 0; i < 3; i++)
  for (const v of ["hidden", "visible"]) {
    await K.p.evaluate((v) => {
      Object.defineProperty(document, "visibilityState", { value: v, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
      if (v === "visible") dispatchEvent(new Event("focus"));
    }, v);
    await sleep(300);
  }
await quiet();
ok("back to the app 3 times: no requests", calls.length === 0, calls.join(", "));

// Reopening: everything from the phone. The first time may still save what the first screen showed.
/** What a reopened app asks for, besides its socket (opening one is a request too, but there is always exactly one). */
const reopen = async () => {
  calls = [];
  last = Date.now();
  await K.p.reload();
  await K.loaded();
  await K.live();
  await quiet();
  return calls.filter((c) => !/ \/live/.test(c));
};
await reopen();
// the app has to ask which trip this address is, and its manifest carries the trip's name
const known = (c) => /\/api\/at\/|manifest\.webmanifest/.test(c);
// At every start one catch-up brings the names of the people (their changes don't move the trip's counter): only what is new.
const caughtUp = [];
K.p.on("response", async (r) => {
  if (/\/api\/docs\?/.test(r.url()))
    caughtUp.push(
      await r.json().then(
        (j) => j.docs.filter((d) => d.col !== "i18n").length,
        () => -1,
      ),
    );
});
const fetched = async () => {
  caughtUp.length = 0;
  const all = await reopen();
  return { all, data: all.filter((c) => !known(c)) };
};
let r = await fetched();
ok(
  "reopened with nothing changed: one catch-up, without a single place",
  r.data.length <= 1 &&
    r.data.every((c) => /^GET \/docs/.test(c)) &&
    r.all.length <= 3 &&
    caughtUp.every((n) => n === 0),
  `${r.all.join(", ") || "no requests"}: ${caughtUp.join()} documents`,
);
await t.api(t.owner, "PATCH", "doc/places/tasca", { notes: "changed elsewhere" });
r = await fetched();
ok(
  "reopened after a change elsewhere: only that comes",
  r.data.length <= 2 && caughtUp.reduce((x, y) => x + y, 0) === 1,
  `${r.data.join(", ")}: ${caughtUp.join()} documents`,
);
await K.openPlace("tasca");
ok(
  "reopened after a change elsewhere: the change is there",
  await K.until(() => document.body.innerText.includes("changed elsewhere")),
  (await get(t, "places", "tasca")).data.notes,
);
await done();
