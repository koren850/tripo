// Less to do for the same: the list opens on today while the trip is under way, a name is typed once, the next place is one
// press away, Save shows however high the drawer stands, the first steps take one line, and the form for where one sleeps
// asks only what a stay needs.   test/local.sh easier   SHOTS=<folder> puts pictures there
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
const put = async (id, d) => must(await t.api(t.owner, "PUT", `doc/places/${id}`, { cat: "sight", ...d }));
const spot = (n) => ({ lat: 38.71 + n / 500, lng: -9.14 + n / 700 });
/** A phone at that moment. worker: with its service worker, which asks for news when the app is back in front. */
async function at(time, who = "owner", cards = 0, worker = false) {
  const d = await open(t, who, { cards, worker, timezoneId: "Europe/Lisbon" });
  await d.p.clock.install({ time: new Date(time) });
  await d.p.reload();
  await d.has("#listTitle");
  await d.live();
  return d;
}
const cards = (d) => d.cards().then((ids) => ids.join());
const shows = (list, d) => until(async () => (await cards(d)) === list, 5000);
const pressed = (d) =>
  d.p.evaluate(() => /** @type {any} */ (document.querySelector('#days [aria-pressed="true"]'))?.dataset.day);
/** Whether all of it is on the screen, with nothing over it. */
const inSight = (d, selector) =>
  d.until(
    (sel) => {
      const el = document.querySelector(sel);
      const box = el?.getBoundingClientRect();
      if (!box?.height || box.top < 0 || box.bottom > innerHeight + 0.5) return false;
      return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
    },
    selector,
    5000,
  );

/* ---------- before the trip: the first steps ---------- */
const A = await at("2027-06-01T09:00:00Z");
const { p } = A;
await p.evaluate((id) => localStorage.setItem(`tm.${id}.start`, "1"), t.id);
await p.reload();
await A.has("#starter");
ok("at first all the first steps show", (await A.count("#starter li")) > 3 && !(await A.count("#startMore")));
await shot(A, "steps-all");

/* ---------- where one sleeps ---------- */
await A.clickText("#starter button", /Add where you stay/);
await A.has("#f-from");
ok("the form for a stay doesn't ask for a category", !(await A.count("#f-cats")));
ok(
  "it starts with the dates of the trip",
  (await p.inputValue("#f-from")) === config.start && (await p.inputValue("#f-to")) === config.end,
);
ok("nothing was typed yet: there is nothing to discard", !(await A.count("#f-discard")));
await shot(A, "stay-form");
await p.fill("#f-name", "Blue flat");
await A.click('#f button[type="submit"]');
await A.has(".staybox");
ok("a stay doesn't offer another place", !(await A.count("#addMore")));
await A.toList();
ok(
  "after the first, only the next step shows, and how many are done",
  (await until(async () => (await A.count("#starter li")) === 1)) &&
    (await A.says("#starter li", "Add three places")) &&
    (await A.says("#startMore", "1 of")),
  await A.text("#starter"),
);
await shot(A, "steps-one");
await p.focus("#startMore");
await p.keyboard.press("Enter");
ok(
  "a press shows all of them, and the focus stays on it",
  (await until(async () => (await A.count("#starter li")) > 3)) &&
    (await A.count("#starter .ok")) === 1 &&
    (await A.until(() => document.activeElement?.id === "startMore")) &&
    (await p.getAttribute("#startMore", "aria-expanded")) === "true",
);
await shot(A, "steps-open");
await A.click("#startMore");
ok("another folds them again", await until(async () => (await A.count("#starter li")) === 1));

/* ---------- a name is typed once ---------- */
await A.click("#sOpen");
await p.fill("#tq", "azul");
await A.click("#addSought");
ok("the name that was searched for is searched for outside at once", await A.says("#f-found button", "Café azul"));
await shot(A, "found-by-itself");
await A.click("#f-found button");
ok(
  "the one that is chosen gives the place its real name",
  await A.until(() => /** @type {any} */ (document.querySelector("#f-name")).value === "Café azul"),
);

/* ---------- Save, however high the drawer stands ---------- */
await A.click("#handle");
ok("half open, Save shows", await inSight(A, '#f button[type="submit"]'));
await shot(A, "form-half");
await A.click('#f button[type="submit"]');

/* ---------- one after the other ---------- */
ok("its page offers to add another place", await inSight(A, "#addMore"));
ok("the search is over with it: Back leads to the list", await A.says("#back", "All"), await A.text("#back"));
await shot(A, "add-another");
await A.click("#addMore");
await A.has("#f");
ok(
  "that is an empty form",
  (await p.inputValue("#f-name")) === "" && (await p.inputValue("#f-where")) === "" && !(await A.count("#f-found")),
);
await A.toList();
await A.openPlace(await p.evaluate(() => /** @type {any} */ (document.querySelector("#scroll .card")).dataset.id));
ok("a place that is opened later doesn't offer it", !(await A.count("#addMore")));
await A.toList();

/* ---------- the + of a list that fills the screen ---------- */
for (let i = 1; i < 12; i++)
  await put(`p${i}`, { name: `Lookout ${i}`, ...spot(i), ...(i < 5 ? { day: "2027-06-08", time: `1${i}:00` } : {}) });
await A.has('.card[data-id="p11"]');
ok("half open, the + is the one on the map", !(await A.count("#addOver")) && (await inSight(A, "#addBtn")));
await A.click("#handle");
ok("full, the list has one of its own", await inSight(A, "#addOver"));
await shot(A, "plus-full");
await p.evaluate(() => {
  const list = document.querySelector("#scroll");
  list.scrollTop = list.scrollHeight;
});
ok(
  "it covers nothing of the last card",
  await A.until(() => {
    const last = [...document.querySelectorAll("#scroll .card")].at(-1).getBoundingClientRect();
    return last.bottom <= document.querySelector("#addOver").getBoundingClientRect().top + 1;
  }),
);
await A.click("#addOver");
ok("it opens the form", (await A.has("#f")) && !(await A.count("#addOver")));
await A.toList();
await A.ctx.close();

/* ---------- on the way ---------- */
const ben = await addPerson(t, "Ben", "editor");
must(await t.api(t.owner, "PATCH", "doc/places/p1", { done: true }));
const B = await at("2027-06-08T08:00:00Z", ben.id, 1, true);
ok("during the trip the list opens on today", (await pressed(B)) === "2027-06-08");
ok("what comes next is on top, and what is done is folded", await shows("p2,p3,p4", B), await cards(B));
ok("the fold says how many", await B.says("#doneFold", "Been there (1)"));
await shot(B, "today");
await B.click("#doneFold");
ok("a press shows them", await shows("p2,p3,p4,p1", B), await cards(B));
await B.click('#days [data-day=""]');
ok("All shows all", await until(async () => (await B.count("#scroll .card")) > 8));
await B.click('#days [data-day="2027-06-08"]');
await shows("p2,p3,p4,p1", B);

// the next morning, in an app that stayed open
await put("n1", { name: "Morning market", day: "2027-06-09", ...spot(3) });
await B.has('#days [data-day="2027-06-09"]:not(.free)');
await B.p.clock.fastForward(24 * 3_600_000);
await B.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
ok("back in the app the next day, the list is on the new day", await shows("n1", B), await cards(B));
await B.click('#days [data-day="2027-06-10"]');
await B.p.clock.fastForward(24 * 3_600_000);
await B.p.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
await B.has('#days [data-day="2027-06-10"][aria-current]');
ok("a day that somebody chose stays", (await pressed(B)) === "2027-06-10");

// a link to a place, and a day without plans
const link = `${B.p.url().split("#")[0]}#place/p7`;
await B.p.goto("about:blank"); // (a new page, as from a message: not a step in the open one)
await B.p.goto(link);
ok("a link to a place opens that place", await B.says(".dtitle", "Lookout 7"));
await B.ctx.close();
const C = await at("2027-06-07T08:00:00Z", "owner", 1);
ok("on a day without plans all places show", (await pressed(C)) === "" && (await C.count("#scroll .card")) > 8);

/* ---------- settings: Save at half height ---------- */
await C.p.goto(`${C.p.url().split("#")[0]}#settings`);
await C.click("#at-trip");
await C.p.locator("#tripSettings input").first().fill("Four fine days");
await C.has("#tripSave");
await C.click("#handle");
ok("half open, the settings' Save shows", await inSight(C, "#tripSave"));
await shot(C, "settings-half");
await C.click("#handle");
await C.toList();
await C.click("#leaveUnsaved");
await C.toList();

/* ---------- a stay, with somebody else on the trip ---------- */
for (const { id } of (await docs(t)).filter((x) => x.data?.cat === "stay"))
  must(await t.api(t.owner, "DELETE", `doc/places/${id}`));
await C.click("#menuBtn");
await C.says("#homeBtn", "Add where you stay"); // (the app has heard that the stay is gone)
await C.click("#homeBtn");
ok("with nobody ticked, a stay is for everyone, and it says so", await C.says("#f", "Nobody ticked"));
await C.p.locator("#f-guests input").first().check();
ok("with somebody ticked, it says what that does", await C.says("#f", "Their distances and home button"));
await shot(C, "stay-form-two");
await C.ctx.close();
await done();
