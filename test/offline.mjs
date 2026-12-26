// What a phone keeps for a start without a connection, and the moments in which that goes wrong: photos that came only in
// part, mobile data that was refused, a full phone, a hotel's sign-in page, a new version while something is running, a
// screen that isn't on the phone yet, a language chosen offline.   test/local.sh offline
import { importTrip, openArchive } from "../lib/archive.js";
import { sampleArchive } from "./fixtures/sample.mjs";
import {
  BASE,
  device,
  docs,
  done,
  emptyTrip,
  get,
  invite,
  keyDevice,
  must,
  ok,
  open,
  press,
  sampleTrip,
  savedMapFiles,
  savedPhotos,
  saveMap,
  sleep,
  tab,
  theHost,
  until,
  waiting,
} from "./helpers.mjs";

const t = await sampleTrip();
const page = `${BASE}/${t.slug}/`;
/** A phone that is not signed in yet, so that something can be prepared before the app starts. */
const fresh = async (who, options = {}) => Object.assign(await device({ who, ...options }), { trip: t });
const start = async (d) => {
  await press(d, await invite(t, d.who));
  if (!(await d.loaded())) throw new Error("the trip didn't load");
};
const hasWorker = (d) => d.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
const packs = (d) => {
  const n = { asked: 0 };
  d.ctx.on("request", (r) => {
    if (r.url().endsWith("/api/pack")) n.asked++;
  });
  return n;
};
const HOTEL = { status: 200, contentType: "text/html", body: "<h1>Welcome to the hotel</h1>" };

// 1. The connection breaks after a part of the photos.
{
  const A = await fresh("ben");
  let n = 0;
  await A.ctx.route("**/api/pack", (r) =>
    ++n === 1
      ? r.continue({ postData: JSON.stringify({ ids: r.request().postDataJSON().ids.slice(0, 40) }) })
      : r.fulfill({ status: 503, body: "busy" }),
  );
  // The minutes until the next try are a second here.
  await A.p.addInitScript(() => {
    const wait = window.setTimeout;
    /** @type {any} */ (window).setTimeout = (f, ms, ...x) => wait(f, ms >= 60_000 ? 1000 : ms, ...x);
  });
  await start(A);
  ok(
    "a part of the photos came",
    await until(async () => n >= 2 && (await savedPhotos(A)) === 40),
    `${await savedPhotos(A)}`,
  );
  await sleep(1000);
  await A.click("#offBtn");
  ok(
    "with only a part of the photos, nothing says that they are saved",
    (await A.has("#offPanel")) && !/Photos saved/.test(await A.text("#offPanel")),
    await A.text("#offPanel"),
  );
  await A.ctx.unroute("**/api/pack");
  ok(
    "the rest comes by itself, and then the panel says so, without a message over the map",
    (await A.says("#offPanel", "Photos saved", 30_000)) &&
      (await savedPhotos(A)) >= 80 &&
      !(await A.toasts()).some((x) => /Photos/.test(x)),
    `${await savedPhotos(A)}`,
  );
  await A.ctx.close();
}

// 2. Mobile data: the person says no.
{
  const A = await fresh("mia", { worker: true });
  const n = packs(A);
  let asked = 0;
  A.p.on("dialog", (d) => {
    asked++;
    d.dismiss();
  });
  await A.p.addInitScript(() => {
    Object.defineProperty(navigator, "connection", { value: Object.assign(new EventTarget(), { type: "cellular" }) });
  });
  await start(A);
  ok("on mobile data it asks first", (await until(() => asked === 1)) && !n.asked);
  await hasWorker(A);
  await A.p.reload();
  await A.loaded();
  ok(
    "after a no, photos that were looked at are kept, and not fetched for every look",
    (await until(async () => (await savedPhotos(A)) > 0)) && !n.asked && asked === 1,
    `${await savedPhotos(A)} kept, asked ${asked}`,
  );
  await A.p.evaluate(() => {
    const c = /** @type {any} */ (navigator).connection;
    c.type = "wifi";
    c.dispatchEvent(new Event("change"));
  });
  ok(
    "on Wi-Fi the others come by themselves",
    await until(async () => (await savedPhotos(A)) >= 80),
    `${await savedPhotos(A)}`,
  );
  await A.ctx.close();
}

// 3. No room on the phone.
{
  const A = await fresh("ben");
  const n = packs(A);
  await A.p.addInitScript(() => {
    const wait = window.setTimeout;
    /** @type {any} */ (window).setTimeout = (f, ms, ...x) => wait(f, ms >= 60_000 ? 1000 : ms, ...x);
    Cache.prototype.put = () => Promise.reject(new DOMException("full", "QuotaExceededError"));
  });
  await start(A);
  await until(() => n.asked > 0);
  await sleep(4000);
  ok(
    "a full phone: the app works, doesn't say that photos are saved, and doesn't fetch them over and over",
    n.asked <= 2 && !(await A.toasts()).some((x) => /Photos/.test(x)) && (await A.count(".card")) > 0,
    `${n.asked} requests`,
  );
  await A.click("#offBtn");
  await A.click("#mapSave");
  ok(
    "a full phone: the map says why it isn't saved",
    await A.says("#offPanel .offerr", "no room"),
    await A.text("#offPanel"),
  );
  await A.ctx.close();
}

// 4. A phone that opens the trip while it is still being brought in: its photos come last.
{
  const e = await emptyTrip({ name: "Still arriving", owner: "Me" });
  const gate = /** @type {{go?: (x?: any) => void}} */ ({});
  const wait = new Promise((r) => {
    gate.go = r;
  });
  let atPhotos = false;
  const run = importTrip(
    async (p, init = {}) => {
      if (/^import\?key=/.test(p)) {
        atPhotos = true;
        await wait;
      }
      return fetch(`${BASE}/t/${e.id}/api/${p}`, {
        ...init,
        headers: { ...init.headers, Cookie: e.owner.cookie(), Origin: BASE },
      });
    },
    await openArchive(await sampleArchive()),
  );
  await until(() => atPhotos);
  const A = await open(e, "owner");
  await sleep(6000);
  gate.go?.();
  await run;
  ok(
    "a trip opened while it is being imported: its photos are kept once they are there",
    await until(async () => (await savedPhotos(A)) >= 80, 30_000),
    `${await savedPhotos(A)}`,
  );
  await A.ctx.close();
}

// 5. A hotel's sign-in page answers everything.
{
  const A = await open(t, "ben", { worker: true });
  await hasWorker(A);
  await until(async () => (await savedPhotos(A)) >= 80);
  await A.live();
  const url = await A.p.evaluate(async (id) => {
    const c = await caches.open(`tm-media-${id}`);
    const k = (await c.keys())[0];
    await c.delete(k);
    return k.url;
  }, t.id);
  await A.ctx.route(
    (u) => u.origin === BASE,
    (r) => r.fulfill(HOTEL),
  );
  const got = await A.p.evaluate(async (u) => (await fetch(u)).headers.get("content-type"), url);
  ok(
    "its page is not kept in a photo's place",
    got === "text/html" &&
      (await A.p.evaluate(async ([id, u]) => !(await (await caches.open(`tm-media-${id}`)).match(u)), [t.id, url])),
  );
  await A.p.reload();
  ok(
    "the trip opens all the same, and nobody is signed out",
    (await A.loaded()) && !(await A.count(".signedout, .getin")),
  );
  await A.openPlace("tasca");
  await A.click("#tDone");
  ok("an edit waits", await until(async () => (await waiting(A)).length === 1));
  await sleep(1500);
  ok("the edit that waits is still there after the hotel's answer", (await waiting(A)).length === 1);
  await A.ctx.unroute((u) => u.origin === BASE).catch(() => {});
  await A.ctx.unrouteAll({ behavior: "ignoreErrors" });
  await A.p.reload();
  await A.loaded();
  ok(
    "with a real connection it is sent",
    await until(async () => (await get(t, "places", "tasca")).data.done === true && !(await waiting(A)).length, 40_000),
  );
  await A.ctx.close();
}

// 6. An answer that doesn't come: the page says that it is waiting.
{
  const A = await open(t, "ben");
  await A.p.evaluate(() => localStorage.clear());
  await A.p.route("**/api/at/*", async (r) => {
    await sleep(4000);
    await r.continue().catch(() => {});
  });
  const broken = (r) => r.abort();
  await A.p.route("**/api/blob/**", broken);
  await A.p.goto(page);
  ok("an address that is new here, on a slow connection: not an empty page", await A.says("#root", "Loading", 3000));
  ok("an address that is new here, on a slow connection: then the trip", await A.loaded());
  const seen = () =>
    A.p.evaluate(
      () =>
        [...document.querySelectorAll("#scroll .card img")].filter((x) => /** @type {any} */ (x).naturalWidth > 0)
          .length,
    );
  await A.until(() => !!document.querySelector("#scroll .card .ph"));
  await sleep(1000);
  const before = await seen();
  await A.p.unroute("**/api/blob/**", broken);
  await A.p.evaluate(() => dispatchEvent(new Event("online")));
  ok(
    "photos in the list that didn't come are there with the next connection",
    !before && (await until(async () => (await seen()) > 0, 5000)),
    `${before}, then ${await seen()}`,
  );
  // A photo whose upload hangs must not hold the form for ever: its Save button waits for it. (Two minutes are 1.2 s here.)
  await A.p.evaluate(() => {
    const real = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = (ms) => real(ms === 120_000 ? 1200 : ms);
  });
  await A.p.route("**/api/upload", () => {});
  await A.openPlace("tasca");
  await A.click("#edit");
  await A.has("#f");
  await A.p
    .locator('#f input[type="file"]')
    .first()
    .setInputFiles(new URL("./fixtures/photo-s.jpg", import.meta.url).pathname);
  ok(
    "an upload that hangs ends, and the form can be saved",
    (await A.until(() => /Uploading/.test(document.querySelector('#f button[type="submit"]')?.textContent || ""))) &&
      (await A.until(
        () => /** @type {any} */ (document.querySelector('#f button[type="submit"]'))?.disabled === false,
        undefined,
        8000,
      )),
  );
  await A.ctx.close();
}

// 7. A first visit loses the connection before the app is on the phone (here: without a service worker).
{
  const A = await open(t, "ben");
  await A.live();
  await A.ctx.setOffline(true);
  await A.click("#addBtn");
  ok(
    "a screen that can't come says so, and the app stays",
    (await A.says("#sheet", "Something went wrong")) && (await A.count("#app")) === 1,
    A.p.url(),
  );
  await A.back();
  ok("the Back button of a screen that can't come leads to the list", await A.has("#scroll .card", 5000));
  await A.openPlace("tasca");
  ok("places open after a screen that couldn't come", (await A.text(".dtitle")).includes("Tasca"));
  A.errors.splice(0, Infinity, ...A.errors.filter((x) => !/dynamically imported module/.test(x))); // that is what was tried here
  await A.ctx.close();
}

// 8. A language chosen without a connection.
{
  const A = await open(t, "mia", { worker: true });
  await hasWorker(A);
  await A.live();
  const shown = () => A.p.evaluate(() => document.documentElement.lang);
  const known = async () => (await A.api("GET", "docs?lang=en")).body.lang;
  await A.click("#menuPeople");
  await A.ctx.setOffline(true);
  await A.click('#sheet button[lang="ru"]');
  await until(async () => (await shown()) === "ru");
  await A.p.reload();
  await A.loaded();
  ok("offline, also after a new start: the chosen language", (await shown()) === "ru");
  // The server hears of it only after it has said which language it knows, and that answer comes last.
  await A.ctx.route("**/api/me", async (r) => {
    await sleep(700);
    await r.continue();
  });
  await A.ctx.route("**/api/docs?*", async (r) => {
    const response = await r.fetch();
    await sleep(1500);
    await r.fulfill({ response });
  });
  await A.ctx.setOffline(false);
  await A.live();
  await sleep(3000);
  ok(
    "online again it stays, and the person's other devices follow",
    (await until(async () => (await known()) === "ru")) && (await shown()) === "ru",
    `${await shown()}, server: ${await known()}`,
  );
  await A.ctx.unrouteAll({ behavior: "ignoreErrors" });
  // Two tabs: chosen in one, which is closed before there is a connection. The other one still shows the language before.
  const B = await tab(A);
  await B.p.goto(page);
  await B.loaded();
  await B.live();
  if (!(await A.count('#sheet button[lang="en"]'))) await A.click("#menuPeople");
  await A.ctx.setOffline(true);
  await A.click('#sheet button[lang="en"]');
  await until(async () => (await shown()) === "en");
  await A.p.close();
  await A.ctx.setOffline(false);
  const other = must(await t.api(t.owner, "POST", "people", { name: "Noa", role: "editor", lang: "en" }));
  must(await t.api(t.owner, "PATCH", "doc/places/tasca", { for: [other.person.id] })); // a name that tab doesn't know: it asks, and hears who it is
  ok(
    "the other tab tells which language was chosen, not its own",
    await until(async () => (await known()) === "en", 8000),
    await known(),
  );
  // Chosen offline by one person; then somebody else signs in on this phone, whose language it isn't.
  await B.p.reload();
  await B.loaded();
  await B.live();
  await B.click("#menuPeople");
  await A.ctx.setOffline(true);
  await B.click('#sheet button[lang="ru"]');
  await B.until(() => document.documentElement.lang === "ru");
  await B.p.goto("about:blank");
  await A.ctx.setOffline(false);
  await press(B, other.join);
  await B.loaded();
  await B.live();
  await sleep(1500);
  const noa = must(await t.api(t.owner, "GET", "people")).find((x) => x.name === "Noa");
  ok(
    "somebody else signs in here: their own language stays as it was",
    noa.lang === "en" && (await B.until(() => document.documentElement.lang === "en", undefined, 5000)),
    `${noa.lang}`,
  );
  await A.ctx.close();
}

{
  // …and its texts, when the server is busy at first while the phone says that it is online. (Half a minute is a second here.)
  const A = await fresh("mia");
  let busy = true;
  let asked = 0;
  await A.p.addInitScript(() => {
    const wait = window.setTimeout;
    /** @type {any} */ (window).setTimeout = (f, ms, ...x) => wait(f, ms === 30_000 ? 1000 : ms, ...x);
  });
  await A.p.route(/\/assets\/lang-sk/, (r) => {
    asked++;
    return busy ? r.fulfill({ status: 503, body: "busy" }) : r.continue();
  });
  await start(A);
  await A.click("#menuPeople");
  await A.click('#sheet button[lang="sk"]');
  await until(() => asked > 0);
  busy = false;
  ok(
    "a language's texts come later when the server was busy",
    await A.until(async () => {
      const c = await caches.open("tm-lang");
      return (await c.keys()).some((k) => /lang-sk/.test(k.url));
    }),
    `asked ${asked} times`,
  );
  // Photos that others change and remove.
  await A.toList();
  await until(async () => (await savedPhotos(A)) >= 80);
  await A.live();
  const photo = (await get(t, "places", "sample-1")).data.img.slice(6);
  const here = () =>
    A.p.evaluate(
      async ([id, p]) => (await (await caches.open(`tm-media-${id}`)).keys()).some((r) => r.url.includes(p)),
      [t.id, photo],
    );
  const shows = (await docs(t)).filter(
    (d) => d.col === "places" && !d.deleted && JSON.stringify(d.data).includes(photo),
  );
  ok("a photo is on the phone", await here(), `${shows.length} places show it`);
  for (const d of shows)
    must(
      await t.api(t.owner, "PATCH", `doc/places/${d.id}`, {
        ...(d.data.img ? { img: null } : {}),
        ...(d.data.imgs ? { imgs: null } : {}),
      }),
    );
  ok("no place shows it any more: it leaves the phone", await until(async () => !(await here()), 40_000));
  await A.ctx.close();
}

// 9. The saved map: another tab, a new version of the app, an area that has grown too big.
{
  const A = await open(t, "anna", { worker: true });
  const B = await tab(A);
  await hasWorker(A);
  await A.p.reload();
  await A.loaded();
  await B.p.goto(page);
  await B.loaded();
  // The map's files come when the test says so.
  let come = () => {};
  let gate = Promise.resolve();
  const hold = () => {
    gate = new Promise((r) => {
      come = () => r(undefined);
    });
  };
  await A.ctx.route(/\.pbf/, async (r) => {
    await gate;
    await r.fallback();
  });
  hold();
  await A.p.touchscreen.tap(200, 200);
  await A.toList(); // (that may have been a pin, and the new version would come back to its place)
  if (!(await A.count("#offPanel"))) await A.click("#offBtn");
  await A.click("#mapSave");
  await sleep(800);
  await A.p.evaluate(() => {
    /** @type {any} */ (window).__same = true;
    navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await sleep(1500);
  const same = () => A.p.evaluate(() => /** @type {any} */ (window).__same === true);
  ok("a new version waits while the map is being saved", (await same()) && (await A.count("#mapStop")) === 1);
  come();
  ok(
    "the new version comes when the map is saved",
    (await A.until(() => !(/** @type {any} */ (window).__same), undefined, 60_000)) &&
      (await A.loaded()) &&
      (await savedMapFiles(A)).some((f) => /"state":"saved"/.test(f)),
  );
  await B.click("#offBtn");
  await B.click("#mapRemove");
  await until(async () => !(await savedMapFiles(B)).length);
  await A.click("#offBtn");
  ok(
    "removed in another tab: this one offers to save it again",
    (await A.has("#mapSave")) && (await A.gone("#mapRemove")),
    await A.text("#offPanel"),
  );
  await B.p.reload();
  await B.loaded();
  hold();
  await A.click("#mapSave");
  await A.has("#mapStop");
  await sleep(500);
  await B.click("#offBtn");
  await B.click("#mapRemove");
  await until(async () => !(await savedMapFiles(B)).length);
  come();
  await A.gone("#mapStop", 60_000);
  ok(
    "removed while this tab was saving: it doesn't say that the map is saved",
    !(await A.toasts()).some((x) => /map is saved/.test(x)) &&
      !(await savedMapFiles(A)).length &&
      (await A.has("#mapSave")),
    JSON.stringify(await A.toasts()),
  );
  ok("saved", await saveMap(A));
  must(
    await t.api(t.owner, "PATCH", "doc/trip/config", {
      bounds: [
        [35, -12],
        [43, -5],
      ],
      offline: {
        bounds: [
          [36, -11],
          [42, -6],
        ],
      },
    }),
  );
  ok(
    "the trip's area grew too big to save: it says so",
    await A.says("#offPanel", "too big"),
    await A.text("#offPanel"),
  );
  await A.ctx.close();
}

// 10. Bringing in a trip on the home page: a new version must not break that off either. Here nothing but the page knows how far it is.
{
  const H = await keyDevice("the host", { worker: true });
  const host = await theHost();
  await H.ctx.addCookies(
    [...host.jar].map(([name, value]) => ({
      name,
      value,
      url: BASE.replace("http:", "https:"),
      secure: true,
      httpOnly: true,
      sameSite: /** @type {const} */ ("Lax"),
    })),
  );
  await H.p.goto(`${BASE}/#import`);
  await hasWorker(H);
  await H.p.reload();
  await H.has("#tripfile");
  let come = () => {};
  const gate = new Promise((r) => {
    come = () => r(undefined);
  });
  let sending = false;
  await H.ctx.route(/\/api\/import\?/, async (r) => {
    sending = true;
    await gate;
    await r.continue();
  });
  const file = await sampleArchive();
  await H.p.setInputFiles("#tripfile", {
    name: "trip.zip",
    mimeType: "application/zip",
    buffer: Buffer.from(await file.arrayBuffer()),
  });
  await H.click(".step .btn.big");
  await H.has(".pkcard", 40_000);
  const put = (state) =>
    H.p
      .evaluate((s) => {
        Object.defineProperty(document, "visibilityState", { get: () => s, configurable: true });
        document.dispatchEvent(new Event("visibilitychange"));
      }, state)
      .catch(() => {}); // (loaded again: the checks say so)
  await H.p.evaluate(() => {
    /** @type {any} */ (window).__same = true;
    navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));
  });
  await put("hidden");
  await sleep(1500);
  const same = () => H.p.evaluate(() => /** @type {any} */ (window).__same === true);
  ok("a new version waits while a trip is being made", (await same()) && (await H.count(".pkcard")) === 1);
  await put("visible");
  await H.clickText(".pkcard button", /Create my passkey/);
  await until(() => sending);
  await put("hidden");
  await sleep(1500);
  ok("a new version waits while a file is being brought in", (await same()) && (await H.says("h1", "Filling")));
  come();
  ok(
    "the file arrives whole although a new version waits",
    await H.says("h1", "Everything is in", 90_000),
    (await H.text("#root")).slice(0, 300),
  );
  await H.ctx.close();
}
await done();
