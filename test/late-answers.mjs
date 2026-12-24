// Answers that come after their question: the phone's position, a slow server, a trip's area that is set later, a meeting
// point that ends. None of them may move the map, close a screen or change a point behind the person's back.
//   test/local.sh late-answers
import { done, emptyTrip, fakeGps, gps, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const PHONE = { viewport: { width: 390, height: 844 } };
const AREA = {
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
    return { lat: c.lat, lng: c.lng, zoom: m.getZoom() };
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
const offMiddle = (d, { lat, lng }) =>
  d.p.evaluate(
    ([a, b]) => Math.abs(/** @type {any} */ (window).__map.latLngToContainerPoint([a, b]).x - innerWidth / 2),
    [lat, lng],
  );
const locating = (d) =>
  d.p.evaluate(() =>
    [...(document.querySelector("#locBtn")?.classList || [])].find((c) => ["on", "wait", "off"].includes(c)),
  );

const t = await sampleTrip();
const places = Object.fromEntries(
  must(await t.api(t.owner, "GET", "docs"))
    .docs.filter((x) => x.col === "places")
    .map((x) => [x.id, x.data]),
);

/* ---------- where am I: the person has gone on meanwhile ---------- */
const G = await open(t, "anna", PHONE);
await fakeGps(G.ctx);
await G.p.reload();
await G.loaded();
await rest(G);
await G.click("#locBtn");
await until(async () => (await locating(G)) === "wait");
await G.openPlace("tasca");
await rest(G);
await gps(G, 38.7339, -9.1194);
await sleep(300);
await rest(G);
ok(
  "a position that comes after a place was opened: the place stays in the middle",
  (await locating(G)) === "on" && (await offMiddle(G, places.tasca)) < 5,
  `${await locating(G)}, ${await offMiddle(G, places.tasca)} px off`,
);
await G.click("#locBtn");
await rest(G);
await G.click("#locBtn");
await G.toList();
await G.click("#locBtn");
await until(async () => (await locating(G)) === "wait");
await G.p.evaluate(() => {
  document.querySelector("#map")?.dispatchEvent(new Event("touchmove", { bubbles: true }));
  /** @type {any} */ (window).__map.panBy([80, 0], { animate: false });
});
const dragged = await rest(G);
await gps(G, 38.7339, -9.1194);
await sleep(300);
const later = await rest(G);
ok(
  "a position that comes after a finger moved the map: it stays there",
  (await locating(G)) === "on" && Math.abs(later.lat - dragged.lat) < 1e-6 && Math.abs(later.lng - dragged.lng) < 1e-6,
  JSON.stringify([dragged, later]),
);
await G.click("#locBtn");
await rest(G);
ok(
  "after the map was moved, a tap on the button goes to the phone",
  (await offMiddle(G, { lat: 38.7339, lng: -9.1194 })) < 5,
);
await G.click("#locBtn");

/* ---------- meeting points ---------- */
await G.click("#meetBtn");
await G.click("#meetPick");
await G.has("#pickHint");
await G.click("#meetGps");
ok("“Where I am now” after “Pick on the map”: the map waits for no point any more", await G.gone("#pickHint", 3000));
await G.toList();
await G.click("#meetBtn");
await G.click("#meetGps");
// The owner's point is opened while the phone still looks, and then he removes it.
must(await t.api(t.owner, "POST", "meet", { lat: 38.712, lng: -9.14, hours: 1 }));
await G.click(".form .meetrow");
await G.has(".meet-open");
must(await t.api(t.owner, "DELETE", "meet"));
await G.has("#meetGps");
ok(
  "back at the form after someone's point ended: it doesn't say “Finding you…” for ever",
  !(await G.text(".form.meet")).includes("Finding you"),
  await G.text(".form.meet"),
);
await G.p.fill("#meetNote", "by the fountain");
must(await t.api(t.owner, "POST", "meet", { lat: 38.713, lng: -9.14, hours: 1 }));
await G.has(".form .meetrow, .meet-open");
ok(
  "when he shares another point, the form that is being filled in stays",
  (await G.count("#meetNote")) === 1 && (await G.count(".meet-open")) === 0,
);
// A slow server: shared, and gone on to a place before the answer.
if (!(await G.count("#meetNote"))) {
  await G.toList();
  await G.click("#meetBtn");
}
await G.click("#meetGps");
await gps(G, 38.71, -9.13);
let answer = () => {};
const held = new Promise((r) => {
  answer = () => r(true);
});
await G.ctx.route(/\/api\/meet$/, async (r) => {
  await held;
  await r.continue();
});
await G.click("#meetShare");
await G.back();
await G.click("#leaveUnsaved");
await G.openPlace("tasca");
answer();
await G.toasted("Shared with everyone");
await sleep(200);
ok("shared after a slow answer: the place that was opened meanwhile stays open", (await G.count(".dtitle")) === 1);
await G.ctx.unroute(/\/api\/meet$/);
await G.toList();
// Removed: every phone hears of it over the live connection, this one mostly before the answer to its own request.
await G.click(".meetbar .meetrow:has(b)");
await G.has(".meet-open");
await G.ctx.route(/\/api\/meet/, async (r) => {
  const a = await r.fetch();
  await G.gone(".meet-open", 5000);
  await r.fulfill({ response: a });
});
if (await G.count(".meet-open .danger")) await G.click(".meet-open .danger");
else {
  await G.toList();
  await G.clickText(".meetbar .meetrow", /Anna/);
  await G.click(".meet-open .danger");
}
await G.toasted("Removed");
ok(
  "one's own point removed: back at the list, not at an empty form",
  (await G.has(".list", 3000)) && (await G.count(".form.meet")) === 0,
);
await G.ctx.close();

/* ---------- a trip whose area is set while its map is open ---------- */
const bare = await emptyTrip({ name: "No area", owner: "Olga" });
for (const [id, lat] of /** @type {[string, number][]} */ ([
  ["north", 38.79],
  ["near", 38.712],
  ["south", 38.66],
]))
  must(await bare.api(bare.owner, "PUT", `doc/places/${id}`, { name: `Spot ${id}`, cat: "food", lat, lng: -9.139 }));
const N = await open(bare, "owner", { ...PHONE, cards: 3 });
await fakeGps(N.ctx);
await N.p.reload();
await N.has('[data-id="near"]');
await rest(N);
await N.click("#sOpen");
await N.has("#tq");
await N.p.fill("#tq", "spot");
await sleep(700);
ok(
  "no start for distances: the line about the order doesn't end in a dot",
  !/·\s*$/.test(await N.text("#distFrom")),
  await N.text("#distFrom"),
);
await N.p.fill("#tq", "");
await N.back();
await N.click("#locBtn");
await gps(N, 52.52, 13.4);
await sleep(200); // at home, far away; the trip has no area yet, so that counts as in it
const before = await N.text("#distFrom");
must(await bare.api(bare.owner, "PATCH", "doc/trip/config", AREA));
ok(
  "the trip gets its area while the phone is far away: its position goes, and is no start for distances",
  (await until(async () => (await locating(N)) === "off" && (await N.text("#distFrom")).includes("centre"), 5000)) &&
    (await N.count("#meDot")) === 0,
  `${before} → ${await N.text("#distFrom")}, ${await locating(N)}`,
);
ok(
  "with the trip's new area, the list is sorted from the new middle",
  await until(async () => (await N.cards())[0] === "near", 3000),
  (await N.cards()).join(),
);
must(await bare.api(bare.owner, "PATCH", "doc/trip/config", { center: { lat: 38.661, lng: -9.139 } }));
ok(
  "the list is sorted again when the middle moves, with the distances",
  await until(async () => (await N.cards())[0] === "south", 3000),
  (await N.cards()).join(),
);
await N.ctx.close();

/* ---------- a point is being chosen when the first place comes ---------- */
const empty = await emptyTrip({ name: "Empty", owner: "Olga", config: { title: "Empty", ...AREA } });
const E = await open(empty, "owner", { ...PHONE, cards: 0 });
await E.has("#addBtn");
await rest(E);
await E.click("#addBtn");
await E.click("#f-pick");
await E.has("#pinHere");
const aim = await rest(E);
must(await empty.api(empty.owner, "PUT", "doc/places/other", { name: "Other", cat: "food", lat: 38.78, lng: -9.07 }));
await until(() => E.p.evaluate(() => /** @type {any} */ (window).__pinPts().length === 1));
const still = await rest(E);
ok(
  "someone adds the first place while a pin is being dropped: the map stays under the crosshair",
  Math.abs(still.lat - aim.lat) < 1e-6 && Math.abs(still.lng - aim.lng) < 1e-6,
  JSON.stringify([aim, still]),
);
await done();
