// Phones that were signed in, and full, with the version that is online now, when the next one comes: nobody signs in
// again, photos and the saved map stay, and an edit made on the old version without a connection still arrives.
//   BASE=https://… SETUP_SECRET=… DEPLOY=<command that deploys the next version> node test/cloud/old-phones.mjs
// Unlike new-version.mjs (which looks closely at how a phone changes over) this is for two versions far apart: it touches
// little of the old app. DEPLOY may be test/cloud/update.mjs with its own DEPLOY, to look at the server's side as well.
import { spawn } from "node:child_process";
import {
  BASE,
  done,
  get,
  ok,
  open,
  sampleTrip,
  saveMap,
  savedMapFiles,
  savedPhotos,
  sleep,
  until,
} from "../helpers.mjs";

const t = await sampleTrip();
const online = async () =>
  /src="(\/assets\/index-[^"]+)"/.exec(await (await fetch(`${BASE}/`, { cache: "no-store" })).text())?.[1];
const code = (d) =>
  d.p.evaluate(() => new URL(/** @type {any} */ (document.querySelector('script[type="module"][src]')).src).pathname);
const A = await open(t, "anna", { worker: true });
const B = await open(t, "ben", { worker: true, model: "iPhone 15" });
const old = await online();
for (const d of [A, B])
  ok(
    `${d.who}: the photos are on the phone`,
    (await until(async () => (await savedPhotos(d)) >= 80, 120_000)) &&
      (await d.until(() => !!navigator.serviceWorker.controller, undefined, 60_000)),
  );
ok("Ben's map too", await saveMap(B));
const map = (await savedMapFiles(B)).length;
await B.p.reload();
await B.loaded();
await B.live();
await B.ctx.setOffline(true);
B.outside.down = true;
await B.toList();
await B.openPlace("pastelaria");
await B.click("#tDone");
ok("Ben's edit waits", await B.has(".syncdot.warn"));
const sid = async (d) => (await d.ctx.cookies()).find((c) => c.name.includes(t.id))?.value;
const before = [await sid(A), await sid(B)];

const code0 = await new Promise((yes) =>
  spawn(process.env.DEPLOY || "false", { shell: true, stdio: "inherit" }).on("close", yes),
);
ok(
  "the next version is deployed, and online",
  code0 === 0 &&
    !!(await until(async () => {
      const s = await online();
      return s && s !== old;
    }, 60_000)),
  `${old} → ${await online()}`,
);
const now = await online();
ok("Anna's open app goes on, live", (await A.live()) && (await A.cards()).length > 100);
await B.p.reload();
ok("Ben's phone still opens without a connection", await B.loaded());
await B.ctx.setOffline(false);
B.outside.down = false;
ok(
  "Ben's phone sends the edit it made offline once it has a connection",
  await until(async () => (await get(t, "places", "pastelaria")).data.done === true, 60_000),
);
for (const d of [A, B]) {
  ok(
    `${d.who} has the new version after the next starts`,
    await until(async () => {
      await d.p.reload();
      const isNew = (await d.loaded()) && (await d.live()) && (await code(d)) === now;
      if (!isNew) await sleep(3000); // as a person would: a page that is left at once never gets to look for a new version
      return isNew;
    }, 60_000),
  );
  ok(
    `${d.who} is signed in as before after the update, with all the photos`,
    (await savedPhotos(d)) >= 80 &&
      (await d.api("GET", "docs")).status === 200 &&
      (await d.count(".getin, .signedout")) === 0,
    `${await savedPhotos(d)} photos`,
  );
}
ok("the sign-ins are the same ones", (await sid(A)) === before[0] && (await sid(B)) === before[1]);
ok(
  "Ben's saved map is still there",
  (await savedMapFiles(B)).length >= map,
  `${(await savedMapFiles(B)).length} of ${map} files`,
);
await A.toList();
await A.openPlace("pastelaria");
ok(
  "Ben's edit shows on Anna's phone",
  await A.until(
    () =>
      document.querySelector("#tDone")?.getAttribute("aria-pressed") === "true" ||
      !!document.querySelector("#tDone.on"),
  ),
);
await done();
