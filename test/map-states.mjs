// The map, the phone's position and the trip's days in the moments between two states: a second wish while the map still
// moves, an answer that comes too late, midnight, a phone in another time zone, a drawing context that is lost.
//   test/local.sh map-states
import {
  addPerson,
  browser,
  done,
  emptyTrip,
  fakeGps,
  gps,
  mapDrawn,
  must,
  ok,
  open,
  sampleTrip,
  sleep,
  until,
} from "./helpers.mjs";

const PHONE = { viewport: { width: 390, height: 844 } };
const LISBON = {
  center: { lat: 38.711, lng: -9.139 },
  bounds: [
    [38.65, -9.25],
    [38.8, -9.05],
  ],
};
const view = (d) =>
  d.p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    const c = m.getCenter();
    return { lat: c.lat, lng: c.lng, zoom: m.getZoom(), min: m.getMinZoom() };
  });
/** Until the map has stood still for a while. */
const rest = async (d) => {
  let was = "";
  await until(async () => {
    const now = JSON.stringify(await view(d));
    const same = now === was;
    was = now;
    if (!same) await sleep(500);
    return same;
  });
  return view(d);
};
/** How far a point is from the middle of the free part of the map, sideways, in pixels. */
const offMiddle = (d, lat, lng) =>
  d.p.evaluate(
    ([a, b]) => Math.abs(/** @type {any} */ (window).__map.latLngToContainerPoint([a, b]).x - innerWidth / 2),
    [lat, lng],
  );
const click = (sel) => /** @type {any} */ (document.querySelector(sel))?.click();

const t = await sampleTrip();
const places = Object.fromEntries(
  must(await t.api(t.owner, "GET", "docs"))
    .docs.filter((x) => x.col === "places")
    .map((x) => [x.id, x.data]),
);

/* ---------- two wishes, one after the other ---------- */
const A = await open(t, "anna", PHONE);
await rest(A);
await A.p.evaluate(() => /** @type {any} */ (window).__map.setZoom(13.5, { animate: false }));
await A.p.evaluate(click, '[data-id="tasca"]');
await A.until(() => /** @type {any} */ (window).__map.getZoom() !== 13.5);
await A.p.evaluate(() => {
  location.hash = "#place/pastelaria";
});
await A.has(".dtitle");
await rest(A);
ok(
  "a place opened while the map still zooms to another one is in the middle",
  (await offMiddle(A, places.pastelaria.lat, places.pastelaria.lng)) < 5,
  `${await offMiddle(A, places.pastelaria.lat, places.pastelaria.lng)} px off`,
);
await A.toList();
await rest(A);
// typed a word, and opened a place before the map has shown what was found
await A.click("#sOpen");
await A.has("#tq");
await A.p.fill("#tq", "a");
await A.p.evaluate(click, '[data-id="tasca"]');
await A.has(".dtitle");
await sleep(1000);
const s = await rest(A);
ok(
  "a search doesn't take the map away from the place that was opened meanwhile",
  (await offMiddle(A, places.tasca.lat, places.tasca.lng)) < 5 && s.zoom >= 16,
  `${await offMiddle(A, places.tasca.lat, places.tasca.lng)} px off, zoom ${s.zoom}`,
);
await A.ctx.close();

/* ---------- the phone's position ---------- */
const G = await open(t, "anna", { ...PHONE });
await fakeGps(G.ctx);
await G.p.evaluate((id) => localStorage.setItem(`tm.${id}.locOn`, "1"), t.id);
await G.p.reload();
await G.loaded();
await rest(G);
const loc = () =>
  G.p.evaluate(() => {
    const b = document.querySelector("#locBtn");
    const m = document.querySelector("#meDot");
    return `${b?.classList.contains("on") ? "on" : b?.classList.contains("wait") ? "wait" : "off"} ${m ? (m.classList.contains("old") ? "old" : "dot") : "none"}`;
  });
const SPOT = [38.7139, -9.1394];
ok(
  "it was on last time: it looks again by itself",
  await until(async () => (await loc()) === "wait none"),
  await loc(),
);
await G.click("#locBtn");
await gps(G, ...SPOT);
await rest(G);
ok(
  "a tap while it still looks is kept: the map then goes there",
  (await loc()) === "on dot" && (await offMiddle(G, SPOT[0], SPOT[1])) < 5,
  `${await loc()}, ${await offMiddle(G, SPOT[0], SPOT[1])} px off`,
);
await G.p.evaluate(() => /** @type {any} */ (window).__gps.fail(3));
ok(
  "no position any more: the dot says that it is an old one",
  await until(async () => (await loc()) === "on old", 3000),
  await loc(),
);
await gps(G, ...SPOT);
ok(
  "the dot is itself again with the next position",
  await until(async () => (await loc()) === "on dot", 3000),
  await loc(),
);
await gps(G, 38.9, -9.9);
await sleep(200);
const outside = await loc();
await gps(G, ...SPOT);
await sleep(200);
ok(
  "one reading outside the trip's area hides the dot, and the next one inside shows it again",
  outside === "wait none" && (await loc()) === "on dot",
  `${outside}, then ${await loc()}`,
);
await gps(G, 38.9, -9.9);
await sleep(200);
await G.click("#locBtn");
ok(
  "outside, a tap turns it off",
  (await until(async () => (await loc()) === "off none", 3000)) &&
    (await G.p.evaluate(() => /** @type {any} */ (window).__gps.watches.size)) === 0,
  await loc(),
);
await G.click("#locBtn");
await until(async () => (await loc()).startsWith("wait"));
await G.click("#locBtn");
ok(
  "a phone that never answers: a second tap gives up",
  await until(async () => (await loc()) === "off none", 3000),
  await loc(),
);
const from = () => G.text("#distFrom");
const stay = await from();
await G.p.evaluate(() => /** @type {any} */ (window).__map.setZoom(13, { animate: false }));
await G.click("#locBtn");
await gps(G, ...SPOT, 5000);
const rough = await rest(G);
ok("a position that is only roughly known is no start for distances", (await from()) === stay, await from());
ok("the map shows the whole circle that a rough position may be in", rough.zoom < 13.5, `zoom ${rough.zoom}`);
await gps(G, ...SPOT, 20);
await sleep(300);
ok("distances start from the phone once its position is exact", (await from()) !== stay, await from());
await G.click("#locBtn");

/* ---------- meeting points ---------- */
await G.click("#meetBtn");
await G.click("#meetGps");
await G.click("#meetPick");
await G.has("#pickHint");
await sleep(500);
const picked = await G.p.evaluate(() => {
  const m = /** @type {any} */ (window).__map;
  const p = m.containerPointToLatLng([200, 300]);
  m.fire("click", { latlng: p, containerPoint: m.latLngToContainerPoint(p) });
  return p;
});
await G.until(
  () => document.querySelector("#meetShare") && !(/** @type {any} */ (document.querySelector("#meetShare")).disabled),
);
await gps(G, 38.7, -9.2);
await sleep(200);
// …and once more to choose another point, but then the first one is shared after all
await G.click("#meetPick");
await G.has("#pickHint");
await G.click("#meetShare");
await G.has(".meetbar");
ok("shared: the map waits for no point any more", await G.gone("#pickHint", 3000));
const shared = must(await t.api(t.owner, "GET", "docs")).docs.find((x) => x.col === "meet" && x.data)?.data;
ok(
  "a point picked on the map is what is shared, not the phone's position that comes later",
  !!shared && Math.abs(shared.lat - picked.lat) < 1e-4 && Math.abs(shared.lng - picked.lng) < 1e-4,
  JSON.stringify([shared?.lat, shared?.lng, picked]),
);
const label = () =>
  G.p.evaluate(() => {
    const m = document.querySelector(".meetpin")?.parentElement;
    return `${m?.getAttribute("aria-label")} | ${m?.textContent}`;
  });
await G.has(".meetpin");
const english = await label();
await G.click("#menuPeople");
await G.clickText(".langsel button", /^Русский$/);
await G.until(() => document.documentElement.lang === "ru");
ok(
  "a meeting point's name on the map follows the language",
  await until(async () => !(await label()).includes("Meet here"), 5000),
  `${english} → ${await label()}`,
);
await G.ctx.close();
// It ends while its page is open.
const M = await open(t, "anna", PHONE);
await M.p.clock.install();
await M.p.reload();
await M.loaded();
await M.click(".meetbar .meetrow");
await M.has(".meet-open");
await M.p.clock.fastForward(4 * 3600_000);
await M.gone(".meet-open");
ok(
  "a meeting point that ends while it is open: heading and page say the same",
  (await M.until(() => !document.querySelector(".meetpin"))) &&
    (await M.count("#meetShare")) === 1 &&
    !(await M.texts("h2")).includes("Встречаемся здесь"),
  `${(await M.texts("h2")).join()} with ${await M.count("#meetShare")} form`,
);
await M.ctx.close();

/* ---------- choosing a point ---------- */
const C = await open(t, "anna", PHONE);
await rest(C);
/** The spot of the map at a point of the screen. */
const spotAt = (x, y) =>
  C.p.evaluate(
    ([a, b]) => {
      const p = /** @type {any} */ (window).__map.containerPointToLatLng([a, b]);
      return [p.lat, p.lng];
    },
    [x, y],
  );
const underCross = async () => {
  const c = await C.p.locator(".crosshair").boundingBox();
  return spotAt(c.x + c.width / 2, c.y + c.height / 2);
};
const metres = (a, b) => Math.hypot((a[0] - b[0]) * 111_000, (a[1] - b[1]) * 87_000);
await C.p.evaluate(() => /** @type {any} */ (window).__map.setZoom(15, { animate: false }));
const before = await view(C);
const looked = await spotAt(195, 230); // the middle between the chips and the drawer
await C.click("#addBtn");
await C.click("#f-pick");
await C.has(".crosshair");
await rest(C);
const off = metres(looked, await underCross());
ok("choosing starts at the part of the map one was looking at", off < 200, `${Math.round(off)} m off`);
const clear = await C.p.evaluate(() => {
  const box = (s) => document.querySelector(s).getBoundingClientRect();
  const apart = (a, b) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
  const bar = box(".pickbar");
  return [".crosshair", "#locBtn", ".mapcredits", "#sheet"].filter((s) => !apart(bar, box(s)));
});
ok("the bar with its buttons covers nothing", !clear.length, clear.join());
await C.click("#pinCancel");
await C.gone(".crosshair");
const after = await rest(C);
ok(
  "Cancel: the map is where it was",
  metres([before.lat, before.lng], [after.lat, after.lng]) < 5,
  JSON.stringify([before, after]),
);
await C.click("#f-pick");
await C.has(".crosshair");
ok(
  "a message leaves the bar's buttons free",
  await C.p.evaluate(async () => {
    const app = document.querySelector("#app");
    const message = app.appendChild(document.createElement("div"));
    message.className = "toast";
    message.textContent = "Photos saved for offline";
    const free =
      message.getBoundingClientRect().bottom <= document.querySelector(".pickbar").getBoundingClientRect().top;
    message.remove();
    return free;
  }),
);
await C.click("#pinCancel");
await C.gone(".crosshair");
await rest(C);
// A spot at the very edge of the trip's area can come under the crosshair too.
await C.click("#f-pick");
await C.has(".crosshair");
const north = await C.p.evaluate(
  () =>
    /** @type {any} */ (window).__map.options.maxBounds.getNorth?.() ??
    /** @type {any} */ (window).__map.options.maxBounds[1][0],
);
await C.p.evaluate(() => /** @type {any} */ (window).__map.panBy([0, -100000], { animate: false }));
await rest(C);
const edge = await underCross();
ok("the area's edge can come under the crosshair", Math.abs(edge[0] - north) < 0.001, `${edge[0]} of ${north}`);
await C.click("#pinCancel");
await C.ctx.close();

/* ---------- plus and minus, with a mouse ---------- */
const Z = await open(t, "anna", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } });
await rest(Z);
/** The spot in the middle of what the list leaves free, and the zoom. */
const free = () =>
  Z.p.evaluate(() => {
    const map = /** @type {any} */ (window).__map;
    const { lat, lng } = map.containerPointToLatLng([(440 + innerWidth) / 2, (120 + innerHeight - 40) / 2]);
    return { at: [lat, lng], zoom: map.getZoom() };
  });
const start = await free();
await Z.click("#zoomIn");
await rest(Z);
const near = await free();
ok("plus zooms in", near.zoom === start.zoom + 1, `${start.zoom} to ${near.zoom}`);
ok(
  "what is in the middle beside the list stays there",
  metres(start.at, near.at) < 5,
  `${metres(start.at, near.at)} m`,
);
await Z.p.evaluate(() => {
  const map = /** @type {any} */ (window).__map;
  map.setZoom(map.getMinZoom(), { animate: false });
});
const far = await view(Z);
await Z.click("#zoomOut");
await rest(Z);
const still = await view(Z);
ok("minus does nothing when it is as far out as it goes", far.zoom === still.zoom && far.lng === still.lng);
await Z.ctx.close();

/* ---------- a trip without an area, or without positions ---------- */
const bare = await emptyTrip({ name: "No area", owner: "Olga" });
for (const [id, cat, lat, lng] of /** @type {[string, string, number, number][]} */ ([
  ["one", "food", 38.71, -9.14],
  ["two", "food", 38.72, -9.13],
  ["three", "sight", 38.73, -9.15],
]))
  must(await bare.api(bare.owner, "PUT", `doc/places/${id}`, { name: id, cat, lat, lng }));
const N = await open(bare, "owner", { ...PHONE, cards: 3 });
await N.has('[data-id="one"]');
await rest(N);
await N.clickText(".chips button", /^Food|Food$/);
const food = await rest(N);
ok(
  "no area yet: a filter shows its places, not half the world",
  food.zoom > 12 && Math.abs(food.lat - 38.715) < 0.1,
  JSON.stringify(food),
);
// a category gets its own colour, or is new
const at = (d, id) =>
  d.p.evaluate((x) => {
    const p = /** @type {any} */ (window).__pinPts().find((m) => m.id === x);
    const cv = /** @type {any} */ (document.querySelector(".leaflet-pins-pane canvas"));
    const r = cv.getBoundingClientRect();
    const k = cv.width / r.width;
    return (
      p &&
      [
        ...cv
          .getContext("2d")
          .getImageData(Math.round((p.x - r.left - (p.dot ? 0 : 8)) * k), Math.round((p.y - r.top) * k), 1, 1).data,
      ]
        .slice(0, 3)
        .join()
    );
  }, id);
must(
  await bare.api(bare.owner, "PATCH", "doc/trip/config", {
    categories: { food: { color: "#00aa55" }, caves: { name: "Caves", icon: "hut", color: "#aa00aa" } },
  }),
);
ok(
  "a category's new colour is on its pins at once",
  await until(async () => (await at(N, "one")) === "0,170,85", 5000),
  String(await at(N, "one")),
);
await N.click("#menuBtn");
await N.click("#homeBtn");
ok(
  "“Where I stay” without any: the form to add one",
  await N.until(() => /** @type {any} */ (document.querySelector("#f-cats input:checked"))?.value === "stay"),
);
await N.toList();
const { id: guest } = await addPerson(bare, "Vic", "viewer");
const V = await open(bare, guest, { ...PHONE, cards: 3 });
await V.click("#menuBtn");
await V.click("#homeBtn");
const none = await rest(V);
await V.ctx.close();
ok(
  "“Where I stay” without any, for who can't add one: the places, not a spot in the desert",
  Math.abs(none.lat - 38.72) < 0.2,
  JSON.stringify(none),
);
ok(
  "“Where I stay” without any: no distance from there",
  !/km|walk/.test((await N.texts("#scroll .card")).join()),
  (await N.texts("#scroll .card, #distFrom")).join(" / "),
);
await N.ctx.close();

const nowhere = await emptyTrip({ name: "No positions", owner: "Olga", config: { title: "No positions", ...LISBON } });
must(await nowhere.api(nowhere.owner, "PUT", "doc/places/later", { name: "Later", cat: "food" }));
const P = await open(nowhere, "owner", { ...PHONE, cards: 1 });
await P.has('[data-id="later"]');
await rest(P); // (cards: the grey ones of a list that still loads count too)
const lost = await P.p.evaluate(() => {
  const { x, y } = /** @type {any} */ (window).__map.latLngToContainerPoint([38.711, -9.139]);
  return { x, y, width: innerWidth, drawer: document.querySelector("#grab")?.getBoundingClientRect().top || 0 };
});
ok(
  "places without a position yet: the trip's middle is in the middle of the map that the drawer leaves free",
  Math.abs(lost.x - lost.width / 2) < 20 && Math.abs(lost.y - lost.drawer / 2) < lost.drawer / 5,
  JSON.stringify(lost),
);
must(await nowhere.api(nowhere.owner, "PATCH", "doc/places/later", { lat: 38.78, lng: -9.07 }));
ok(
  "the map goes to the first place that gets a position",
  await until(
    async () =>
      (await P.p.evaluate(() =>
        /** @type {any} */ (window)
          .__pinPts()
          .some((m) => m.x > 0 && m.x < innerWidth && m.y > 80 && m.y < innerHeight / 2),
      )) && (await view(P)).zoom >= 14,
    5000,
  ),
  JSON.stringify(await view(P)),
);
await P.ctx.close();

/* ---------- days ---------- */
// The trip is in Auckland, 13 hours ahead in April's first days; the phone is in New York. There it is still the 3rd, here the 4th.
const days = await emptyTrip({
  name: "Days",
  owner: "Olga",
  config: {
    title: "Days",
    start: "2027-04-02",
    end: "2027-04-08",
    tz: "Pacific/Auckland",
    center: { lat: -36.85, lng: 174.76 },
    bounds: [
      [-37.1, 174.5],
      [-36.6, 175],
    ],
  },
});
for (const [id, from, to, lat] of /** @type {[string, string, string, number][]} */ ([
  ["first", "2027-04-02", "2027-04-04", -36.85],
  ["second", "2027-04-04", "2027-04-05", -36.9],
  ["third", "2027-04-05", "2027-04-08", -36.8],
]))
  must(await days.api(days.owner, "PUT", `doc/places/${id}`, { name: id, cat: "stay", from, to, lat, lng: 174.76 }));
must(await days.api(days.owner, "PUT", "doc/places/cafe", { name: "Cafe", cat: "food", lat: -36.86, lng: 174.77 }));
/** Every stay that was the home, from the page's start on. */
const homes = (ctx) =>
  ctx.addInitScript(() => {
    const seen = /** @type {any} */ (window.__homes = []);
    new MutationObserver(() => {
      const x = document.querySelector(".home.mine")?.closest(".leaflet-marker-icon")?.getAttribute("title");
      if (x && seen.at(-1) !== x) seen.push(x);
    }).observe(document, { childList: true, subtree: true });
  });
const D = await open(days, "owner", { ...PHONE, cards: 1, timezoneId: "America/New_York" });
await homes(D.ctx);
await D.p.clock.install({ time: new Date("2027-04-03T18:00:00Z") });
await D.p.reload();
await D.has('[data-id="cafe"]');
await D.live();
const home = () =>
  D.p.evaluate(() => document.querySelector(".home.mine")?.closest(".leaflet-marker-icon")?.getAttribute("title"));
const day = () => D.text(".headtext .small");
ok(
  "on check-in day the home is the new stay, by the trip's clock and not the phone's",
  (await home()) === "second",
  String(await home()),
);
ok(
  "the home is the new stay from the first moment of check-in day on, not after another one",
  (await D.p.evaluate(() => /** @type {any} */ (window).__homes)).join() === "second",
  (await D.p.evaluate(() => /** @type {any} */ (window).__homes)).join(),
);
ok("the day of the trip goes by the trip's clock too", (await day()).includes("Day 3 of 7"), await day());
await D.p.clock.fastForward((18 * 60 - 1) * 60_000);
await D.p.clock.runFor(3 * 60_000); // (to two minutes past midnight in Auckland, which put its clock back that night)
ok(
  "midnight at the trip passes while the app is open: the home moves",
  await until(async () => (await home()) === "third", 5000),
  String(await home()),
);
ok(
  "midnight at the trip passes while the app is open: the day of the trip changes too",
  await until(async () => (await day()).includes("Day 4 of 7"), 5000),
  await day(),
);
await D.ctx.close();

/* ---------- the drawing context is lost, and comes back ---------- */
const W = await open(t, "anna", { ...PHONE, colorScheme: "light" });
ok("the map is drawn", await mapDrawn(W, 60_000));
await W.p.evaluate(() => {
  const c = /** @type {any} */ (window).__gl.getCanvas();
  /** @type {any} */ (window).__lose = c.getContext("webgl2").getExtension("WEBGL_lose_context");
  /** @type {any} */ (window).__lose.loseContext();
});
await W.until(() => !(/** @type {any} */ (window).__gl.style));
await W.p.evaluate(() => /** @type {any} */ (window).__map.panBy([60, 0]));
await W.p.emulateMedia({ colorScheme: "dark" });
await sleep(300);
await W.p.evaluate(() => /** @type {any} */ (window).__lose.restoreContext());
ok("a map that lost its context is drawn again", await mapDrawn(W, 30_000));
const ground = () =>
  W.p.evaluate(
    () =>
      /** @type {any} */ (window).__gl.getStyle()?.layers.find((l) => l.id === "background")?.paint["background-color"],
  );
ok(
  "a map that lost its context is drawn the way the phone looks by now",
  await until(async () => (await ground()) === "#2c3a52", 5000),
  String(await ground()),
);
await W.ctx.close();

/* ---------- the browser starts its graphics again, as it does when memory is short: every canvas is empty then ---------- */
const Gpu = await open(t, "anna", { ...PHONE });
/** How many pixels of the pins' canvas are painted. */
const painted = () =>
  Gpu.p.evaluate(() => {
    const canvas = /** @type {HTMLCanvasElement} */ (document.querySelector(".leaflet-pins-pane canvas"));
    const { data } = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height);
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]) n++;
    return n;
  });
await mapDrawn(Gpu, 60_000);
/** Until it no longer changes. */
const settled = async () => {
  let last = -1;
  await until(async () => {
    const now = await painted();
    const same = now > 0 && now === last;
    last = now;
    await sleep(300);
    return same;
  }, 15_000);
  return last;
};
const pinsBefore = await settled();
await Gpu.p.evaluate(() => {
  /** @type {any} */ (window).__lost = 0;
  document.querySelector("#map").addEventListener("webglcontextlost", () => /** @type {any} */ (window).__lost++, true);
});
const chrome = await browser.newBrowserCDPSession();
await chrome.send("Browser.crashGpuProcess").catch(() => {}); // (its answer can get lost with it)
ok("the graphics are lost", await Gpu.until(() => /** @type {any} */ (window).__lost > 0, 15_000));
ok(
  "the pins come back by themselves when the browser's graphics start again, all of them",
  await until(async () => (await painted()) === pinsBefore, 15_000),
  `${await painted()} of ${pinsBefore} pixels`,
);
await done();
