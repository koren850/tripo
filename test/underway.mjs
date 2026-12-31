// Using the map while the trip is under way: "We've been here" pressed too early, a filter that finds nothing on the open
// day, what a shared place tells an outsider, to-dos to tick in the trip info, and what of it is new.
//   test/local.sh underway   SHOTS=<folder> puts pictures there
import { addPerson, docs, done, emptyTrip, must, ok, open, sleep, until } from "./helpers.mjs";

const shot = async (d, name) => {
  if (!process.env.SHOTS) return;
  await sleep(500);
  await d.p.screenshot({ path: `${process.env.SHOTS}/${name}.png` });
};
const config = {
  title: "Four days",
  start: "2027-06-07",
  end: "2027-06-10",
  tz: "Europe/Lisbon",
  center: { lat: 38.71, lng: -9.14 },
  bounds: [
    [38.6, -9.3],
    [38.8, -9],
  ],
};
const t = await emptyTrip({ name: "Four days", owner: "Olga", config });
const put = async (id, d) => must(await t.api(t.owner, "PUT", `doc/places/${id}`, d));
const place = async (id) => (await docs(t)).find((d) => d.col === "places" && d.id === id)?.data;
const FILL = "This line only makes the text long enough. ".repeat(12).trim();
await put("tower", { name: "Stone tower", cat: "sight", lat: 38.712, lng: -9.142, day: "2027-06-07", time: "10:00" });
await put("gelato", {
  name: "Corner gelato",
  cat: "food",
  veg: "great",
  lat: 38.714,
  lng: -9.145,
  day: "2027-06-08",
  time: "20:30",
  address: "Rua Inventada 5",
});
await put("free", { name: "Green soup", cat: "food", veg: "great", lat: 38.715, lng: -9.146 });
await put("flat", { name: "Blue flat", cat: "stay", lat: 38.709, lng: -9.139, address: "Rua Inventada 9" });
const ben = await addPerson(t, "Ben", "editor");
/** A phone in the middle of the first day. */
async function at(who, time = "2027-06-07T09:00:00Z") {
  const d = await open(t, who, { cards: 0, timezoneId: "Europe/Lisbon" });
  await d.p.clock.install({ time: new Date(time) });
  await d.p.reload();
  await d.has("#listTitle");
  await d.live();
  return d;
}
const A = await at("owner");
const B = await at(ben.id);

/* ---------- a filter on an open day ---------- */
ok("it opens on today", (await A.cards()).join() === "tower", (await A.cards()).join());
await A.p.locator("#days [data-day='']").scrollIntoViewIfNeeded();
ok("the first of the days is “All days”", (await A.text("#days [data-day='']")) === "All days");
await A.clickText("#chips .chip", /Food/);
ok("nothing to eat today: that is said of the day", await A.says("#emptyList", "Nothing like that on this day"));
await shot(A, "other-days");
await A.clickText("#emptyList button", /Show 2 on other days/);
ok(
  "one press shows those of the other days",
  await until(async () => (await A.cards()).sort().join() === "free,gelato"),
);

/* ---------- been there, too early ---------- */
await A.openPlace("gelato");
const before = await A.p.evaluate(() => {
  const all = [...document.querySelectorAll("#scroll h3")].map((h) => h.textContent);
  return all.indexOf("Address") < all.indexOf("Comments") && all.includes("Address");
});
ok("the address stands before the comments", before);
await A.click("#tDone");
ok(
  "“been there” for a place of tomorrow says what it did",
  await A.says("#undo", "marked as been there, for everyone"),
);
await shot(A, "been-undo");
await A.click("#undoBtn");
ok("Undo takes it back", await until(async () => !(await place("gelato")).done));
ok("and the message goes", await A.gone("#undoBtn"));
await A.click("#tDone");
await A.has("#undoBtn");
await A.click("#tDone");
ok("so does the button itself", (await A.gone("#undoBtn")) && (await until(async () => !(await place("gelato")).done)));

/* ---------- recommended ---------- */
await A.has("#tMust");
ok("the star says what it would do", (await A.text("#tMust")) === "Recommend to the group");
await A.click("#tMust");
ok("and then what is so", await A.until(() => document.querySelector("#tMust")?.textContent === "Recommended"));

/* ---------- sharing ---------- */
await A.p.evaluate(() => {
  const w = /** @type {any} */ (window);
  Object.defineProperty(navigator, "share", {
    value: async (what) => {
      w.shared = what;
    },
    configurable: true,
  });
});
const shared = async () => {
  await A.click("#tShare");
  await A.until(() => !!(/** @type {any} */ (window).shared));
  return A.p.evaluate(() => {
    const w = /** @type {any} */ (window);
    const what = w.shared;
    w.shared = null;
    return what;
  });
};
const sent = await shared();
ok(
  "a shared place brings its name, address and a map that opens for everyone",
  /^Corner gelato\nRua Inventada 5\nhttps:\/\/www\.google\.com\/maps/.test(sent.text) &&
    sent.text.includes("only for the people of the trip") &&
    sent.url.endsWith("#place/gelato"),
  JSON.stringify(sent),
);
await A.toList();
await A.p.evaluate(() => {
  /** @type {any} */ (document.querySelector(".home.mine")).click();
});
await A.has(".staybox");
const stay = await shared();
ok("where one sleeps goes out as the link alone", !stay.text && stay.url.endsWith("#place/flat"), JSON.stringify(stay));
ok("one's own house on the map has its name", (await A.text(".home.mine .stayl")) === (await A.text(".dtitle")));
await A.toList();

/* ---------- the trip info ---------- */
const TODO = `## To do\n- [ ] Buy tickets\n- [x] Book the flat\n${FILL}\n[ ] Pack\n**Bold** end`;
must(await t.api(t.owner, "PATCH", "doc/trip/brief", { text: TODO }));
ok("someone else's change of the trip info is new", await B.has("#menuBtn .newbadge"));
await B.click("#menuBtn");
await B.click("#newsBtn");
ok("“What’s new” names it", await B.says("#newInfo", "Changed by Olga"));
await shot(B, "news-info");
await B.click("#newInfo button");
await B.has("#briefView input");
const boxes = () =>
  B.p.evaluate(() =>
    [...document.querySelectorAll("#briefView input")].map((x) => Number(/** @type {any} */ (x).checked)).join(""),
  );
ok("to-dos are boxes", (await boxes()) === "010", await boxes());
await B.p.getByLabel("Pack").click();
const brief = async () => (await docs(t)).find((d) => d.col === "trip" && d.id === "brief").data.text;
ok(
  "a tick is saved, and nothing else changes",
  await until(async () => (await brief()) === TODO.replace("[ ] Pack", "[x] Pack")),
);
ok("and shows", (await boxes()) === "011", await boxes());
await shot(B, "todos");
await B.clickText("button", /^History$/);
await B.has(".arow li");
const row = await B.text(".arow li");
ok(
  "the history shows what changed in a long text",
  /\[ \] Pack/.test(row) && /\[x\] Pack/.test(row) && !/\*\*/.test(row),
  row,
);

/* ---------- a place that is there already ---------- */
await A.click("#addBtn");
await A.has("#f-name");
await A.p.fill("#f-name", "Green soup");
ok(
  "beside Save it says again that the place is there",
  await A.says(".formbar", "“Green soup” is already on the map."),
);
await shot(A, "twin");
await done();
