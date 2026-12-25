// The frame around the screens: the list "Not saved", the page that covers a trip, the row of categories with a mouse.   test/local.sh frame
import { done, ok, open, sampleTrip, sleep } from "./helpers.mjs";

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
ok("signed out: a page says so", await d.has(".getinpage"));
ok("its heading has the focus", await focused("h1"));
ok("and names the tab", (await d.p.title()) === (await d.text("h1")));
ok("nothing of the trip is behind it", (await d.count("#map, #sheet")) === 0);
await d.p.keyboard.press("Tab");
ok("the next stop is the field for the code", await focused("#incode"));
await sleep(400); // (a zoom takes a quarter of a second)
await done();
