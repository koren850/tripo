// Many pins close together, on a phone: 1,000 places in one city. Pins stay readable (the less important ones are dots),
// a tap opens what is drawn there, the open place and the stay always show, and drawing stays quick.   test/local.sh crowd
import { checkedAgo, done, invite, must, ok, open, phone, sampleTrip, sleep, until } from "./helpers.mjs";

let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const CATS = ["food", "sweets", "drinks", "sight", "museum", "hidden", "market", "shopping"];
const more = Array.from({ length: 880 }, (_, i) => {
  const wide = i % 6 ? 0.018 : 0.1;
  return [
    `extra-${i}`,
    {
      name: `Extra place ${i}`,
      cat: CATS[i % CATS.length],
      lat: +(38.7118 + (rnd() - 0.5) * wide).toFixed(5),
      lng: +(-9.136 + (rnd() - 0.5) * wide * 1.3).toFixed(5),
      ...(i % 25 ? {} : { must: true }),
      ...(i % 9 ? {} : { done: true }),
      rating: 3 + (i % 20) / 10,
    },
  ];
});
// Two in the same building as the café, which zooming in can never part.
const twins = ["a", "b"].map((x) => [
  `twin-${x}`,
  { name: `Upstairs ${x}`, cat: "shopping", lat: 38.7139, lng: -9.1394 },
]);
const t = await sampleTrip("Crowded trip", [
  ...more,
  ...twins,
  ["wish", { name: "The one we want", cat: "sight", lat: 38.711, lng: -9.1361, must: true, booked: true }],
]);
const D = await open(t, "anna", { viewport: { width: 390, height: 844 }, cards: 900 });
const p = D.p;
await D.click('#doneFold[aria-expanded="false"]');
ok("the list has them all, the done ones behind one press", await D.loaded(1000));
const marks = () => p.evaluate(() => /** @type {any} */ (window).__pinPts());
const look = async (at, z) => {
  await p.evaluate(([q, y]) => /** @type {any} */ (window).__map.setView(q, y, { animate: false }), [at, z]);
  await sleep(150);
};
const free = ({ x, y }) => x > 30 && x < 320 && y > 125 && y < 330; // clear of the chips, the buttons and the drawer
await D.click("#hintx").catch(() => {});

await look([38.7055, -9.1361], 14);
let all = await marks();
const wish = all.find((m) => m.id === "wish");
const pins = all.filter((m) => !m.dot);
ok("all of them are on the map", all.length >= 1000, `${pins.length} pins, ${all.length - pins.length} dots`);
let close = 0;
for (let i = 0; i < pins.length; i++)
  for (let j = i + 1; j < pins.length; j++) if (Math.hypot(pins[i].x - pins[j].x, pins[i].y - pins[j].y) < 20) close++;
ok("no pin lies on another one", close === 0 && pins.length > 20 && pins.length < 1000);
ok("what matters most keeps its pin", !!wish && !wish.dot);

/** Tap a mark with a finger; which place opens? */
const tapped = async (m) => {
  await p.touchscreen.tap(m.x, m.y);
  const name = (await until(async () => await D.text(".dtitle"), 5000)) || "";
  await D.toList();
  await D.gone(".dtitle");
  await sleep(400);
  return name;
};
const nameOf = async (id) => await D.text(`[data-id="${id}"] h3`);
/** A mark that nothing else is drawn on, in the free part of the map. */
const alone = (list, m) => free(m) && !list.some((o) => o !== m && Math.hypot(o.x - m.x, o.y - m.y) < (o.dot ? 7 : 16));
for (const dot of [false, true]) {
  await look([38.7055, -9.1361], 15.5);
  all = await marks();
  const m = all.find((x) => x.dot === dot && alone(all, x));
  const want = m && (await nameOf(m.id));
  const got = m && (await tapped(m));
  ok(`a tap on a ${dot ? "dot" : "pin"} opens that place`, !!m && got === want, `${want} → ${got}`);
}

// The open place and the stay.
await D.openPlace("extra-1");
ok(
  "the open place always has a pin, on top",
  await until(() =>
    p.evaluate(() => {
      const r = document.querySelector("#map .pin.sel")?.getBoundingClientRect();
      return (
        !!r &&
        !!document
          .elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
          ?.closest(".leaflet-marker-icon")
          ?.querySelector(".sel")
      );
    }),
  ),
);
await D.toList();
for (const z of [13, 15, 17]) {
  // (the house in the free part of the map, 230 px from the top)
  await p.evaluate((y) => {
    const m = /** @type {any} */ (window).__map;
    m.setView(m.unproject(m.project([38.7118, -9.13], y).add([0, 192]), y), y, { animate: false });
  }, z);
  await sleep(300);
  const home = await p.evaluate(() => {
    const r = document.querySelector(".home.mine").getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  const on = (await marks()).filter((m) => Math.hypot(m.x - home.x, m.y - home.y) < 20).length;
  ok(
    `zoom ${z}: the stay shows, and no pin or dot is lost under it`,
    on === 0 && (await p.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest(".home.mine"), home)),
    `${on} under it`,
  );
}
// Three places in one building.
await D.openPlace("pastelaria");
ok(
  "the pin of an open place says how many more are in the same building",
  await D.says("#map .pin.sel ~ .pinmore", "+2"),
);
const seen = new Set([await D.text(".dtitle")]);
for (let i = 0; i < 2; i++) {
  const was = await D.text(".dtitle");
  await sleep(500);
  await p.evaluate(() => /** @type {any} */ (document.querySelector("#map .pin.sel")).click());
  await until(async () => (await D.text(".dtitle")) !== was, 5000);
  seen.add(await D.text(".dtitle"));
}
ok("a tap on the pin of an open place opens the next one in the same building", seen.size === 3, [...seen].join(", "));
await D.toList();

// From six on, who wants to go is the first names and how many more, and a press shows them all.
await checkedAgo(t, 1000); // (a slow run may have used up the passkey's five minutes)
const wantsToGo = async (person) => {
  const p = phone();
  const page = new URL(await invite(t, person)).pathname;
  must({ ...(await p.call("GET", page)), body: {} });
  await p.post(page);
  must(await t.api(p, "PUT", `doc/marks/pastelaria.${person}`, { want: true }));
};
const added = [];
for (const name of ["Olga", "Rui", "Lia", "Tom", "Eva", "Ivo"])
  added.push(must(await t.api(t.owner, "POST", "people", { name, role: "member" })).person.id);
for (const id of added.slice(0, 3)) await wantsToGo(id);
await D.openPlace("pastelaria");
ok(
  "a large group, few who want to go: all their names",
  await D.until(() => /Want to go: .+ and /.test(document.querySelector("#whoWants")?.textContent || "")),
  await D.text("#whoWants"),
);
for (const id of added.slice(3)) await wantsToGo(id);
ok("from six on: two names, and how many more", await D.says("#whoWants", "and 4 more"), await D.text("#whoWants"));
await D.click("#whoWants button");
ok(
  "a press shows them all",
  (await D.gone("#whoWants button[aria-expanded=false]")) && !/more/.test(await D.text("#whoWants")),
  await D.text("#whoWants"),
);
await D.toList();

// Choosing a point on the map, right on a house: the house doesn't open, the point is set.
await D.click("#meetBtn");
await D.click("#meetPick");
await D.has(".sheet.closed");
await p.evaluate(() => /** @type {any} */ (document.querySelector(".home.mine")).click());
ok("a point can be chosen on a stay", await D.until(() => document.querySelector("#meetShare")?.matches(":enabled")));
await D.toList();

// How long the pins take. Only the drawing: this browser has no graphics card for the map under them.
const ms = await p.evaluate(() => {
  const map = /** @type {any} */ (window).__map;
  const layer = /** @type {any} */ (Object.values(map._layers).find((l) => /** @type {any} */ (l).paintSoon));
  const took = { zoom: [], move: [] };
  for (let i = 0; i < 12; i++) {
    map.setZoom(12 + i / 3, { animate: false });
    let t = performance.now();
    /** @type {any} */ (window).__pinPts();
    layer.paint();
    took.zoom.push(performance.now() - t);
    t = performance.now();
    layer.paint();
    took.move.push(performance.now() - t);
  }
  const mid = (a) => a.sort((x, y) => x - y)[Math.floor(a.length / 2)];
  return { zoom: mid(took.zoom), move: mid(took.move) };
});
ok(
  "1,000 pins are drawn within a frame",
  ms.move < 16 && ms.zoom < 40,
  `${ms.move.toFixed(1)} ms; at another zoom ${ms.zoom.toFixed(1)} ms`,
);
await done();
