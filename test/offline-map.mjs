// The map without a connection: saved only when the person asks, drawn from the phone's own copy, removed on request, and
// the list works even if there is no map at all.   test/local.sh offline-map
import { OFFLINE } from "../lib/geo.ts";
import {
  done,
  mapDrawn,
  ok,
  open,
  openMapPanel,
  sampleTrip,
  saveMap,
  savedMapFiles,
  sleep,
  until,
} from "./helpers.mjs";

const t = await sampleTrip();
const K = await open(t, "anna", { worker: true });
// Every text of the button, from the start on.
await K.p.addInitScript(() => {
  const all = /** @type {any} */ (window.__sizes = /** @type {string[]} */ ([]));
  new MutationObserver(() => {
    const now = /\d+ MB/.exec(document.querySelector("#offBtn")?.textContent || "")?.[0];
    if (now && !all.includes(now)) all.push(now);
  }).observe(document, { childList: true, subtree: true, characterData: true });
});
await K.p.reload();
const kept = () => savedMapFiles(K);
const zooms = () => new Set(K.outside.tiles.map((p) => Number(/\/(\d+)\/\d+\/\d+\.\w+$/.exec(p)?.[1])));

ok("the map is drawn", await mapDrawn(K, 60_000));
ok(
  "who made the map is written on it, with links",
  await K.until(() => {
    const hrefs = [...document.querySelectorAll("#map a, .mapcredits a, .leaflet-control-attribution a")]
      .map((a) => /** @type {any} */ (a).href)
      .join();
    return /openfreemap\.org/.test(hrefs) && /openstreetmap\.org\/copyright/.test(hrefs);
  }),
);
await sleep(1000);
ok("looking at the map saves nothing", !(await kept()).length);

// Only what the browser had asked for so far, then the save.
const before = K.outside.tiles.length;
await openMapPanel(K);
await K.has("#offPanel");
ok("the panel's title has the focus", await K.until(() => document.activeElement?.id === "offTitle"));
ok(
  "the button and the panel name the same size, and it doesn't change any more",
  await K.until(() => {
    const [a, b] = ["#offBtn", "#offPanel"].map(
      (s) => /\d+ MB/.exec(document.querySelector(s)?.textContent || "")?.[0],
    );
    return !!a && a === b;
  }),
);
await K.ctx.setOffline(true);
ok(
  "without a connection there is nothing to press, and the panel says why",
  (await K.says("#offPanel", "Connect to the internet to save the map")) &&
    (await K.until(() => /** @type {any} */ (document.querySelector("#mapSave")).disabled)),
);
await K.ctx.setOffline(false);
ok(
  "back online it can be saved",
  await K.until(() => !(/** @type {any} */ (document.querySelector("#mapSave")).disabled)),
);
await K.p.focus("#offTitle");
ok("the panel says how much it is", /\d+ MB/.test(await K.text("#offPanel")), await K.text("#offPanel"));
const said = await K.p.evaluate(() => /** @type {any} */ (window).__sizes);
ok("no other size was named before it", said.length === 1, said.join(", "));
let busy = 0;
let most = 0;
K.ctx.on("request", (r) => {
  if (/\.pbf$/.test(r.url())) most = Math.max(most, ++busy);
});
for (const e of /** @type {const} */ (["requestfinished", "requestfailed"]))
  K.ctx.on(e, (r) => {
    if (/\.pbf$/.test(r.url())) busy--;
  });
const isPart = /\.pbf$/;
await K.ctx.route(isPart, async (route) => {
  await sleep(3000);
  await route.fallback().catch(() => {});
});
await K.click("#mapSave");
await until(() => busy > 0);
await K.click("#mapStop");
ok("stopped half-way: the button says to finish it", await K.says("#offBtn", "Finish saving the map"));
await K.ctx.unroute(isPart);
await K.click("#offBtn");
await K.gone("#offPanel");
ok("saved", await saveMap(K), await K.text("#offPanel"));
ok(
  "after Save the keyboard is still in the panel",
  await K.until(() => !!document.activeElement?.closest("#offPanel")),
);
await K.p.keyboard.press("Escape");
ok(
  "Escape closes the panel also then; its button is gone with it, so the focus is on the menu, where the panel is now",
  (await K.gone("#offPanel, #offBtn", 3000)) && (await K.until(() => document.activeElement?.id === "menuBtn")),
);
const files = await kept();
const asked = K.outside.tiles.slice(before);
ok(
  `within the terms: at most ${OFFLINE.maxTiles} tiles, ${OFFLINE.parallel} at a time, zooms ${OFFLINE.minZoom} to ${OFFLINE.maxZoom}`,
  files.length > 20 &&
    asked.length <= OFFLINE.maxTiles &&
    most <= OFFLINE.parallel + 2 &&
    Math.min(...zooms()) >= OFFLINE.minZoom - 1 &&
    Math.max(...zooms()) <= OFFLINE.maxZoom,
  `${files.length} files, ${most} at a time, zooms ${[...zooms()].sort((a, b) => a - b).join()}`,
);
ok("kept without the provider's dated address, which changes", !files.some((f) => /2027/.test(f)), files[0]);

// Flight mode, and a fresh start of the app.
await K.ctx.setOffline(true);
K.outside.down = true;
await K.p.reload();
ok("offline: the app opens and draws the map from the phone", (await K.loaded()) && (await mapDrawn(K, 60_000)));
await K.p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7105, -9.139], 13, { animate: false }));
ok("offline: the map is drawn from the phone also after moving to another zoom", await mapDrawn(K, 60_000));
await K.ctx.setOffline(false);
K.outside.down = false;

// Removing gives the space back. (Another trip's saved map stays: test/two-trips.mjs.)
// The look at what is saved, when the panel opens, may answer only after that: it must not say "saved" again.
if (await K.count("#offPanel")) await K.click("#offBtn");
await K.p.evaluate(() => {
  const real = caches.match.bind(caches);
  let first = true;
  caches.match = async (/** @type {any} */ ...a) => {
    const slow = first;
    first = false;
    const r = await real(.../** @type {[any]} */ (a));
    if (slow)
      await new Promise((go) => {
        setTimeout(go, 1000);
      });
    return r;
  };
});
await openMapPanel(K);
await K.click("#mapRemove");
ok("removed on request", (await until(async () => !(await kept()).length)) && (await K.has("#mapSave")));
await sleep(1500);
ok(
  "after the map was removed, the panel doesn't say again that it is saved",
  !(await K.count("#mapRemove")) && (await K.count("#mapSave")) === 1,
  await K.text("#offPanel"),
);
await K.ctx.close();

// A browser without a service worker (inside another app): the page itself could not open without a connection.
const N = await open(t, "mia");
await openMapPanel(N);
ok(
  "a browser that can't open the app offline says so, and offers no save",
  (await N.says("#offPanel", "can’t open the trip without a connection")) && (await N.gone("#mapSave")),
  await N.text("#offPanel"),
);
await N.ctx.close();
// An iPhone in the browser: the app on its home screen has a store of its own.
const I = await open(t, "ben", { model: "iPhone 15", worker: true });
await openMapPanel(I);
ok("on an iPhone in the browser: first the home screen", await I.says("#offPanel", "home screen"));
await I.ctx.close();

// The map service is down on a new phone: everything but the map works.
const L = await open(t, "ben", { model: "iPhone 15" });
L.outside.down = true;
await L.p.reload();
ok("without the map service, the list and the places work", await L.loaded());
await L.openPlace("tasca");
ok("without the map service, a place opens", (await L.text(".dtitle")).includes("Tasca"));
// The smallest phone: the panel takes the drawer's room, and gives it back.
const S = await open(t, "anna", { worker: true, viewport: { width: 320, height: 560 } });
const drawer = () => S.p.evaluate(() => document.querySelector("#sheet").getBoundingClientRect().top);
await S.has("#offBtn");
const stood = await drawer();
await S.click("#offBtn");
await S.has("#offPanel");
ok("on a small phone the drawer makes room for the panel", await until(async () => (await drawer()) > stood + 100));
await S.p.keyboard.press("Escape");
ok(
  "closed, the drawer stands where it was",
  (await S.gone("#offPanel")) && (await until(async () => Math.abs((await drawer()) - stood) < 2)),
);
await done();
