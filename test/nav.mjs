// Going into something and back: the map and the drawer are as they were, the address names the open place, and nothing on
// the screen leads away from a form by accident. Also what the list offers when it holds nothing, and what a finger beside a
// house means.   test/local.sh nav
import { BASE, done, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t, "anna", { viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
const { p } = A;
await A.live();
await A.click("#hintx").catch(() => {});

/** Where the map is: the middle and the zoom. */
const map = () =>
  p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    const { lat, lng } = m.getCenter();
    return { lat, lng, zoom: m.getZoom() };
  });
const same = (a, b) =>
  Math.abs(a.lat - b.lat) < 2e-4 && Math.abs(a.lng - b.lng) < 2e-4 && Math.abs(a.zoom - b.zoom) < 0.01;
/** Until it is there, and stays. */
const rests = (at) => until(async () => same(await map(), at) && (await sleep(250), same(await map(), at)), 5000);
const drawer = () => p.evaluate(() => Math.round(document.querySelector("#sheet").getBoundingClientRect().top));
const isAt = (top) =>
  until(
    async () => Math.abs((await drawer()) - top) < 4 && (await sleep(150), Math.abs((await drawer()) - top) < 4),
    5000,
  );
const phoneBack = () => p.goBack().catch(() => {});

/* ---------- the map ---------- */
await p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7135, -9.1405], 14, { animate: false }));
const start = await map();
const half = await drawer();
await A.openPlace("tasca");
ok("a place that is opened moves the map to it", await until(async () => !same(await map(), start)));
await A.back();
ok("Back: the map is where it was", await rests(start), JSON.stringify(await map()));
await A.openPlace("tasca");
await until(async () => !same(await map(), start));
await A.openPlace("tasca").catch(() => {});
await phoneBack();
ok("the phone's own Back does the same", await rests(start));
await A.openPlace("pastelaria");
await until(async () => !same(await map(), start));
const cdp = await A.ctx.newCDPSession(p);
const touch = (type, x = 0, y = 0) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
await sleep(600);
await touch("touchStart", 200, 250);
for (let i = 1; i <= 12; i++) {
  await touch("touchMove", 200 - i * 8, 250 + i * 4);
  await sleep(16);
}
await touch("touchEnd");
await sleep(400);
const moved = await map();
await A.back();
await sleep(500);
ok("a map that was moved by hand meanwhile stays there", same(await map(), moved) && !same(moved, start));

/* ---------- the drawer ---------- */
const settle = (snap) =>
  p.evaluate((k) => {
    const h = /** @type {any} */ (document.querySelector("#handle"));
    h.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
  }, snap);
const SCREENS = /** @type {[string, () => Promise<any>][]} */ ([
  ["the trip info", () => A.click("#tripBtn2")],
  ["the settings", () => A.click("#adminBtn")],
  ["People", () => A.click("#menuPeople")],
  ["where to meet", () => A.click("#meetBtn")],
  ["a new place", () => A.click("#addBtn")],
]);
for (const [what, go] of SCREENS) {
  await go();
  await A.has("#back");
  await until(async () => (await drawer()) < 100);
  await A.back();
  ok(
    `Back from ${what}: the drawer is half open, as it was`,
    (await A.gone("#back")) && (await isAt(half)),
    `${await drawer()}`,
  );
}
await A.openPlace("tasca");
await settle("Home");
await until(async () => (await drawer()) < 100);
await A.back();
ok("Back from a place that was pulled up: half open too", await isAt(half));
await settle("End");
await until(async () => (await drawer()) > 700);
const closed = await drawer();
await A.click("#tripBtn2");
await A.has("#back");
await A.back();
ok("a drawer that was closed is closed again", await isAt(closed), `${await drawer()}`);
await settle("Home");
await until(async () => (await drawer()) < 100);
const full = await drawer();
await A.click("#sOpen");
await p.fill("#tq", "tasca");
await until(async () => (await drawer()) < 100);
await A.openPlace("tasca");
await isAt(half);
await A.back();
ok("back on what a search found: as high as it was", (await A.has(".top.searching")) && (await isAt(full)));
await A.click("#tqx");
ok("the search closed: as before it", await isAt(full));
await settle("ArrowDown");
await isAt(half);

/* ---------- the address ---------- */
const hash = () => new URL(p.url()).hash;
await A.openPlace("tasca");
ok("the address names the open place", (await until(() => hash() === "#place/tasca")) === true, p.url());
await p.reload();
ok("loading the page again comes back to it", await A.says(".dtitle", "Tasca"));
await sleep(600);
await phoneBack();
ok(
  "Back then leads to the list, with a clean address",
  (await A.gone(".dtitle")) && hash() === "" && p.url().startsWith(BASE),
);
await sleep(500);
await p.goForward().catch(() => {});
ok("Forward opens the place again", await A.says(".dtitle", "Tasca"));
await A.back();
await A.gone(".dtitle");
await sleep(600);
ok("closed in the app: the address is clean, and it stays closed", hash() === "" && !(await A.count(".dtitle")));

/* ---------- nothing above a form leads away ---------- */
const before = await map();
const seen = (sel) =>
  p.evaluate(
    (s) => !!(/** @type {any} */ (document.querySelector(s))?.checkVisibility({ visibilityProperty: true })),
    sel,
  );
ok("over the list there are chips", await seen("#chips .chip"));
for (const [what, go] of SCREENS) {
  await go();
  await A.has("#back");
  ok(
    `${what}: no chips, search or filters above it`,
    await until(async () => !(await seen("#chips .chip")) && !(await seen("#sOpen")) && !(await seen("#fOpen")), 2000),
  );
  await A.toList();
}
ok(
  "they are back over the list, and the map hasn't moved",
  (await until(() => seen("#chips .chip"), 2000)) && same(await map(), before),
);

/* ---------- nothing found ---------- */
await A.click("#sOpen");
await p.fill("#tq", "Café Imaginário");
await A.has("#addSought");
ok(
  "a search that finds nothing offers to add it",
  (await A.text("#addSought")) === "Add “Café Imaginário” as a new place",
);
await A.click("#addSought");
await A.has("#f-name");
ok(
  "the form has the name, and the category it speaks of",
  (await p.inputValue("#f-name")) === "Café Imaginário" &&
    (await A.until(() => /** @type {any} */ (document.querySelector("#f-cats input:checked"))?.value === "sweets")),
);
await A.click('#f button[type="submit"]');
ok(
  "Save is all that is left; its page says who added it",
  (await A.says(".dtitle", "Café Imaginário")) && (await A.says("#addedBy", "Added by Anna")),
);
ok("and doubts nothing", !(await A.count(".note")));
await A.toList();
await A.click("#tqx").catch(() => {});
await A.click("#fOpen");
for (const chip of ["Indoor", "Free"]) await p.locator("#fpanel .chip", { hasText: chip }).click(); // (none is both)
await A.has("#clearNow");
ok(
  "filters that hide everything: it is said where a phone shows it, with a way out",
  (await A.says("#sheethead", "Nothing matches these filters")) &&
    (await p.evaluate(() => {
      const why = document.querySelector("#sheethead .headtext .small");
      return (
        why.scrollWidth <= why.clientWidth && // (not cut)
        document.querySelector("#clearNow").getBoundingClientRect().bottom < innerHeight
      );
    })),
);
await A.click("#clearNow");
ok("one press clears them", (await A.loaded()) && (await A.gone("#clearNow")));
await A.click("#fOpen");

/* ---------- a finger beside a house ---------- */
must(
  await t.api(t.owner, "PUT", "doc/places/next-door", {
    name: "Next door",
    cat: "sight",
    lat: 38.71192,
    lng: -9.13,
    must: true,
  }),
);
await A.has('[data-id="next-door"]');
for (const zoom of [13, 16]) {
  await p.evaluate((z) => {
    const m = /** @type {any} */ (window).__map;
    m.setView(m.unproject(m.project([38.7118, -9.13], z).add([0, 192]), z), z, { animate: false });
  }, zoom);
  await sleep(300);
  // (a slow computer draws the house of the new size later)
  await A.until((small) => {
    const { width } = document.querySelector(".home.mine").getBoundingClientRect();
    return small ? width <= 30 : width >= 42;
  }, zoom < 15);
  const here = await map();
  const { house, mark, size } = await p.evaluate(() => {
    const r = document.querySelector(".home.mine").getBoundingClientRect();
    const m = /** @type {any} */ (window).__pinPts().find((x) => x.id === "next-door");
    return { house: { x: r.x + r.width / 2, y: r.y + r.height / 2 }, mark: { x: m.x, y: m.y }, size: r.width };
  });
  ok(`zoom ${zoom}: the house is ${zoom < 15 ? "small" : "large"}`, zoom < 15 ? size <= 30 : size >= 42, `${size}`);
  const opens = async ({ x, y }) => {
    await p.touchscreen.tap(x, y);
    await A.has(".dtitle");
    const name = await A.text(".dtitle");
    await A.back();
    await A.gone(".dtitle");
    if (!(await rests(here))) throw new Error(`the map isn't back at ${zoom}: ${JSON.stringify(await map())}`);
    return name;
  };
  // a little towards the house from the middle of the mark: on the house's part of the screen
  const d = Math.hypot(mark.x - house.x, mark.y - house.y);
  const near = { x: mark.x + ((house.x - mark.x) * 3) / d, y: mark.y + ((house.y - mark.y) * 3) / d };
  const name = await opens(near);
  ok(`zoom ${zoom}: a tap on the place beside the house opens the place`, name !== "Our Airbnb", name);
  const own = await opens(house);
  ok(`zoom ${zoom}: a tap on the house opens the house`, own === "Our Airbnb", own);
}

/* ---------- someone who may not add ---------- */
const M = await open(t, "mia");
await M.click("#sOpen");
await M.p.fill("#tq", "nowhere at all");
ok("who may not add places isn't offered to", (await M.has("#emptyList")) && !(await M.count("#addSought")));

/* ---------- a wide screen ---------- */
const W = await open(t, "ben", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } });
await W.click("#addBtn");
await W.has("#f-name");
ok("on a wide screen too, no chips beside a form", !(await W.p.isVisible("#chips")));
await W.toList();
ok("and back again over the list", await W.p.isVisible("#chips"));
await done();
