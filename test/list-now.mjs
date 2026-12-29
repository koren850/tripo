// The list while the trip is under way, before and after it, and when it is long: what is open now, the orders and filters
// it offers, places that lie far away or nowhere, the button for the offline map, and the portions in which many cards are
// drawn.   test/local.sh list-now
import { manyPlaces } from "./fixtures/sample.mjs";
import { done, emptyTrip, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const LISBON = {
  city: "Lisbon",
  tz: "Europe/Lisbon",
  center: { lat: 38.711, lng: -9.139 },
  bounds: [
    [38.4, -9.6],
    [41.5, -8],
  ],
};
/** A trip with these places. */
async function trip(name, config, places) {
  const t = await emptyTrip({ name, owner: "Olga", config: { title: name, ...config } });
  for (const [id, d] of Object.entries(places))
    must(await t.api(t.owner, "PUT", `doc/places/${id}`, { cat: "food", ...d }));
  return t;
}
const near = (n) => ({ lat: 38.71 + n / 1000, lng: -9.139 });
const WEEK = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const daily = (...hours) => Object.fromEntries(WEEK.map((d) => [d, hours]));
/** A phone on this trip at this moment. */
async function at(t, time, { cards = 1, ...options } = {}) {
  const d = await open(t, "owner", { cards: 1, ...options });
  await d.p.clock.install({ time: new Date(time) });
  await d.p.reload();
  await d.loaded(cards);
  await d.live();
  return d;
}
const ids = (d) => d.cards().then((x) => x.sort().join());
const shows = (d, list) => until(async () => (await ids(d)) === list, 5000);

/* ---------- open now ---------- */
const town = await trip(
  "Old town",
  { ...LISBON, start: "2027-04-10", end: "2027-04-15" },
  {
    bar: { name: "Evening bar", ...near(1), open: daily(["18:00", "23:00"]) },
    cafe: { name: "Day café", ...near(2), open: daily(["08:00", "18:02"]) },
    shut: { name: "Never again", ...near(3), open: { ...daily(), mon: [["10:00", "11:00"]] } },
    gone: { name: "Gone for good", ...near(4), open: daily(["00:00", "24:00"]), status: "closed" },
    riddle: { name: "Riddle", ...near(5), hours: "Ask Rosa" },
    nowhere: { name: "Rumour" },
    flat: { name: "Our flat", cat: "stay", ...near(0), tags: ["free"] },
  },
);
// A Monday, 17:58 in Lisbon (summer time).
const D = await at(town, "2027-04-12T16:58:00Z", { cards: 6 });
const facts = (id, d = D) => d.text(`[data-id="${id}"] .facts`);
ok("a card says until when a place is open", (await facts("cafe")) === "Open until 18:02", await facts("cafe"));
ok("…and when it opens today", (await facts("bar")) === "Opens 18:00", await facts("bar"));
ok("…or that it is closed", (await facts("shut")) === "Closed", await facts("shut"));
ok("a card says nothing when the hours aren't known", (await facts("riddle")) === "" && (await facts("gone")) === "");
ok(
  "a place without a position says so, the others don't",
  (await D.text('[data-id="nowhere"] .nopin')) === "No pin" && (await D.count(".nopin")) === 1,
);
await D.click("#fOpen");
await D.has("#fpanel");
ok(
  "“Open now” is the first of the filters, and one that only a stay would pass isn't there",
  (await D.texts("#fpanel [data-only]")).join() === "Open now,Indoor",
  (await D.texts("#fpanel [data-only]")).join(),
);
await D.click('#fpanel [data-only="open"]');
ok("the filter leaves what is open now", await shows(D, "cafe"), await ids(D));
ok(
  "a quiet line says how many places have no known hours",
  (await D.text("#noHours")) === "2 places without known opening hours are left out.",
  await D.text("#noHours"),
);
ok(
  "it is one of the filters that are on",
  (await D.text(".fn")) === "1" && (await D.count('[data-filter="open"]')) === 1,
);
await D.p.clock.runFor(3 * 60_000); // 18:01
ok("as time passes, what opens comes into the list by itself", await shows(D, "bar,cafe"), await ids(D));
ok("…and the card says until when", (await facts("bar")) === "Open until 23:00", await facts("bar"));
await D.p.clock.runFor(2 * 60_000); // 18:03
ok("…and what closes goes", await shows(D, "bar"), await ids(D));
await D.click('[data-filter="open"]');
await shows(D, "bar,cafe,gone,nowhere,riddle,shut");

await D.click("#sOpen");
for (const typed of ["open", "Open now"]) {
  await D.p.fill("#tq", typed);
  ok(
    `a search for “${typed}” offers the filter, not a new place of that name`,
    (await D.has("#showOpen")) && (await D.has('#jump [data-only="open"]')) && !(await D.count("#addSought")),
  );
}
await D.p.fill("#tq", "opera");
ok("another word can still be added", (await D.has("#addSought")) && !(await D.count("#showOpen")));
await D.p.fill("#tq", "open");
await D.click("#showOpen");
ok(
  "it leads from the search to what is open",
  (await shows(D, "bar")) && !(await D.p.inputValue("#tq")) && (await D.has('[data-filter="open"]')),
);
await D.ctx.close();

/* ---------- before and after the trip ---------- */
const B = await at(town, "2027-03-01T12:00:00Z", { cards: 6 });
ok("before the trip no card says what is open today", (await facts("cafe", B)) === "", await facts("cafe", B));
await B.click("#fOpen");
await B.has("#fpanel");
ok("…and there is no such filter", (await B.texts("#fpanel [data-only]")).join() === "Indoor");
ok("the button for the offline map is on the map", await B.has("#offBtn"));
await B.p.click("#offClose");
ok("a press closes it", (await B.gone("#offBtn")) && (await B.gone("#offClose")));
ok("the focus goes to the menu", await B.until(() => document.activeElement?.id === "menuBtn"));
await B.p.reload();
await B.loaded(6);
await sleep(1500);
ok("it stays closed", !(await B.count("#offBtn")));
await B.click("#menuBtn");
await B.click("#offItem");
ok(
  "the menu still opens its panel, which has the focus",
  await B.until(() => document.activeElement?.id === "offTitle" && !!document.querySelector("#offPanel")),
);
await B.p.keyboard.press("Escape");
ok(
  "Escape closes it, and the menu's button has the focus",
  (await B.gone("#offPanel, #offBtn")) && (await B.until(() => document.activeElement?.id === "menuBtn")),
);
await B.ctx.close();

for (const id of ["bar", "cafe", "shut", "gone", "riddle", "nowhere"])
  must(await town.api(town.owner, "PATCH", `doc/places/${id}`, { done: true }));
const E = await at(town, "2027-04-20T12:00:00Z", { cards: 6 });
ok(
  "after the trip: when it ended",
  (await E.text(".headtext .small")) === "Ended 15 Apr · 6 places",
  await E.text(".headtext .small"),
);
ok("nothing is folded away", !(await E.count("#doneFold")) && (await E.count("#scroll .card")) === 6);
ok("the offline map is in the menu only", !(await E.count("#offBtn")) && (await E.count("#offItem")) === 1);
await E.ctx.close();
const F = await at(town, "2027-04-12T12:00:00Z", { cards: 6 });
ok(
  "during the trip, with everything done: it says so and shows it",
  (await F.says(".status", "You’ve been to everything here.")) && !(await F.count("#doneFold")),
);
await F.ctx.close();

/* ---------- nothing to measure from, and far away ---------- */
const adrift = await trip(
  "Adrift",
  { city: "Lisbon" },
  { a: { name: "A", ...near(1), rating: 4 }, b: { name: "B", rating: 4.8 } },
);
const N = await open(adrift, "owner", { cards: 2 });
ok(
  "without a stay or an area nothing is “nearest”: the best rated comes first, and the list says so",
  (await until(async () => (await N.cards()).join() === "b,a", 5000)) &&
    (await N.gone("#sortNear", 5000)) &&
    (await N.text("#distFrom")) === "Top rated",
  `${await N.cards()} ${await N.text("#distFrom")}`,
);
await N.ctx.close();
const wide = await trip("Far and near", LISBON, {
  ...Object.fromEntries(
    Array.from({ length: 14 }, (_, i) => [
      `p${i}`,
      { name: `Place ${i}`, lat: 38.705 + (i % 4) * 0.004, lng: -9.145 + i * 0.002 },
    ]),
  ),
  porto: { name: "Wine cellar", lat: 41.14, lng: -8.61 },
  bay: { name: "Bay", lat: 38.52, lng: -8.9 },
});
for (const options of [{}, { viewport: { width: 1280, height: 800 }, isMobile: false }]) {
  const W = await open(wide, "owner", { cards: 16, ...options });
  const where = "viewport" in options ? "beside the list" : "on a phone";
  ok(
    `${where}: the map says how many places the first look leaves out`,
    await W.says("#further", "2 places further away"),
    await W.text("#further"),
  );
  const inSight = () =>
    W.p.evaluate(() => {
      const list = document.querySelector("#sheet").getBoundingClientRect();
      const wide = innerWidth >= 744;
      return /** @type {any} */ (window)
        .__pinPts()
        .every(
          (m) => m.x > (wide ? list.right : 0) && m.x < innerWidth && m.y > 0 && m.y < (wide ? innerHeight : list.top),
        );
    });
  const before = await inSight();
  await W.click("#sOpen");
  await W.has("#tq:focus"); // (it gets the keyboard a moment later)
  await W.p.keyboard.type("Wine");
  await W.gone("#further");
  await W.p.keyboard.press("Escape");
  ok(`${where}: after a search it says so again`, await W.says("#further", "2 places further away"));
  await W.click("#further");
  ok(
    `${where}: one press shows them all, and it is gone`,
    !before && (await W.gone("#further")) && (await until(inSight, 5000)),
  );
  if (!("viewport" in options)) {
    const far = await W.text('[data-id="porto"] .far');
    ok("over 100 km there is no word of public transport", /^\d+ km$/.test(far), far);
    ok("nearer there is", /public transport/.test(await W.text('[data-id="bay"] .far')));
  }
  await W.ctx.close();
}
const empty = await trip("Nothing yet", { city: "Lisbon" }, {});
const G = await open(empty, "owner", { cards: 0 });
await G.has("#emptyList, #starter");
const middle = await G.p.evaluate(() => {
  const box = document.querySelector("#sheet").getBoundingClientRect();
  return /** @type {any} */ (window).__map.containerPointToLatLng([innerWidth / 2, box.top / 2]);
});
ok(
  "a trip without places or an area starts with the world, not with Greenland",
  middle.lat > 0 && middle.lat < 45,
  JSON.stringify(middle),
);
await G.ctx.close();

/* ---------- a long list ---------- */
const long = await sampleTrip("Long list", manyPlaces(500));
const L = await open(long, "anna", { cards: 600 });
await L.click("#hintx").catch(() => {});
await L.p.evaluate(() => {
  /** @type {any} */ (window).__least = 1e9;
  new MutationObserver(() => {
    const n = document.querySelectorAll("#scroll .card").length;
    /** @type {any} */ (window).__least = Math.min(/** @type {any} */ (window).__least, n || 1e9);
  }).observe(document.querySelector("#scroll"), { childList: true, subtree: true });
});
/** A card in the middle of the list on the screen, and where it stands. */
const scrollTo = (y) =>
  L.p.evaluate((y) => {
    const s = document.querySelector("#scroll");
    s.scrollTop = y;
    return new Promise((r) => {
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const card = [...document.querySelectorAll("#scroll .card")].find(
            (c) => c.getBoundingClientRect().top > innerHeight * 0.7,
          );
          r({ id: /** @type {any} */ (card)?.dataset.id, top: card?.getBoundingClientRect().top });
        }),
      );
    });
  }, y);
const spot = /** @type {any} */ (await scrollTo(20_000));
await L.p.focus(`[data-id="${spot.id}"]`);
await L.p.keyboard.press("Enter");
await L.has(".dtitle");
// (looked at in the very frame in which the list is back)
const back = await L.p.evaluate(
  (id) =>
    new Promise((r) => {
      const look = () => {
        if (document.querySelector(".dtitle")) return requestAnimationFrame(look);
        const card = document.querySelector(`#scroll [data-id="${id}"]`);
        r({
          top: card?.getBoundingClientRect().top,
          focus: document.activeElement === card,
          n: document.querySelectorAll("#scroll .card").length,
        });
      };
      /** @type {any} */ (document.querySelector("#back")).click();
      look();
    }),
  spot.id,
);
ok("back on a long list, the card is where it was", Math.abs(back.top - spot.top) < 12, JSON.stringify([spot, back]));
ok("…it has the focus", back.focus);
ok("…and only a part of the cards was drawn for it", back.n < 200, `${back.n}`);
ok("the rest follows by itself", await L.loaded(600));
await scrollTo(0);
await L.clickText("#chips .chip", /^Food/);
ok("another category begins with a part too", await L.until(() => /** @type {any} */ (window).__least < 100));
await L.clickText("#chips .chip", /^All/);
await L.loaded(600);
ok("in the end every place is there once", new Set(await L.cards()).size === (await L.cards()).length);
await L.ctx.close();

await done();
