// The frame around the screens: the list "Not saved", the page that covers a trip, the row of categories
// with a mouse and the keys, and the wheel in a narrow window.   test/local.sh frame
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

// The same row with the keys
/** The chips that the end of the row or an arrow covers more than a hair of, each while it has the focus. */
const covered = async (dir) => {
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
    await d.p.keyboard.press(dir === "rtl" ? "ArrowLeft" : "ArrowRight");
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
  const bad = await covered(dir);
  ok(`${width} ${dir}: with the arrow keys every category shows whole`, !bad.length, bad.join(", "));
}
await d.p.evaluate(() => {
  document.documentElement.dir = "ltr";
});

// The mouse shows which pin and which card belong together, and nothing jumps or is drawn again for it
await d.p.setViewportSize({ width: 1280, height: 800 });
await d.p.mouse.move(700, 790);
await sleep(300);
const lifted = () => d.p.evaluate(() => document.querySelector(".pin.lift")?.getAttribute("data-pin") ?? "");
// (the first card whose pin stands free: the nearest place may lie under the mark of the stay)
const first = await d.p.evaluate(() => {
  const pins = /** @type {any} */ (window).__pinPts();
  const ids = [...document.querySelectorAll("#scroll .card[data-id]")].map((el) => /** @type {any} */ (el).dataset.id);
  return ids.find((id) => {
    const pin = pins.find((p) => p.id === id);
    if (!pin || document.elementFromPoint(pin.x, pin.y)?.closest(".leaflet-marker-icon")) return false;
    return pins.every((p) => p === pin || Math.hypot(p.x - pin.x, p.y - pin.y) > 30);
  });
});
const card = `#scroll .card[data-id="${first}"]`;
const view = () => d.p.evaluate(() => JSON.stringify(/** @type {any} */ (window).__map.getCenter()));
const before = await view();
const name = await d.text(`${card} h3`);
await d.p.evaluate(() => {
  const w = /** @type {any} */ (window);
  w.__drawn = 0;
  const watch = new MutationObserver((all) => {
    w.__drawn += all.length;
  });
  watch.observe(/** @type {any} */ (document.querySelector("#scroll")), { childList: true, subtree: true });
});
await d.p.hover(card);
ok(
  "the mouse on a card lifts its pin",
  await d.until((id) => !!document.querySelector(`.pin.lift[data-pin="${id}"]`), first),
);
ok("and names it", (await d.text(".pintip")) === name, await d.text(".pintip"));
ok("the map stays where it is", (await view()) === before);
await d.p.mouse.move(700, 790);
ok("away from it, the pin is as before", await d.gone(".pin.lift"));
const at = await d.p.evaluate((id) => {
  const w = /** @type {any} */ (window);
  const spot = w.__pinPts().find((pin) => pin.id === id);
  return spot && [spot.x, spot.y];
}, first);
await d.p.mouse.move(at[0], at[1]);
ok("the mouse on a pin tints its card", await d.has(`${card}.pointed`));
ok("and only that one", (await d.count(".card.pointed")) === 1 && (await lifted()) === first);
await d.p.mouse.move(700, 790);
ok("away from it, the card is as before", await d.gone(".card.pointed"));
ok("the list was not drawn again", (await d.p.evaluate(() => /** @type {any} */ (window).__drawn)) === 0);
await d.p.focus("#sortBtn, #sortNear");
await d.p.keyboard.press("Tab");
for (let i = 0; i < 6 && !(await d.count(".card:focus")); i++) await d.p.keyboard.press("Tab");
ok("the Tab key on a card lifts its pin too", await d.has(".pin.lift"));

// What the panel has instead of a row for the handle, and what a button with only an icon is
const box = (s) =>
  d.p.evaluate((s) => {
    const { top, bottom, left, right, width, height } = /** @type {any} */ (
      document.querySelector(s)
    ).getBoundingClientRect();
    return { top, bottom, left, right, width, height };
  }, s);
await d.live();
const clipped = () => d.p.evaluate(() => getComputedStyle(document.querySelector(".livedot")).clipPath !== "none");
ok(
  "all is well and nobody else is there: nothing to see, and a screen reader hears “Live”",
  (await clipped()) && (await d.p.locator(".sheethead [role=status].livedot").textContent()) === "Live",
);
const other = await open(t, "ben");
await other.live();
await d.click("#menuPeople"); // (only there the server says who is online)
ok(
  "who else is there is said",
  (await d.says(".livedot", "Ben online")) && !(await clipped()),
  await d.p.evaluate(() => document.querySelector(".livedot")?.outerHTML || ""),
);
const [live, back, title] = [await box(".sheethead .livedot"), await box("#back"), await box("#adminTitle")];
ok(
  "in the row of the title, beside it",
  live.top >= back.top && live.bottom <= back.bottom && live.left >= back.right && title.left - live.right < 20,
  JSON.stringify([live, title]),
);
await d.toList();
await d.p.context().setOffline(true);
ok("“Offline” is always shown", (await d.says(".livedot", "Offline")) && !(await clipped()));
await d.p.context().setOffline(false);
await d.live();
await other.ctx.close();
ok("no empty row over it", (await box("#sheethead")).top - (await box("#sheet")).top < 2);
const over = ["#sOpen", "#fOpen", "#zoomIn", "#zoomOut", "#locBtn", "#addBtn"];
const boxes = await Promise.all(over.map(box));
ok(
  "all buttons over the map are 44 px high, and those on the right stand in one line",
  boxes.every((b) => b.height === 44) && new Set(boxes.slice(4).map((b) => b.right)).size === 1,
  JSON.stringify(boxes.map((b) => [b.width, b.height, b.right])),
);
const [search, bar] = [boxes[0], await box(".bar .chiprow")];
ok("the chips are in line with the search", search.top === bar.top && search.bottom === bar.bottom);
const untitled = () =>
  d.p.evaluate(() =>
    [...document.querySelectorAll("button[aria-label]:not([aria-hidden])")]
      .filter((b) => !(b.textContent || "").trim() && !(/** @type {any} */ (b).title) && b.id !== "handle")
      .map((b) => b.outerHTML.slice(0, 80)),
  );
ok("every button with only an icon has a tooltip", !(await untitled()).length, (await untitled()).join());

// "/" goes to the search, but is a letter where something is typed
await d.p.keyboard.press("/");
ok("“/” goes to the search", (await focused("#tq")) && (await d.p.inputValue("#tq")) === "");
await d.p.keyboard.type("a/b");
ok("in a field it is a letter", (await d.p.inputValue("#tq")) === "a/b");
await d.p.keyboard.press("Escape");
await d.gone(".top.searching");

// In the dark: white drawings on the categories' colours as on the pins (a stay is the other way round), readable dots
await d.p.emulateMedia({ colorScheme: "dark" });
await d.p.click("#addBtn");
await d.has(".catpick");
const drawings = await d.p.evaluate(() =>
  [...document.querySelectorAll(".catpick label")].map((l) => [
    /** @type {any} */ (l.querySelector("input")).value,
    getComputedStyle(/** @type {any} */ (l.querySelector(".ci"))).color,
  ]),
);
ok(
  "dark: the drawings of the categories are white, that of a stay is not",
  drawings.every(([key, color]) => (color === "rgb(255, 255, 255)") === (key !== "stay")),
  JSON.stringify(drawings),
);
ok(
  "what folds has the app's arrow",
  await d.p.evaluate(() => {
    const summary = /** @type {any} */ (document.querySelector("details.more summary"));
    return getComputedStyle(summary).listStyleType === "none" && getComputedStyle(summary, "::after").width === "8px";
  }),
);
await d.p.click(".back");
await d.has("#menuBtn");
ok(
  "dark: the dots of the categories are lighter",
  await d.p.evaluate(() => {
    const dot = /** @type {any} */ (document.querySelector("#chips .chip i"));
    return getComputedStyle(dot).backgroundImage.includes("rgba(255, 255, 255, 0.25)");
  }),
);
await d.p.emulateMedia({ colorScheme: "light" });
await d.click("#menuBtn");
await d.click("#menuPeople");
await d.has(".prow .achip");
const [row, who] = [await box(".prow"), await box(".prow .achip")];
ok("a person's name stands at the top of the card", who.top - row.top < 14, String(who.top - row.top));
await d.p.click(".back");
await d.has("#menuBtn");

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
await d.p.setViewportSize({ width: 320, height: 640 });
await d.ctx.setOffline(true);
ok(
  "that there is no connection stands beside it, also on a small phone",
  await d.until(() => {
    const boxes = [".livedot", "#handle span", "#notSaved"].map((s) =>
      document.querySelector(s)?.getBoundingClientRect(),
    );
    return (
      document.querySelector(".livedot")?.textContent === "Offline" &&
      getComputedStyle(document.querySelector(".livedot")).clipPath === "none" &&
      boxes[0].right < boxes[1].left &&
      boxes[1].right < boxes[2].left
    );
  }),
);
await d.ctx.setOffline(false);
await d.p.setViewportSize({ width: 1280, height: 800 });
// (the panel has a button of its own, in the row of the title: the one beside the handle goes, and the focus with it)
await d.has(".sheethead #notSaved");
await d.p.focus("#notSaved");
await d.p.keyboard.press("Enter");
ok("its list opens over everything", await d.has("dialog[open] #notSavedList"));
ok("it says what the edit was", /Mark as (not )?visited/.test(await d.text("#notSavedList")));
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
ok("and what to do", /You’re no longer in “.+”.*your passkey brings you back/s.test(await d.text(".getinpage")));
ok("its heading has the focus", await focused("h1"));
ok("and names the tab", (await d.p.title()) === (await d.text("h1")));
ok("nothing of the trip is behind it", (await d.count("#map, #sheet")) === 0);
await d.p.keyboard.press("Tab");
ok("the next stop is the passkey of an owner", await focused(".waycard .btn"));
await d.p.keyboard.press("Tab");
ok("then the other ways in, folded", await focused(".waycard summary"));
await d.p.keyboard.press("Enter");
await d.p.keyboard.press("Tab");
ok("opened, the field for the code", await focused("#incode"));
await sleep(400); // (a zoom takes a quarter of a second)
await done();
