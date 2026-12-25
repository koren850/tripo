// The whole app on a deployed Worker, over https, the way a group uses it: the host makes a trip, its owner creates a
// passkey, friends join, a place with a photo is added, changed, deleted and brought back on two phones, an edit made
// offline arrives, the passkey is asked for before something serious, and signing out leaves nothing.
//   BASE=https://… SETUP_SECRET=… node test/cloud/app.mjs        about 7 minutes (a passkey check gets old by itself)
// Invented people only; the host's passkey there is replaced, and the trip stays. The map services are stand-ins here:
// for the real map, test/cloud/map.mjs.
import sharp from "sharp";
import {
  BASE,
  device,
  done,
  isOut,
  keyDevice,
  mapDrawn,
  ok,
  press,
  requestsSoFar,
  saveMap,
  savedMapFiles,
  savedPhotos,
  sleep,
  until,
} from "../helpers.mjs";

const slug = `journey-${Date.now().toString(36)}`;
const said = new Set();
const refused = new Set();
/** Everything the browser says about these pages, also what the other tests let pass. */
const listen = (d) => {
  d.ctx.on("console", (m) => {
    if (["error", "warning"].includes(m.type())) said.add(`${d.who}: ${m.text().slice(0, 220)}`);
  });
  d.ctx.on("response", (r) => {
    if (r.status() >= 400)
      refused.add(
        `${d.who}: ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname.replace(/\/t\/[^/]+/, "/t/*").replace(/~.+/, "~*")}`,
      );
  });
  return d;
};
const api = (d, method, path, body) =>
  d.p.evaluate(
    async ([m, u, b]) => {
      const r = await fetch(u, {
        method: m,
        ...(b === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(b) }),
      });
      return { status: r.status, body: await r.json().catch(() => null) };
    },
    [method, `/t/${d.trip.id}/api/${path}`, body],
  );
const people = async (d) => {
  await d.toList();
  await d.click("#tripBtn2");
  await d.click("#peopleBtn");
  await d.has(".people");
};
const picture = (color) =>
  sharp({ create: { width: 2400, height: 1600, channels: 3, background: color } })
    .composite([
      {
        input: Buffer.from('<svg width="900" height="900"><circle cx="450" cy="450" r="400" fill="#fff"/></svg>'),
        left: 700,
        top: 300,
      },
    ])
    .jpeg({ quality: 92 })
    .toBuffer();

/* ---------- the host, and a trip ---------- */
const H = listen(await keyDevice("the host", { model: "Desktop Chrome" }));
await H.p.goto(`${BASE}/setup`);
await H.p.fill("#s", process.env.SETUP_SECRET || "");
await H.p.click("#secret button");
await H.p.click("#make");
ok(
  "the setup secret, then a passkey: the host is in",
  await H.until(() => !(/** @type {any} */ (document.querySelector("#home")).hidden)),
);
await H.p.click("#home summary");
await H.p.fill("#name", "Journey trip");
await H.p.fill("#owner", "Anna");
await H.p.fill("#slug", slug);
await H.p.click("#new button");
const link = await (await H.p.waitForSelector("#link a")).getAttribute("href");
ok("a new trip, with its owner's invitation", !!link?.startsWith(`${BASE}/join/`));

/* ---------- its owner ---------- */
const A = listen(await keyDevice("Anna", { worker: true }));
const t0 = Date.now();
await press(A, link);
const trip = await A.p.evaluate(async (s) => (await fetch(`/api/at/${s}`)).json(), slug);
A.trip = trip;
ok(
  "the invitation opens the trip at its own address",
  new URL(A.p.url()).pathname === `/${slug}/`,
  `${Date.now() - t0} ms`,
);
await A.has(".pdialog");
await A.clickText(".pdialog button", /Create my passkey/);
const checked = Date.now();
ok("with a passkey Anna is the owner", (await A.has("#adminBtn")) && (await A.gone(".pdialog")));
ok(
  "an empty trip shows an empty list, live",
  (await A.live()) && !(await A.cards()).length,
  (await A.text("#scroll")).slice(0, 120),
);

/* ---------- a friend ---------- */
await people(A);
await A.click("#invitePerson");
const form = A.p.locator("#addPerson");
await form.locator("input").first().fill("Ben");
await form.locator("select").first().selectOption("editor");
await form.locator("button.primary").click();
await A.has(".linkbox code");
const B = listen(await device({ model: "iPhone 15", who: "Ben", worker: true }));
B.trip = trip;
await press(B, await A.text(".linkbox code"));
ok(
  "Ben joins with the invitation Anna made, and is never asked for a passkey",
  (await B.live()) && !(await B.count(".pdialog")),
  B.p.url(),
);

/* ---------- a place with a photo, on two phones ---------- */
await A.toList();
await A.click("#addBtn");
await A.has("#f-where");
await A.p.fill("#f-where", "https://www.google.com/maps/place/x/@38.7000,-9.1000,17z/data=!8m2!3d38.7123!4d-9.1345");
await A.says("#f-ll", "38.71230");
await A.click("details.more summary");
await A.has("#f-about");
await A.p.fill("#f-name", "Invented Café");
await A.p.fill("#f-about", "Made up for this test.");
await A.p
  .locator('#f-photo-row input[type="file"]')
  .setInputFiles({ name: "photo.jpg", mimeType: "image/jpeg", buffer: await picture("#c0392b") });
ok(
  "a photo is made smaller and sent",
  await until(
    async () =>
      !(await A.p.locator('#f button[type="submit"]').isDisabled()) && /Photo uploaded/.test(await A.text("#f-photo")),
    40_000,
  ),
  await A.text("#f-photo"),
);
let from = Date.now();
await A.click('#f button[type="submit"]');
ok("the new place appears on Ben's phone", await B.loaded(1, 20_000), `${Date.now() - from} ms`);
const [id] = await B.cards();
await B.openPlace(id);
const photo = () =>
  [...document.querySelectorAll("img")].some(
    (x) => x.src.includes("/blob/") && x.naturalWidth > 200 && x.getClientRects().length,
  );
ok(
  "the new place has its photo on Ben's phone",
  (await B.text(".dtitle")).includes("Invented Café") && (await B.until(photo)),
);
await B.click("#edit");
await B.has("#f-notes");
await B.p.fill("#f-notes", "Ben was here");
from = Date.now();
await B.click('#f button[type="submit"]');
await A.toList();
await A.openPlace(id);
ok(
  "Ben's note appears on Anna's",
  await A.until(() => document.body.innerText.includes("Ben was here")),
  `${Date.now() - from} ms, with opening the place`,
);
const times = [];
for (let i = 0; i < 6; i++) {
  const want = i % 2 === 0;
  from = Date.now();
  await B.click("#tDone");
  await until(
    () => A.p.evaluate((w) => document.querySelector("#tDone")?.classList.contains("on") === w, want),
    10_000,
  );
  times.push(Date.now() - from);
  await sleep(300);
}
ok(
  "a tap on one phone shows on the other",
  times.every((x) => x < 5000),
  `${times.join(", ")} ms`,
);

/* ---------- deleted, and back ---------- */
await B.toList();
await A.click("#del");
await A.click("#delYes");
ok("a place Anna deletes leaves Ben's phone", await B.gone(`[data-id="${id}"]`));
await A.toList();
await A.click("#adminBtn");
await A.click("#at-history");
await A.clickText(".arow button", /Bring it back/);
ok("a deleted place comes back from the history", await B.has(`[data-id="${id}"]`));

/* ---------- another phone of Anna's ---------- */
await people(A);
await A.clickText(".people button", /Show a code/);
await A.has(".pcode");
const A2 = listen(await keyDevice("Anna's tablet", { model: "iPad Mini" }));
A2.trip = trip;
await A2.bring((await A.keys())[0]);
await A2.p.goto(`${BASE}/`);
await A2.has("#incode");
await A2.p.fill("#incode", (await A.text(".pcode")).toLowerCase());
await A2.clickText(".getin button", /Sign in with the code/);
ok("the code signs a second device in", await A2.loaded(1), A2.p.url());
ok(
  "a second device that signed in with a code has no owner's rights at first",
  (await api(A2, "GET", "docs")).body.me.role === "viewer" && !(await A2.count("#adminBtn")),
);
await A2.has(".pdialog");
await A2.clickText(".pdialog button", /Check my passkey/);
ok("the second device has the owner's rights once the passkey is checked there", await A2.has("#adminBtn"));
await A.bring((await A.keys())[0]); // the tablet's copy has counted further than the phone's: that would look like a copied key (see bring)
await A2.ctx.close();

/* ---------- no connection ---------- */
ok(
  "the photo is kept on both phones",
  await until(async () => (await savedPhotos(A)) >= 1 && (await savedPhotos(B)) >= 2, 60_000),
  `${await savedPhotos(A)} and ${await savedPhotos(B)} files`,
);
await B.toList();
ok(
  "Ben saves the map",
  (await saveMap(B)) && (await savedMapFiles(B)).length > 10,
  `${(await savedMapFiles(B)).length} files`,
);
await B.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
await B.ctx.setOffline(true);
B.outside.down = true;
await B.p.reload();
const zoom = () => B.p.evaluate(() => /** @type {any} */ (window).__map?.getZoom());
/** The zoom once the map stands still: opening a trip or a place flies there first. */
const settled = async () => {
  let was = -1;
  let now = await zoom();
  while (now !== was) {
    await sleep(700);
    was = now;
    now = await zoom();
  }
  return now;
};
ok(
  "offline, from a fresh start: the place",
  await B.loaded(1),
  `the map opens at zoom ${await settled()}: ${(await mapDrawn(B, 5000)) ? "drawn" : await B.p.evaluate(() => (/Zoom in to see the saved map/.test(document.body.innerText) ? "“Zoom in to see the saved map”" : "empty"))}`,
);
await B.openPlace(id);
const pictureThere = await B.until(photo);
await settled();
await B.p.evaluate(() => /** @type {any} */ (window).__map.setZoom(11, { animate: false })); // (close by, a stand-in tile is one plain colour)
ok(
  "offline, from a fresh start: the place's photo, and the saved map around it",
  pictureThere && (await mapDrawn(B, 60_000)),
  `photo ${pictureThere ? "there" : "missing"}, zoom ${await zoom()}`,
);
await B.click("#edit");
await B.has("#f-notes");
await B.p.fill("#f-notes", "written in a tunnel");
await B.click('#f button[type="submit"]');
ok("an edit made there waits", await B.has(".syncdot.warn"), await B.text(".syncdot"));
await api(A, "PATCH", `doc/places/${id}`, { hours: "9-17" });
await B.p.reload();
await B.loaded(1);
await B.ctx.setOffline(false);
B.outside.down = false;
from = Date.now();
await A.toList();
await A.openPlace(id);
ok(
  "the edit made offline arrives once there is a connection, beside what Anna changed meanwhile",
  (await A.until(() => document.body.innerText.includes("written in a tunnel"), undefined, 60_000)) &&
    (await api(A, "GET", "docs")).body.docs.find((d) => d.id === id).data.hours === "9-17",
  `${Date.now() - from} ms`,
);

/* ---------- another address ---------- */
const renamed = `${slug}-b`;
ok(
  "the owner gives the trip another address",
  (await api(A, "PUT", "slug", { slug: renamed })).status === 200 &&
    (await api(B, "PUT", "slug", { slug })).status === 403,
);
await B.p.goto(`${BASE}/${slug}/`);
await B.loaded(1);
ok(
  "the old address leads to the new one, with everything still on the phone",
  (await until(() => new URL(B.p.url()).pathname === `/${renamed}/`)) &&
    (await savedPhotos(B)) >= 2 &&
    (await savedMapFiles(B)).length > 10,
);

/* ---------- something serious ---------- */
await sleep(Math.max(0, 5 * 60_000 + 10_000 - (Date.now() - checked)));
await people(A);
const ben = A.p.locator(".prow", { hasText: "Ben" });
await ben.locator(".phead").click();
await A.verified(false);
await ben.getByRole("button", { name: /^Remove…/ }).click();
await ben.getByRole("button", { name: "Remove Ben" }).click();
ok(
  "five minutes later, removing Ben asks for the passkey",
  await A.has(".pdialog"),
  (await A.text(".pdialog")).slice(0, 80),
);
await A.clickText(".pdialog button", /Check my passkey/);
ok(
  "without a face or PIN Ben is not removed",
  (await A.has(".pdialog .pwrong")) && (await api(B, "GET", "docs")).status === 200,
  await A.text(".pdialog .pwrong"),
);
await A.verified(true);
await A.clickText(".pdialog button", /Check my passkey/);
ok(
  "with the passkey Ben is removed, and out at once",
  (await isOut(B, 20_000)) && (await api(B, "GET", "docs")).status === 401,
);

/* ---------- nothing stays ---------- */
const left = (d) =>
  d.p.evaluate(
    async (id) => ({
      caches: (await caches.keys()).filter((k) => !k.startsWith("tm-shell-")),
      databases: (await indexedDB.databases()).map((x) => x.name),
      settings: Object.keys(localStorage).filter((k) => k.includes(id)),
      trips: localStorage.getItem("tm.trips"),
    }),
    trip.id,
  );
/** What the databases that are still there hold: an empty one tells nothing. */
const records = (d) =>
  d.p.evaluate(async () => {
    let n = 0;
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise((r) => {
        const q = indexedDB.open(/** @type {string} */ (name));
        q.onsuccess = () => r(q.result);
      });
      for (const s of db.objectStoreNames)
        n += await new Promise((r) => {
          const q = db.transaction(s).objectStore(s).count();
          q.onsuccess = () => r(q.result);
        });
      db.close();
    }
    return n;
  });
const clean = async (d) => {
  await sleep(2500);
  const l = await left(d);
  const n = await records(d);
  const c = (await d.ctx.cookies()).filter((x) => x.name.includes(trip.id)).length;
  return {
    yes: !l.caches.length && !l.settings.length && !l.trips?.includes(trip.id) && !n,
    cookie: c > 0,
    info: JSON.stringify({ ...l, records: n, cookies: c }),
  };
};
let c = await clean(B);
ok("someone removed has nothing of the trip left on the phone", c.yes, c.info);
// Its cookie may stay (docs/CONTRACTS.md, "Sessions": taking it back could remove the one of a new sign-in), but opens nothing.
ok(
  "a sign-in cookie that is left on a removed person's phone opens nothing",
  (await api(B, "GET", "docs")).status === 401 &&
    (await B.ctx.request.get(`${BASE}/api/me/trips`).then((r) => r.json())).trips.every((x) => x.id !== trip.id),
);
await people(A);
await A.clickText(".people button", /^Sign out…/);
await A.clickText(".people .rollbox button", /^Sign out$/);
ok("Anna signs out", await isOut(A));
c = await clean(A);
ok("after signing out nothing of the trip is left on Anna's phone", c.yes && !c.cookie, c.info);
await A.p.goto(`${BASE}/${renamed}/`);
await A.clickText(".getin button", /Sign in with my passkey/);
ok("her passkey alone brings her back", (await A.loaded(1)) && (await A.has("#adminBtn")), A.p.url());

console.log(
  `everything the browsers said:\n${[...said].map((x) => `    ${x}`).join("\n") || "    nothing"}\nrefused requests:\n${[...refused].map((x) => `    ${x}`).join("\n") || "    none"}`,
);
ok("nothing was blocked by the security policy", ![...said].some((x) => /Content Security Policy|violates/i.test(x)));
console.log(`(${requestsSoFar()} requests ran the Worker)`);
await done();
