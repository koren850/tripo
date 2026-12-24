// A new version of the app goes online while phones have the old one open: nothing typed is lost, each phone changes over
// when nobody is looking, and what it keeps (photos, sign-in, unsent edits) stays.
//   BASE=https://… SETUP_SECRET=… DEPLOY=<command that deploys a build with other code> node test/cloud/new-version.mjs
import { spawn } from "node:child_process";
import { BASE, done, get, must, ok, open, requestsSoFar, sampleTrip, savedPhotos, sleep, until } from "../helpers.mjs";

const t = await sampleTrip();
const site = async () =>
  /src="(\/assets\/index-[^"]+)"/.exec(await (await fetch(`${BASE}/`, { cache: "no-store" })).text())?.[1];
const code = (d) =>
  d.p.evaluate(() => new URL(/** @type {any} */ (document.querySelector('script[type="module"][src]')).src).pathname);
for (const [id, was] of /** @type {const} */ ([
  ["tasca", { notes: "" }],
  ["pastelaria", { done: false }],
]))
  must(await t.api(t.owner, "PATCH", `doc/places/${id}`, was)); // (TRIP: from an earlier run)
const phones = {
  looking: await open(t, "anna", { worker: true }),
  writing: await open(t, "ben", { worker: true, model: "iPhone 15" }),
  away: await open(t, "mia", { worker: true }),
  plain: await open(t, "anna"),
};
const { looking: A, writing: B, away: C, plain: E } = phones;
const old = await site();
for (const d of [A, B, C]) {
  await until(async () => (await savedPhotos(d)) >= 80, 120_000);
  await d.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
}
ok(
  "every phone has the version that is online",
  (await Promise.all(Object.values(phones).map(code))).every((x) => x === old),
  old,
);
for (const d of [A, B, C]) {
  await d.p.reload();
  await d.loaded();
  await d.live();
  await d.p.touchscreen.tap(200, 200);
  await sleep(300);
  await d.toList();
}
await B.openPlace("tasca");
await B.click("#edit");
await B.has("#f-notes");
await B.p.fill("#f-notes", "half written when");
await C.ctx.setOffline(true);
await C.openPlace("pastelaria");
await C.click("#tDone");
await C.has(".syncdot.warn");
for (const d of Object.values(phones))
  await d.p.evaluate(() => {
    /** @type {any} */ (window).same = true;
  });

await new Promise((yes) => {
  const p = spawn(process.env.DEPLOY || "false", { shell: true, stdio: "ignore" });
  p.on("close", (c) => {
    ok("the new version is deployed", c === 0);
    yes(0);
  });
});
// Cloudflare answers with the old and the new files in turns for a while (test/cloud/rollout.mjs measures it): online is when 15 s long nothing old came.
let last = Date.now();
ok(
  "the new version is online",
  await until(async () => {
    const s = await site();
    if (!s || s === old) last = Date.now();
    await sleep(400);
    return Date.now() - last > 15_000;
  }, 180_000),
  await site(),
);
const now = await site();
const same = (d) => d.p.evaluate(() => /** @type {any} */ (window).same === true);
/** The person puts the phone away, or takes it up again. */
const look = (d, yes) =>
  d.p.evaluate(
    (v) => {
      Object.defineProperty(document, "visibilityState", { get: () => v, configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    },
    yes ? "visible" : "hidden",
  );

// Nobody has noticed yet: the open apps go on, live, and screens not opened so far still open.
ok(
  "the open apps go on",
  (await Promise.all([A, B, E].map(same))).every(Boolean) && (await A.live()) && (await B.live()) && (await E.live()),
);
await A.click("#tripBtn2");
await A.click("#peopleBtn");
ok(
  "a screen not opened before opens, from the version the phone has",
  (await A.has(".prow")) && (await same(A)) && (await code(A)) === old,
);
await E.click("#adminBtn");
// Its file is gone from the site, so the app starts again by itself, once, and is on the list then.
ok(
  "without a service worker: that screen's file is gone, and the app starts again with the new version",
  await E.until(
    () =>
      !!document.querySelector("#at-history") ||
      (!(/** @type {any} */ (window).same) && document.querySelectorAll("#scroll .card").length > 50),
    undefined,
    60_000,
  ),
  `${(await same(E)) ? "same page" : "started again"}, ${(await code(E)) === now ? "new" : "old"} version`,
);
const missing = /dynamically imported module|MIME type of "text\/html"/;
E.errors.splice(0, Infinity, ...E.errors.filter((x) => !missing.test(x))); // that is what was tried here
if (!(await E.count("#at-history"))) await E.click("#adminBtn");
ok("without a service worker: after the new start that screen opens", await E.has("#at-history"));

// Back to the app: it finds the new version, and changes over as long as nothing is being typed.
await A.toList();
await look(A, false);
await sleep(500);
await look(A, true);
ok(
  "back in the app: the new version",
  (await A.until(() => !(/** @type {any} */ (window).same), undefined, 60_000)) &&
    (await A.loaded()) &&
    (await code(A)) === now,
);
ok(
  "after the new version came everything is still there, and signed in",
  (await savedPhotos(A)) >= 80 && (await A.live()) && (await A.count("#adminBtn")) === 1,
);
await look(B, false);
await sleep(500);
await look(B, true);
await sleep(10_000);
ok(
  "someone in the middle of writing keeps the page and the words",
  (await same(B)) && (await B.p.inputValue("#f-notes")) === "half written when",
);
await B.p.fill("#f-notes", "half written when the update came");
await B.click('#f button[type="submit"]');
ok(
  "someone in the middle of writing saves the words with the old version",
  await until(async () => (await get(t, "places", "tasca")).data.notes === "half written when the update came"),
);
await look(B, false);
ok(
  "after saving, the one who was writing gets the new version",
  (await B.until(() => !(/** @type {any} */ (window).same), undefined, 60_000)) &&
    (await B.loaded()) &&
    (await until(async () => (await code(B)) === now, 5000)),
);

// The phone that was offline: starts with what it has, sends its edit, and has the new version soon.
// (Chromium looks for a new service worker by itself, and Playwright's setOffline doesn't hold that up: either version may be here.)
await C.p.reload();
ok(
  "a phone that was offline all the time still opens",
  (await C.loaded()) && [old, now].includes(await code(C)),
  (await code(C)) === old ? "the old version" : "already the new version",
);
await C.ctx.setOffline(false);
ok(
  "a phone that was offline all the time sends its edit",
  await until(async () => (await get(t, "places", "pastelaria")).data.done === true, 60_000),
);
await C.p.reload();
await C.loaded();
ok(
  "a phone that was offline all the time has the new version after a start with a connection",
  (await until(async () => (await code(C)) === now, 60_000)) && (await C.loaded()) && (await savedPhotos(C)) >= 80,
);
const shells = (await A.p.evaluate(() => caches.keys())).filter((k) => k.startsWith("tm-shell-"));
ok("a phone keeps at most two versions of the app", shells.length <= 2, shells.join());
console.log(`(${requestsSoFar()} requests ran the Worker)`);
await done();
