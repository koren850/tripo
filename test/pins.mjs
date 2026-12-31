// The first look at a trip: every pin is on the free part of the map, not behind the list, the buttons or the chips. For a
// small city whose area is lower than the screen, a road trip across a country and a single place, on two phones and a
// laptop. Then a finger moves the map to the south edge of the area, and a message leaves an open form free.   test/local.sh pins
import { BASE, done, emptyTrip, must, ok, open, sleep, until } from "./helpers.mjs";

const at = (name, lat, lng) => ({ name, lat, lng });
const TRIPS = {
  "a small city": {
    center: { lat: 38.711, lng: -9.139 },
    bounds: [
      [38.69, -9.17],
      [38.73, -9.11],
    ],
    places: [
      at("North", 38.727, -9.14),
      at("South", 38.693, -9.141),
      at("East", 38.71, -9.113),
      at("West", 38.709, -9.167),
      at("Middle", 38.711, -9.138),
    ],
  },
  "a wide road trip": {
    center: { lat: 45, lng: 10 },
    bounds: [
      [42, -5],
      [48, 25],
    ],
    places: [at("Start", 43.2, -4.2), at("Halfway", 45.1, 9.7), at("Mountains", 47.4, 12.2), at("End", 42.6, 24.1)],
  },
  "a tall road trip": {
    center: { lat: 41, lng: -8 },
    bounds: [
      [36.8, -9.8],
      [45, -6],
    ],
    places: [at("Top", 44.6, -7.5), at("Centre", 41, -8.4), at("Bottom", 37.1, -8.1)],
  },
  "a single place": {
    center: { lat: 38.711, lng: -9.139 },
    bounds: [
      [38.65, -9.25],
      [38.8, -9.05],
    ],
    places: [at("Only", 38.66, -9.2)],
  },
};
const SCREENS = {
  phone: { viewport: { width: 390, height: 844 } },
  "small phone": { viewport: { width: 375, height: 667 } },
  laptop: { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } },
};

/** The pins that something covers, by what is on the screen at the middle of each. The pins themselves are drawn on a canvas. */
const hidden = (d) =>
  d.p.evaluate(() =>
    /** @type {any} */ (window).__pinPts().flatMap(({ id, x, y }) => {
      const on = x > 8 && y > 8 && x < innerWidth - 8 && y < innerHeight - 8 ? document.elementFromPoint(x, y) : null;
      return on?.closest("#map")
        ? []
        : [
            `${id} (${Math.round(x)}, ${Math.round(y)}: ${on ? (on.closest(".sheet") ? "the list" : on.className || on.tagName) : "off the screen"})`,
          ];
    }),
  );
let phone;
for (const [what, { places, ...config }] of Object.entries(TRIPS)) {
  const t = await emptyTrip({ name: what, owner: "Anna", config: { title: what, ...config } });
  for (const { name, ...p } of places)
    must(await t.api(t.owner, "PUT", `doc/places/${name.toLowerCase()}`, { name, cat: "sight", ...p }));
  for (const [screen, options] of Object.entries(SCREENS)) {
    const d = await open(t, "owner", { cards: places.length, ...options });
    const good = await until(
      async () =>
        (await d.p.evaluate(() => /** @type {any} */ (window).__pinPts().length)) === places.length &&
        !(await hidden(d)).length,
      15_000,
    );
    ok(`${what}, ${screen}: every pin is in sight`, !!good, good ? "" : (await hidden(d)).join("; "));
    if (what === "a small city" && screen === "phone") phone = d;
    else await d.ctx.close();
  }
}

// By hand: the south edge of the area comes up to the list, and stays when the finger lets go or the list is put away.
const D = phone;
const spot = () =>
  D.p.evaluate(() => {
    const m = /** @type {any} */ (window).__map;
    return m.latLngToContainerPoint([38.69, -9.139]).y;
  });
await D.p.evaluate(() => /** @type {any} */ (window).__map.setZoom(15, { animate: false }));
const cdp = await D.ctx.newCDPSession(D.p);
for (let i = 0; i < 6; i++) {
  await cdp.send("Input.synthesizeScrollGesture", {
    x: 180,
    y: 380,
    yDistance: -260,
    speed: 1500,
    gestureSourceType: "touch",
  });
  await sleep(300);
}
const south = await until(async () => {
  const a = await spot();
  await sleep(300);
  return a === (await spot()) && a;
});
const list = await D.p.evaluate(() => document.querySelector("#sheet").getBoundingClientRect().top);
ok(
  "dragging brings the south edge of the area above the list, and no further",
  south < list && south > list - 120,
  `edge at ${Math.round(south)}, list from ${Math.round(list)}`,
);
await D.p.locator("#map").click({ position: { x: 60, y: 200 } });
await D.has(".sheet.closed");
await sleep(500);
ok("putting the list away doesn't move the map", Math.abs((await spot()) - south) < 2, `${Math.round(await spot())}`);

// What a search finds has a full pin, also beside a meeting point.
const { places: _, ...AREA } = TRIPS["a small city"];
const beside = await emptyTrip({ name: "Beside", owner: "Anna", config: { title: "Beside", ...AREA } });
const MIDDLE = { lat: 38.711, lng: -9.138 };
must(await beside.api(beside.owner, "PUT", "doc/places/middle", { name: "Middle", cat: "sight", ...MIDDLE }));
for (let i = 0; i < 12; i++) {
  const place = { name: `Other ${i}`, cat: "food", lat: 38.7 + i / 1000, lng: -9.15 };
  must(await beside.api(beside.owner, "PUT", `doc/places/o-${i}`, place));
}
must(await beside.api(beside.owner, "POST", "people", { name: "Lia", role: "member" }));
must(await beside.api(beside.owner, "POST", "meet", { lat: MIDDLE.lat, lng: MIDDLE.lng + 0.0001, hours: 1 }));
const S = await open(beside, "owner", { cards: 13, ...SCREENS.phone });
await S.has(".meetpin");
const middle = () => S.p.evaluate(() => /** @type {any} */ (window).__pinPts().find((x) => x.id === "middle"));
ok("beside a meeting point a place is a dot", await until(async () => (await middle())?.dot === true));
await S.click("#sOpen");
await S.p.fill("#tq", "Middle");
ok(
  "a place that is searched for keeps its pin beside a meeting point",
  await until(async () => (await middle())?.dot === false),
  JSON.stringify(await middle()),
);
await S.ctx.close();

// Places at one address, with a mouse: each can be seen, pointed at and opened, and what the mouse lifts covers no other.
const house = await emptyTrip({ name: "One house", owner: "Anna", config: { title: "One house", ...AREA } });
const FLOORS = ["Cellar", "Bakery", "Gallery", "Roof"];
for (const [i, name] of FLOORS.entries())
  must(
    await house.api(house.owner, "PUT", `doc/places/f-${i}`, {
      name,
      cat: ["drinks", "food", "sight"][i % 3],
      ...MIDDLE,
    }),
  );
for (let i = 0; i < 12; i++)
  must(
    await house.api(house.owner, "PUT", `doc/places/o-${i}`, {
      name: `Other ${i}`,
      cat: "food",
      lat: 38.7 + i / 1000,
      lng: -9.15,
    }),
  );
const M = await open(house, "owner", { cards: 16, ...SCREENS.laptop });
const lookAtHouse = () =>
  M.p.evaluate(({ lat, lng }) => {
    /** @type {any} */ (window).__map.setView([lat, lng - 0.001], 17, { animate: false });
  }, MIDDLE);
const floors = () => M.p.evaluate(() => /** @type {any} */ (window).__pinPts().filter((x) => x.id.startsWith("f-")));
await lookAtHouse();
const marksThere = await until(async () => {
  const all = await floors();
  return all.length === 4 && all;
});
ok("at one address: one pin, and dots", marksThere && marksThere.filter((x) => !x.dot).length === 1);
for (const { id, x, y, dot } of marksThere) {
  const name = FLOORS[Number(id.slice(2))];
  await M.p.mouse.move(x, y, { steps: 4 });
  ok(`the mouse on it names ${name}`, await M.says(".pintip", name), await M.text(".pintip"));
  await sleep(300); // it has grown
  const covers = await M.p.evaluate(([id, others]) => {
    const r = /** @type {any} */ (document.querySelector(`[data-pin="${id}"]`)).getBoundingClientRect();
    const [cx, cy, radius] = [r.x + r.width / 2, r.y + r.height / 2, r.width / Math.SQRT2 / 2]; // (it is turned by 45°)
    return others.filter((o) => o.id !== id && Math.hypot(o.x - cx, o.y - cy) < radius).map((o) => o.id);
  }, /** @type {any} */ ([id, marksThere]));
  ok(`${dot ? "a dot" : "the pin"} under the mouse covers no other place`, !covers.length, covers.join());
  await M.p.mouse.click(x, y);
  ok(`a click there opens ${name}`, await M.says(".dtitle", name), await M.text(".dtitle"));
  await M.toList();
  await M.gone(".dtitle");
  await lookAtHouse();
  await until(async () => JSON.stringify(await floors()) === JSON.stringify(marksThere));
}
await M.ctx.close();

// Two places a few steps apart: however far the wheel zooms in, a slow mouse goes from the one to the other once, and both
// stay in sight.
const pair = await emptyTrip({ name: "Next door", owner: "Anna", config: { title: "Next door", ...AREA } });
for (const [id, cat, lat] of /** @type {[string, string, number][]} */ ([
  ["games", "action", MIDDLE.lat],
  ["bar", "drinks", MIDDLE.lat - 0.00001],
]))
  must(await pair.api(pair.owner, "PUT", `doc/places/${id}`, { name: id, cat, lat, lng: MIDDLE.lng }));
for (let i = 0; i < 12; i++) {
  const place = { name: `Other ${i}`, cat: "food", lat: 38.7 + i / 1000, lng: -9.15 };
  must(await pair.api(pair.owner, "PUT", `doc/places/o-${i}`, place));
}
const W = await open(pair, "owner", { cards: 14, ...SCREENS.laptop });
await W.p.evaluate(({ lat, lng }) => {
  /** @type {any} */ (window).__map.setView([lat, lng - 0.001], 16, { animate: false });
}, MIDDLE);
const nextDoor = () =>
  W.p.evaluate(() => {
    const all = /** @type {any} */ (window).__pinPts().filter((x) => !x.id.startsWith("o-"));
    return {
      zoom: /** @type {any} */ (window).__map.getZoom(),
      pin: all.find((x) => !x.dot),
      dot: all.find((x) => x.dot),
    };
  });
for (let step = 0; step < 4; step++) {
  await sleep(500);
  const { zoom, pin, dot } = await nextDoor();
  if (!pin || !dot) {
    ok(`zoom ${zoom}: a pin and a dot`, false);
    break;
  }
  const said = [];
  for (let i = 0; i <= 20; i++) {
    await W.p.mouse.move(pin.x + ((dot.x - pin.x) * i) / 20, pin.y + ((dot.y - pin.y) * i) / 20);
    await sleep(40);
    const name = await W.text(".pintip");
    if (name !== said.at(-1)) said.push(name);
  }
  ok(
    `zoom ${zoom.toFixed(1)}: from the pin to the dot the name changes once`,
    said.join() === [pin.id, dot.id].join(),
    said.join(),
  );
  await W.p.mouse.move(pin.x, pin.y);
  await W.p.mouse.wheel(0, -120);
  await until(async () => (await nextDoor()).zoom > zoom);
}
await W.ctx.close();

// A message never covers the search and the chips at the top, nor a form's Save bar.
await D.openPlace("middle");
await D.click("#edit");
await D.has("#f-name");
await D.until(() => document.querySelector("#app")?.classList.contains("sheet-high"));
await sleep(500); // the drawer's way up
await D.click('#f button[type="submit"]'); // nothing changed: "No changes"
const both = await D.until(() => {
  const [toast, top] = ["#toast", ".top"].map((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect();
    return r && { top: r.top, bottom: r.bottom };
  });
  const bar = document.querySelector("#f .formbar")?.getBoundingClientRect().top;
  return toast && { toast, top, bar };
}); // (in one look: it is gone after a few seconds)
ok("a message is shown", !!both);
ok(
  "it lies on neither the chips nor Save",
  !!both && both.toast.top >= both.top.bottom && both.toast.bottom <= (both.bar ?? 10_000),
  JSON.stringify(both),
);
ok(
  "the site's pictures of Tripo are there",
  (await fetch(`${BASE}/tripo.svg`)).headers.get("content-type")?.startsWith("image/svg"),
);
await done();
