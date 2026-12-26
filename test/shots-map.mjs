// Pictures of the map with 1,000 places, the drawer by keyboard and a road trip without a connection, for looking at.
//   SHOTS=<folder> test/local.sh shots-map   (never committed)
import { mkdirSync } from "node:fs";
import { done, emptyTrip, mapDrawn, must, open, openMapPanel, sampleTrip, saveMap, sleep } from "./helpers.mjs";

const dir = process.env.SHOTS || "test/shots";
mkdirSync(dir, { recursive: true });
let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const CATS = ["food", "sweets", "drinks", "sight", "museum", "hidden", "market", "shopping"];
const more = /** @type {[string, any][]} */ (
  Array.from({ length: 880 }, (_, i) => {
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
      },
    ];
  })
);
more.push(
  [
    "twin",
    {
      name: "The shop upstairs with a name so long that it hardly fits on one line of a phone",
      cat: "shopping",
      lat: 38.7139,
      lng: -9.1394,
    },
  ],
  [
    "hotel",
    {
      name: "Hotel of the others",
      short: "The hotel of our friends from the long way north",
      cat: "stay",
      stayType: "hotel",
      guests: [],
      lat: 38.7075,
      lng: -9.1385,
    },
  ],
);
const t = await sampleTrip("Crowded trip", more);
const few = await sampleTrip("Sample trip");
const R = await emptyTrip({
  name: "Wide",
  owner: "Anna",
  config: {
    title: "Wide",
    center: { lat: 45, lng: 10 },
    bounds: [
      [42, -5],
      [48, 25],
    ],
    offline: {
      bounds: [
        [45.0, 9.6],
        [45.1, 9.8],
      ],
    },
  },
});
for (const [id, lat, lng] of [
  ["start", 43.2, -4.2],
  ["halfway", 45.05, 9.7],
  ["pass", 47.1, 11.2],
  ["end", 42.6, 24.1],
])
  must(await R.api(R.owner, "PUT", `doc/places/${id}`, { name: String(id), cat: "sight", lat, lng }));
const only = process.env.ONLY;
for (const [tag, o] of /** @type {[string, any][]} */ ([
  ["390", { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }],
  ["1280", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } }],
]))
  for (const colorScheme of ["light", "dark"]) {
    if (only && only !== `${tag}-${colorScheme}`) continue;
    const options = { ...o, colorScheme };
    const D = await open(t, "anna", { ...options, cards: 1000 });
    const p = D.p;
    const shot = async (n, d = D) => {
      await sleep(700);
      await d.p.screenshot({ path: `${dir}/${tag}-${colorScheme}-${n}.png` });
    };
    const look = (d, at, z) =>
      d.p.evaluate(([q, y]) => /** @type {any} */ (window).__map.setView(q, y, { animate: false }), [at, z]);
    await D.click("#hintx").catch(() => {});
    await mapDrawn(D, 60_000);
    await shot("01-first-look");
    await look(D, [38.7055, -9.139], 14);
    await shot("02-zoom-14");
    await look(D, [38.7085, -9.139], 15.5);
    await shot("03-zoom-15");
    await D.openPlace("pastelaria");
    await sleep(600);
    await shot("04-place");
    await p.keyboard.press("Escape");
    await D.openPlace("hotel").catch(() =>
      D.p.evaluate(() => /** @type {any} */ (document.querySelector(".home.fam")).click()),
    );
    await sleep(600);
    await shot("05-stay");
    await p.keyboard.press("Escape");
    await p.focus(tag === "390" ? "#handle" : '[data-id="tasca"]');
    await p.keyboard.press(tag === "390" ? "End" : "Tab");
    await shot("06-by-keyboard");
    await D.click("#adminBtn");
    await D.click("#at-trip");
    await shot("07-admin-tabs");
    await D.ctx.close();
    const F = await open(few, "anna", options);
    await F.click("#hintx").catch(() => {});
    await mapDrawn(F, 60_000);
    await shot("08-a-usual-trip", F);
    await F.ctx.close();
    const W = await open(R, "owner", { ...options, cards: 4, worker: true });
    await sleep(1500);
    await saveMap(W);
    await openMapPanel(W);
    await W.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
    await W.ctx.setOffline(true);
    W.outside.down = true;
    await W.p.reload();
    await W.loaded(4);
    await shot("09-road-trip-offline", W);
    await W.ctx.close();
  }
await done();
