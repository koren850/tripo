// The frame around the screens: the list "Not saved", the page that covers a trip, the row of categories
// with a mouse and the Tab key, and the wheel in a narrow window.   test/local.sh frame
import { done, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const d = await open(t, "anna", { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
await d.has("#scroll .card[data-id]");
const focused = (selector) => d.until((s) => !!document.activeElement?.matches(s), selector);

// The row of categories
const scrolled = () => d.p.evaluate(() => Math.abs(document.querySelector("#chips").scrollLeft));
ok("an arrow says that there are more categories", await d.has(".chipmore.after"));
await d.p.mouse.move(700, 30);
await d.p.mouse.wheel(0, 150);
ok("the wheel turns the row sideways", await d.has(".chipmore.before"));
await d.p.click(".chipmore.before");
ok("the arrow goes back to its start", (await d.gone(".chipmore.before")) && (await scrolled()) < 5);

// The same row with the Tab key
/** The chips that the end of the row or an arrow covers more than a hair of, each while it has the focus. */
const covered = async () => {
  await d.p.evaluate(() => {
    document.querySelector("#chips").scrollLeft = 0;
    /** @type {any} */ (document.querySelector("#handle, #sOpen")).focus();
    /** @type {any} */ (document.querySelector("#chips .chip")).focus();
  });
  const bad = [];
  const n = await d.count("#chips .chip");
  for (let i = 0; i < n; i++) {
    await sleep(250);
    const hidden = await d.p.evaluate(() => {
      const chip = document.activeElement;
      if (!chip?.matches("#chips .chip")) return "the focus left the row";
      const { left, right } = chip.getBoundingClientRect();
      const row = document.querySelector("#chips").getBoundingClientRect();
      const arrows = [...document.querySelectorAll("#chips ~ .chipmore")].map((a) => a.getBoundingClientRect());
      const free =
        left >= row.left - 1 &&
        right <= Math.min(row.right, innerWidth) + 1 &&
        arrows.every((a) => a.right <= left + 1 || a.left >= right - 1);
      return free ? "" : chip.textContent;
    });
    if (hidden) bad.push(hidden);
    await d.p.keyboard.press("Tab");
  }
  return bad;
};
for (const [width, dir] of /** @type {[number, string][]} */ ([
  [1366, "ltr"],
  [1280, "ltr"],
  [1024, "ltr"],
  [768, "ltr"],
  [1366, "rtl"],
  [768, "rtl"],
])) {
  await d.p.setViewportSize({ width, height: 800 });
  await d.p.evaluate((x) => {
    document.documentElement.dir = x;
  }, dir);
  await sleep(200);
  const bad = await covered();
  ok(`${width} ${dir}: with the Tab key every category shows whole`, !bad.length, bad.join(", "));
}
await d.p.evaluate(() => {
  document.documentElement.dir = "ltr";
});

// A narrow window with a mouse has the drawer of a phone: the wheel gets to the end of the list and of a place
await d.p.setViewportSize({ width: 720, height: 780 });
for (const [what, last] of [
  ["the list", "#scroll .card, #doneFold"],
  ["a place", "#hist"],
]) {
  if (last === "#hist") {
    await d.p.keyboard.press("Escape");
    await d.click("#scroll .card[data-id]");
    await d.has(last);
  }
  await d.p.focus("#handle");
  await d.p.keyboard.press("End");
  await d.p.keyboard.press("ArrowUp"); // half open
  await sleep(500);
  await d.p.mouse.move(360, 700);
  await d.p.mouse.wheel(0, -100);
  await sleep(500);
  const top = () => d.p.evaluate(() => document.querySelector("#sheet").getBoundingClientRect().top);
  ok(`720: the wheel turned up leaves ${what} half open`, (await top()) > 300, await top());
  const end = await until(async () => {
    await d.p.mouse.wheel(0, 900);
    return d.p.evaluate(
      (s) => [...document.querySelectorAll(s)].at(-1)?.getBoundingClientRect().bottom <= innerHeight,
      last,
    );
  }, 15_000);
  ok(`720: the wheel gets to the end of ${what}`, end);
}
await d.toList();
await d.p.setViewportSize({ width: 1280, height: 800 });

// An edit that the server refuses
/** Every change gets this answer from now on; without `all`, what is only read goes on to the server. */
const answer = async (status, error, all = false) => {
  await d.p.unrouteAll();
  await d.p.route(/\/t\/[^/]+\/api\//, (route) =>
    !all && ["GET", "HEAD"].includes(route.request().method())
      ? route.fallback()
      : route.fulfill({ status, contentType: "application/json", body: JSON.stringify({ error }) }),
  );
};
await d.click("#scroll .card[data-id]");
await d.has("#tDone");
await answer(403, "archived");
await d.click("#tDone");
ok("a refused edit shows a button", await d.has("#notSaved"));
await d.p.focus("#notSaved");
await d.p.keyboard.press("Enter");
ok("its list opens over everything", await d.has("dialog[open] #notSavedList"));
ok("it says what the edit was", /Mark (done|as not done)/.test(await d.text("#notSavedList")));
for (let i = 0; i < 6; i++) await d.p.keyboard.press("Tab");
ok("the Tab key doesn't reach what is behind it", !(await d.count("#app .top :focus, #sheet :focus, #map :focus")));
await d.p.keyboard.press("Escape");
ok("Escape closes only the list", (await d.gone("#notSavedList")) && (await d.count("#tDone")) === 1);
ok("and the focus is on its button again", await focused("#notSaved"));

// Signed out, while the map zooms: Leaflet has nothing left to finish on a map that is gone (done() looks for errors)
await d.p.evaluate(() => {
  const map = /** @type {any} */ (window).__map;
  const zooming = setInterval(() => {
    if (map._mapPane) map.setZoom(map.getZoom() > 15 ? 14 : 17, { animate: true });
    else clearInterval(zooming);
  }, 10);
});
await answer(401, "unauthorized", true);
await d.click("#tMust");
ok("signed out from elsewhere: a page says so", await d.has(".getinpage"));
ok(
  "and what to do",
  /no longer have access.*Ask the trip’s owner for a new invitation/s.test(await d.text(".getinpage")),
);
ok("its heading has the focus", await focused("h1"));
ok("and names the tab", (await d.p.title()) === (await d.text("h1")));
ok("nothing of the trip is behind it", (await d.count("#map, #sheet")) === 0);
await d.p.keyboard.press("Tab");
ok("the next stop is the other ways in, folded", await focused(".waycard summary"));
await d.p.keyboard.press("Enter");
await d.p.keyboard.press("Tab");
ok("opened, the field for the code", await focused("#incode"));
await sleep(400); // (a zoom takes a quarter of a second)
await done();
