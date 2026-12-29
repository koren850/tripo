// The list and a place's page: one status on a card, done places folded, "want" marks on every phone and the order they
// make, a link to one place, Undo after a delete, photo credits and missing photos, opening hours; what someone alone on
// a trip does not see; and no word of an assistant while none is connected.   test/local.sh place
import {
  BASE,
  addPerson,
  checkedAgo,
  device,
  done,
  emptyTrip,
  get,
  invite,
  must,
  ok,
  open,
  press,
  sampleTrip,
  sleep,
  tab,
  until,
} from "./helpers.mjs";

const t = await sampleTrip();
const put = async (id, d) => must(await t.api(t.owner, "PUT", `doc/places/${id}`, d));
const photo = (i) => `asset:${i.toString(16).padStart(32, "a")}`;
const bare = (i) => photo(i).slice(6);
const LONG = "Miradouro".repeat(9);
const always = Object.fromEntries(
  ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["00:00", "24:00"]]]),
);
const never = Object.fromEntries(Object.keys(always).map((d) => [d, []]));
await put("t-all", {
  name: "Test Everything",
  cat: "food",
  sub: "local",
  lat: 38.711,
  lng: -9.1301,
  about: "All at once.",
  by: "assistant",
  why: "Quiet garden",
  must: true,
  book: true,
  status: "check",
  rating: 4.6,
  veg: "great",
  crowd: "busy",
  open: always,
  img: photo(1),
  imgs: [photo(2)],
  credits: { [bare(1)]: { author: "Ana Exemplo", license: "CC BY 4.0", source: "https://example.org/photo" } },
});
await put("t-done", { name: "Test Done", cat: "sight", lat: 38.712, lng: -9.1302, done: true });
await put("t-bare", { name: LONG, cat: "sight", lat: 38.713, lng: -9.1303, status: "closed", open: never });
const A = await open(t, "anna", { permissions: ["clipboard-read", "clipboard-write"] });
const B = await open(t, "ben", { model: "iPhone 15" });
await A.live();
await B.live();
const shows = (d, id) => d.has(`[data-id="${id}"]`);
const words = (d) => d.p.evaluate(() => document.body.innerText);
/** Everything to tap in there that is smaller than 44 px, with its hit area (::after). */
const small = (d, sel) =>
  d.p.evaluate(
    (sel) =>
      [...document.querySelectorAll(sel)]
        .filter((e) => e.getClientRects().length)
        .map((e) => {
          const r = e.getBoundingClientRect();
          const a = getComputedStyle(e, "::after");
          return [
            (e.id || e.textContent || "").slice(0, 20),
            Math.round(
              Math.max(r.height, a.content !== "none" && a.position === "absolute" ? parseFloat(a.height) || 0 : 0),
            ),
          ];
        })
        .filter(([, h]) => Number(h) < 44),
    sel,
  );

/* ---------- the list ---------- */
ok(
  "the heading is the trip's name, with how many places",
  (await A.says(".sheet h2", "Sample trip")) && /\d+ places/.test(await A.text(".headtext .small")),
  await A.text(".headtext"),
);
ok(
  "a card has one status at most",
  (await A.until(() => document.querySelectorAll('[data-id="t-all"] .badge').length === 1)) &&
    /Book ahead/.test(await A.text('[data-id="t-all"]')) &&
    !(await A.p.evaluate(() =>
      [...document.querySelectorAll("#scroll .card")].some((c) => c.querySelectorAll(".badge").length > 1),
    )),
);
ok("nothing speaks of an assistant while none is connected", !/Claude|ssistant/.test(await words(A)));
ok("“Nearest” says from where", await A.says("#distFrom", "Nearest first, from our Airbnb"), await A.text("#distFrom"));
ok("only two buttons float on the map", (await A.count(".fab button")) === 2);
ok(
  "done places wait folded at the end",
  !(await A.count('[data-id="t-done"]')) && (await A.says("#doneFold", "Been there (1)")),
);
await A.click("#doneFold");
ok("the fold with the done places opens", await shows(A, "t-done"));
await A.openPlace("t-done");
await A.toList();
ok("the fold with the done places is still open when you come back", await shows(A, "t-done"));
await A.click("#doneFold");
await A.gone("#doneList");
await A.click("#sOpen");
await A.p.fill("#tq", "Test Done");
ok("a search finds a done place too", await shows(A, "t-done"));
await A.click("#tqx");
await A.click("#menuBtn");
ok("the menu opens with its first item focused", await A.until(() => document.activeElement?.id === "newsBtn"));
await A.p.keyboard.press("ArrowDown");
const secondItem = await A.p.evaluate(() => document.activeElement?.id);
ok("the arrow down goes to the menu's second item", secondItem === "homeBtn", secondItem);
await A.p.keyboard.press("Escape");
ok(
  "Escape closes the menu, and the focus is back on its button",
  await A.until(
    () => /** @type {any} */ (document.querySelector("#tripMenu")).hidden && document.activeElement?.id === "menuBtn",
  ),
);
ok(
  "a very long name stays inside its card",
  await A.p.evaluate(() => {
    const c = document.querySelector('[data-id="t-bare"]');
    return (
      !!c &&
      [...c.querySelectorAll("*")].every((e) => e.getBoundingClientRect().right <= c.getBoundingClientRect().right + 1)
    );
  }),
);
await A.click("#menuBtn");
await A.until(() => !(/** @type {any} */ (document.querySelector("#tripMenu")).hidden));
const lows = await small(A, "#scroll button, #sheethead button");
ok("everything in the list is easy to tap", !lows.length, JSON.stringify(lows));
await A.click("#menuBtn");

/* ---------- want ---------- */
await A.openPlace("sample-7");
await A.click("#tWant");
ok(
  "wanting shows at once",
  (await A.until(() => document.querySelector("#tWant")?.getAttribute("aria-pressed") === "true")) &&
    (await A.says("#whoWants", "Want to go: you")),
  await A.text("#whoWants"),
);
await B.openPlace("sample-7");
ok("wanting shows on the other phone, with the name", await B.says("#whoWants", "Anna"), await B.text("#whoWants"));
await B.click("#tWant");
ok("two of them", await A.says("#whoWants", "you and Ben"), await A.text("#whoWants"));
await B.toList();
await B.openPlace("sample-9");
await B.click("#tWant");
await A.toList();
await A.click("#sortWant");
ok(
  "“Most wanted” puts them first, with their counts",
  (await A.until(
    () =>
      [...document.querySelectorAll("#scroll .card")]
        .slice(0, 2)
        .map((c) => /** @type {any} */ (c).dataset.id)
        .join() === "sample-7,sample-9",
  )) &&
    (await A.says('[data-id="sample-7"] .wants', "2")) &&
    (await A.says('[data-id="sample-9"] .wants', "1")),
  (await A.cards()).slice(0, 3).join(),
);
await A.p.focus("#sortWant");
await A.p.keyboard.press("ArrowRight");
ok(
  "the arrow keys choose the order",
  await A.until(
    () => document.activeElement?.id === "sortNear" && document.activeElement.getAttribute("aria-checked") === "true",
  ),
);
await B.click("#tWant");
ok(
  "taking it back",
  (await until(async () => !(await get(t, "marks", "sample-9.ben")))) && (await A.gone('[data-id="sample-9"] .wants')),
);

/* ---------- the page ---------- */
await A.openPlace("t-all");
ok("open now", await A.says("#openNow", "Open now"));
ok(
  "the photo has its credit",
  (await A.says("#credit", "Ana Exemplo")) &&
    /CC BY 4\.0/.test(await A.text("#credit")) &&
    (await A.p.evaluate(
      () => document.querySelector("#credit a")?.getAttribute("href") === "https://example.org/photo",
    )),
);
await A.click(".gdots button:nth-child(2)");
ok("the credit goes with its photo", await A.gone("#credit"));
ok(
  "the reason to go is there, without a word of an assistant",
  /Quiet garden/.test(await words(A)) && !/Claude|ssistant/.test(await words(A)),
);
const inReach = () =>
  A.p.evaluate(() => {
    const s = /** @type {any} */ (document.querySelector("#scroll")).getBoundingClientRect();
    const b = [...document.querySelectorAll(".actbar .act")].map((x) => x.getBoundingClientRect());
    return b.length === 4 && b.every((r) => r.top >= s.top - 1 && r.bottom <= innerHeight && r.height >= 44);
  });
await sleep(500);
ok(
  "half open: the four actions are on the screen",
  (await A.until(() => !document.querySelector("#app")?.classList.contains("sheet-high"))) && (await inReach()),
);
await A.p.evaluate(() => {
  /** @type {any} */ (document.querySelector("#scroll")).scrollTop = 99999;
});
ok("half open: the four actions are on the screen also after scrolling to the end", await inReach());
const low = await small(A, "#scroll button, #scroll a, #sheethead button");
ok("everything on the page is easy to tap", !low.length, JSON.stringify(low));
await A.toList();
await A.openPlace("t-bare");
ok("closed today", (await A.says("#openNow", "Closed today")) || (await A.says(".note", "Closed")));
ok("a place without a photo offers to add one", await A.has("#addPhoto"));
ok(
  "the long name wraps",
  await A.p.evaluate(() => {
    const s = document.querySelector("#scroll");
    return !!s && s.scrollWidth <= s.clientWidth + 1;
  }),
);

/* ---------- what people wrote: lines, links, numbers ---------- */
await A.toList();
await put("t-words", {
  name: "Test Words",
  cat: "food",
  lat: 38.7115,
  lng: -9.1301,
  rating: 4.4,
  hours: "Daily 0:00–24:00",
  open: always,
  notes: `First line\nשורה שנייה\n\nMenu: https://example.org/${"long-".repeat(30)}end, call +351 21 555 01 23. <b>bold</b>`,
});
await put("t-nopin", { name: "Test No Pin", cat: "food", hours: "Daily, ring the bell", open: always });
await A.openPlace("t-words");
await A.has("#notes p");
const wrote = await A.p.evaluate(() => ({
  lines: [...document.querySelectorAll("#notes p")].map((p) => [p.getAttribute("dir"), p.className, p.textContent]),
  links: [...document.querySelectorAll("#notes p a")].map((a) => [
    a.getAttribute("href"),
    a.getAttribute("rel"),
    a.getAttribute("target"),
  ]),
  bold: document.querySelectorAll("#notes b").length,
  wide: document.querySelector("#scroll").scrollWidth - document.querySelector("#scroll").clientWidth,
  high: document.querySelector("#notes .weblink").getBoundingClientRect().height,
}));
ok(
  "notes keep their lines, each in its own direction",
  wrote.lines.length === 3 && wrote.lines.every(([dir]) => dir === "auto") && wrote.lines[2][1] === "gap",
  JSON.stringify(wrote.lines).slice(0, 120),
);
ok(
  "the address and the number in them can be pressed, and text is only text",
  wrote.links.length === 2 &&
    /^https:\/\/example\.org\/[^,]*end$/.test(wrote.links[0][0]) &&
    wrote.links[0][1] === "noopener noreferrer" &&
    wrote.links[0][2] === "_blank" &&
    wrote.links[1][0] === "tel:+351215550123" &&
    !wrote.bold,
  JSON.stringify(wrote.links).slice(-120),
);
ok("a long address takes one line", wrote.wide <= 1 && wrote.high < 40, `${wrote.wide} ${wrote.high}`);
ok(
  "hours in words that only repeat the week are left out",
  (await A.count(".week")) === 1 && !/0:00–24:00/.test(await A.text("#scroll")),
);
ok(
  "Google Maps is a link beside the rating",
  (await A.says(".rc #gmaps", "Reviews on Google Maps")) && (await A.count("#gmaps")) === 1,
);
const lowWords = await small(A, "#scroll button, #scroll a:not(p *), #sheethead button");
ok("the pencil and that link are easy to tap", !lowWords.length, JSON.stringify(lowWords));

/* ---------- a place without a position ---------- */
await A.toList();
await A.openPlace("t-nopin");
ok(
  "no position: the main button adds a pin, and there are no directions",
  (await A.says(".actbar .primary", "Add a pin")) && !(await A.count("#tDir")),
);
ok("hours in words that say more stay beside the week", /ring the bell/.test(await A.text("#scroll")));
await A.click("#tPin");
ok(
  "it opens the form where the point is asked for",
  await A.until(() => document.activeElement?.id === "f-where"),
  await A.p.evaluate(() => document.activeElement?.id || ""),
);
await A.toList();

/* ---------- a member ---------- */
const M = await open(t, "mia");
await M.openPlace("t-nopin");
ok(
  "a member reads that it isn't on the map yet",
  (await M.says("#noPin", "Not on the map yet")) && !(await M.count("#tPin")) && !(await M.count("#tDir")),
);
ok("a member has no Edit, and may add no photo", !(await M.count("#edit")) && !(await M.count("#addPhoto")));
ok("in a group there is no empty note to fill in: they comment", !(await M.count("#noteEdit")));
must(await t.api(t.owner, "PATCH", "doc/places/t-nopin", { notes: "Knock" }));
await M.says("#notes p", "Knock");
await M.click("#noteEdit");
await M.has("#noteText");
ok("the note's field has the focus", await M.until(() => document.activeElement?.id === "noteText"));
await M.p.fill("#noteText", "Knock twice");
await M.click('#nf button[type="submit"]');
ok(
  "a member changes a note from before in place",
  (await M.says("#notes p", "Knock twice")) &&
    (await until(async () => (await get(t, "places", "t-nopin")).data.notes === "Knock twice")),
);
ok("after that its pencil has the focus", await M.until(() => document.activeElement?.id === "noteEdit"));
/** The movements of an icon that a press starts. */
const moves = (d, sel) =>
  d.p.evaluate((sel) => {
    const button = /** @type {any} */ (document.querySelector(sel));
    button.click();
    return button.querySelector("svg").getAnimations().length;
  }, sel);
ok("“We’ve been here” answers with its icon", (await moves(M, "#tDone")) === 1);
await M.has('#tDone[aria-pressed="true"]');
await sleep(400);
ok("switched off again it doesn't", (await moves(M, "#tDone")) === 0);
await M.p.emulateMedia({ reducedMotion: "reduce" });
ok("nor for who wants less motion", (await moves(M, "#tWant")) === 0);
await M.ctx.close();

/* ---------- a link to one place ---------- */
await A.openPlace("t-bare");
await A.p.evaluate(() => {
  Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
});
await A.click("#tShare");
await A.says("#toast", "Link copied");
const link = await A.p.evaluate(() => navigator.clipboard.readText());
ok("sharing copies a link to the place", link === `${BASE}/${t.slug}/#place/t-bare`, link);
const C = await tab(B);
await C.p.goto(`${BASE}/${t.slug}/#place/t-all`);
ok(
  "the link opens the place, and the address goes on naming it",
  (await C.says(".dtitle", "Test Everything")) && (await C.until(() => location.hash === "#place/t-all")),
);
await C.back();
ok(
  "back from a place that a link opened is the list, with a clean address",
  (await C.has("#scroll .card")) && (await C.gone(".dtitle")) && (await C.until(() => !location.hash)),
);
await C.p.evaluate(() => {
  location.hash = "#place/gone";
});
ok("a link to a place that is gone says so", await C.says("#toast", "isn’t on this map any more"));
await C.p.close();
const N = await device({ who: "someone new" });
await N.p.goto(`${BASE}/${t.slug}/#place/t-all`);
ok("someone who isn't in yet is asked to sign in", (await N.has(".getin")) && !/Test Everything/.test(await words(N)));
await press(N, await invite(t, "mia"));
ok(
  "after joining with an invitation, someone who opened a link gets the place, not just the trip",
  await N.says(".dtitle", "Test Everything"),
);
await N.toList();
await N.p.reload();
ok("the place of the link opens only once", (await N.loaded()) && !(await N.count(".dtitle")));
await N.ctx.close();

/* ---------- a photo that can't be shown ---------- */
const LOST = `asset:${"b".repeat(32)}`; // no such photo in the trip
await A.toList();
await put("t-broken", { name: "Test Broken", cat: "sight", lat: 38.714, lng: -9.1304, img: LOST });
await shows(A, "t-broken");
await A.openPlace("t-broken");
ok(
  "a missing photo gives a plain card, not a broken picture",
  (await A.has(".nopic")) && !(await A.count(".gstrip img")),
);

/* ---------- delete and Undo ---------- */
await B.toList();
await shows(B, "t-broken");
for (const [what, back] of /** @type {[string, () => Promise<unknown>][]} */ ([
  ["Escape", () => A.p.keyboard.press("Escape")],
  ["the phone's Back", () => A.p.evaluate(() => history.back())],
])) {
  await A.click("#del");
  await A.has("#delYes");
  await back();
  ok(
    `${what} closes only the question whether to delete`,
    (await A.gone("#delYes")) &&
      (await A.count(".dtitle")) === 1 &&
      (await A.until(() => document.activeElement?.id === "del")),
  );
}
await A.click("#del");
await A.click("#delYes");
ok(
  "deleting says so, with Undo",
  (await A.says("#undo", "Deleted Test Broken")) &&
    (await B.gone('[data-id="t-broken"]')) &&
    (await until(async () => !(await get(t, "places", "t-broken")))),
);
await A.click("#undoBtn");
ok(
  "Undo brings it back",
  await until(async () => (await get(t, "places", "t-broken"))?.data.img === LOST),
  await A.toast(),
);
ok("Undo brings the place back for everyone", (await shows(A, "t-broken")) && (await shows(B, "t-broken")));
await A.ctx.setOffline(true);
await A.openPlace("t-broken");
await A.click("#del");
await A.click("#delYes");
await A.gone('[data-id="t-broken"]');
await A.click("#undoBtn");
ok(
  "offline too: the delete is never sent",
  (await shows(A, "t-broken")) && (await A.until(() => !document.querySelector(".syncdot.warn"))),
);
await A.ctx.setOffline(false);
await A.live();
ok("offline: the place that Undo brought back is still there", !!(await get(t, "places", "t-broken")));
// "Online", but nothing gets through (a hotel's wifi, the metro): the delete's request has started and failed.
const API = "**/t/*/api/**";
let tried = 0;
await A.ctx.route(API, (r) => {
  if (r.request().method() === "DELETE") tried++;
  return r.abort();
});
await A.openPlace("t-broken");
await A.click("#del");
await A.click("#delYes");
await A.gone('[data-id="t-broken"]');
await until(() => tried > 0);
await A.click("#undoBtn");
ok(
  "on a bad connection Undo shows it again at once",
  (await A.has('[data-id="t-broken"]', 3000)) && (await A.says("#toast", "is back", 3000)),
  await A.toast(),
);
await A.p.reload();
await A.loaded();
ok("on a bad connection the place that Undo brought back is there also after a restart", await shows(A, "t-broken"));
await A.ctx.unroute(API);
await A.live();
ok(
  "once the connection is back, everyone has the place again",
  (await A.until(() => !document.querySelector(".syncdot.warn"), null, 60_000)) &&
    (await get(t, "places", "t-broken"))?.data.img === LOST &&
    (await shows(A, "t-broken")) &&
    (await shows(B, "t-broken")),
);
ok(
  "everyone has the place because the delete was taken back, not lost",
  /^restore,delete/.test(
    must(await t.api(t.owner, "GET", "activity?doc=t-broken"))
      .map((e) => e.action)
      .join(),
  ),
  must(await t.api(t.owner, "GET", "activity?doc=t-broken"))
    .map((e) => e.action)
    .join(),
);

/* ---------- delete and Undo with the keyboard ---------- */
const focus = () =>
  A.p.evaluate(() => document.activeElement?.id || /** @type {any} */ (document.activeElement)?.dataset?.id || "");
const byKey = async () => {
  await A.openPlace("t-broken");
  await A.p.focus("#del");
  await A.p.keyboard.press("Enter");
  await A.has("#delYes");
  await A.p.keyboard.press("Enter");
};
await byKey();
ok(
  "after deleting with the keyboard, Undo has the focus",
  await until(async () => (await focus()) === "undoBtn"),
  await focus(),
);
await A.p.keyboard.press("Enter");
ok(
  "after Undo with the keyboard, the place's card has the focus",
  await until(async () => (await focus()) === "t-broken"),
  await focus(),
);
await byKey();
await until(async () => (await focus()) === "undoBtn");
await A.p.keyboard.press("Escape");
ok(
  "Escape closes it, and the heading has the focus",
  (await until(async () => (await focus()) === "listTitle")) && (await A.gone("#undoBtn")),
  await focus(),
);

/* ---------- Undo stays off the buttons of what is opened next ---------- */
/** Whether two things on the page lie over each other. */
const overlap = (one, other) =>
  A.p.evaluate(
    ([x, y]) => {
      const [a, b] = [x, y].map((s) => /** @type {Element} */ (document.querySelector(s)).getBoundingClientRect());
      return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    },
    [one, other],
  );
await put("t-gone", { name: "Soon gone", cat: "food", lat: 38.712, lng: -9.131 });
await A.openPlace("t-gone");
await A.click("#del");
await A.click("#delYes");
await A.has("#undoBtn");
await A.click("#addBtn");
await A.has(".formbar");
ok("Undo doesn't cover Save", await until(async () => !(await overlap("#undo", ".formbar")), 3000));
await A.clickText("button", /Pick on the map/);
await A.has(".pickbar");
ok("nor the buttons for a pin", await until(async () => !(await overlap("#undo", ".pickbar")), 3000));
await A.click("#pinCancel");
await A.toList();

/* ---------- small and lying phones ---------- */
await put("t-long", {
  name: "The Museum of Tiles, Ceramics and Everyday Kitchen Life in the Old Convent by the River",
  cat: "museum",
  lat: 38.7125,
  lng: -9.1305,
  short: "Blue tiles from five centuries, and a long line about them",
});
for (const [width, height] of [
  [320, 568],
  [844, 390],
]) {
  await A.toList();
  await A.p.setViewportSize({ width, height });
  await sleep(500);
  const size = `${width}x${height}`;
  const seen = (sel) =>
    A.p.evaluate(
      (sel) =>
        [...document.querySelectorAll(sel)]
          .map((e) => e.getBoundingClientRect())
          .every((r) => r.top >= 0 && r.bottom <= innerHeight + 1),
      sel,
    );
  await A.click("#menuBtn");
  await sleep(600);
  ok(`${size}: the whole menu is on the screen`, (await seen("#tripMenu")) && (await seen("#adminBtn")));
  await A.p.keyboard.press("Escape");
  // "Offline map" comes only when the app knows that a map can be saved, which can be after the menu was opened
  const late = await A.p.addStyleTag({ content: "#offItem { display: none !important }" });
  await A.click("#menuBtn");
  await sleep(300);
  await late.evaluate((/** @type {any} */ e) => e.remove());
  await sleep(300);
  ok(
    `${size}: also when a line comes while it is open`,
    (await A.count("#offItem")) === 1 && (await seen("#tripMenu")),
  );
  await A.p.keyboard.press("Escape");
  await A.p.reload();
  await A.loaded();
  await A.openPlace("t-long"); // (a fresh start: the sheet half open)
  ok(
    `${size}: a place's actions are on the screen, also under a long name`,
    await A.until(
      () => {
        const b = [...document.querySelectorAll(".actbar .act")].map((e) => e.getBoundingClientRect());
        return b.length === 4 && b.every((r) => r.bottom <= innerHeight + 1);
      },
      null,
      5000,
    ),
  );
}
await A.toList();
await A.p.setViewportSize({ width: 320, height: 568 });
await A.p.reload();
await A.loaded();
const drawer = () => A.p.evaluate(() => Math.round(document.querySelector("#sheet").getBoundingClientRect().top));
await A.openPlace("t-all");
await sleep(800);
ok("320x568: a usual place keeps the drawer half open", (await drawer()) > 200, `${await drawer()} px`);
await A.toList();
await A.p.addStyleTag({ content: ".dtitle { padding-top: 200px }" }); // as with very large letters
await A.p.locator("#scroll .card").first().tap();
await A.has(".dtitle");
ok("when the actions don't fit, the drawer opens fully", await until(async () => (await drawer()) < 100));
await A.toList();
ok("and is half open again back on the list", await until(async () => (await drawer()) > 200), `${await drawer()} px`);

/* ---------- with an assistant ---------- */
await checkedAgo(t, 1000);
await addPerson(t, "Helper", "assistant"); // (a slow run may have used up the passkey's five minutes)
await A.p.reload();
await A.loaded();
ok(
  "with an assistant connected its picks can be found",
  await A.until(() => /Assistant’s picks/.test(document.querySelector("#chips")?.textContent || "")),
);
await A.openPlace("t-all");
ok("an assistant's picks are marked on their page", await A.says(".b-claude", "Assistant’s pick"));

/* ---------- alone on a trip ---------- */
const solo = await emptyTrip({
  name: "Solo trip",
  owner: "Rui",
  config: { title: "Solo trip", city: "Lisbon", center: { lat: 38.711, lng: -9.139 } },
});
const S = await open(solo, "owner", { cards: 0 });
ok("an empty trip says what to do", await S.says("#emptyList", "Add the first place"));
ok(
  "an empty trip has no filters, and tells nothing about pins",
  !(await S.p.isVisible("#fOpen")) && !(await S.count("#hint")),
);
await S.click("#addFirst");
ok("its button opens the form", await S.has("#f-name"));
await S.toList();
must(await solo.api(solo.owner, "PUT", "doc/places/one", { name: "Only Place", cat: "sight", lat: 38.71, lng: -9.13 }));
await shows(S, "one");
ok(
  "alone and without ratings: no meeting points, no “most wanted”, no “top rated”",
  !(await S.count("#meetBtn")) &&
    !(await S.count("#sortBtn")) &&
    !(await S.count("#sortWant")) &&
    (await S.count("#homeBtn")) === 1,
);
await S.openPlace("one");
ok("alone: the wishlist star instead of “want”", !(await S.count("#tWant")) && (await S.count(".actbar #tMust")) === 1);
await S.click("#tMust");
ok("alone: the wishlist star works", await until(async () => (await get(solo, "places", "one")).data.must === true));
must(await solo.api(solo.owner, "POST", "people", { name: "Lia", role: "member" }));
await S.p.reload(); // (it comes back to the place)
ok("once someone else is there, “want” appears", await S.has("#tWant"));
await done();
