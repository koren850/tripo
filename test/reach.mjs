// The app for who enlarges everything, has one finger for the map, or hears the page instead of seeing it.
//   test/local.sh reach   SHOTS=<folder> puts pictures there
import { BASE, done, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const shot = async (d, name) => {
  if (!process.env.SHOTS) return;
  await sleep(500);
  await d.p.screenshot({ path: `${process.env.SHOTS}/reach-${name}.png` });
};
const t = await sampleTrip();

/* ---------- a window of 1280 × 1024 at 400% ---------- */
const Z = await open(t, "anna", { model: "Desktop Chrome", viewport: { width: 320, height: 256 } });
await Z.openPlace("tasca");
await Z.has("#comments");
await Z.p.evaluate(() => document.querySelector("#comments").scrollIntoView());
await sleep(300);
const covered = await Z.p.evaluate(() => {
  const bar = document.querySelector(".actbar").getBoundingClientRect();
  return Math.max(0, Math.min(innerHeight, bar.bottom) - Math.max(0, bar.top));
});
ok("enlarged to 400%, the buttons of a place scroll away with it", covered === 0, `${covered} px stay`);
await shot(Z, "1-zoomed");
await Z.ctx.close();

/* ---------- one finger ---------- */
const P = await open(t, "ben", { model: "Pixel 7" });
await P.live();
const seen = () =>
  P.p.evaluate(() => {
    const pair = document.querySelector(".zoompair");
    return getComputedStyle(pair).visibility === "visible" && getComputedStyle(pair).display !== "none";
  });
ok("on a phone no plus and minus over the little map", !(await seen()));
await P.p.focus("#handle");
await P.p.keyboard.press("ArrowDown");
ok("with the drawer down they are there", (await P.has(".sheet-low")) && (await until(seen)));
await shot(P, "2-map");
const boxes = await P.p.evaluate(() =>
  [".zoompair", ".fab", ".mapfoot"].map((s) => document.querySelector(s)?.getBoundingClientRect().toJSON()),
);
const [pair, fab] = boxes;
ok("above the other buttons, not over them", pair.bottom <= fab.top && pair.top > 120, JSON.stringify(boxes));
const zoom = () => P.p.evaluate(() => /** @type {any} */ (window).__map.getZoom());
const before = await zoom();
await P.click("#zoomOut");
ok("one press goes out a step", await until(async () => (await zoom()) === before - 1));
await P.ctx.close();

/* ---------- by ear, with the keyboard ---------- */
const K = await open(t, "mia", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } });
await K.openPlace("tasca");
await K.p.focus("#commentText");
await K.p.keyboard.type("By the back door");
await K.p.keyboard.press("Tab");
await K.p.keyboard.press("Enter");
ok("that a comment was sent is said", await K.says("#comments [role=status]", "Comment sent"));
const at = () => K.p.evaluate(() => document.activeElement?.id);
ok("and the focus is in the field for the next one", await until(async () => (await at()) === "commentText"));
await K.p.keyboard.type("x");
ok("which begins in silence", await K.until(() => !document.querySelector("#comments [role=status]").textContent));
await K.p.keyboard.press("Backspace");
await K.p.focus("#comments li:last-child .bin");
await K.p.keyboard.press("Enter");
await K.has(".undobar");
await K.p.focus(".undobar button");
await K.p.keyboard.press("Enter");
ok("a comment is brought back, and the focus is beside it", await until(async () => (await at()) === "commentText"));
/* ---------- the rest of what a screen reader and the keyboard are told ---------- */
await K.toList();
const title = () => K.p.title();
ok("the tab has the trip's name", await until(async () => (await title()) === "Sample trip"), await title());
await K.openPlace("tasca");
ok(
  "and names the place that is open",
  await until(async () => /^.+ · Sample trip$/.test(await title())),
  await title(),
);
const backName = await K.p.evaluate(() => document.querySelector("#back").getAttribute("aria-label"));
ok("the way back says that it is one", /^Back: ./.test(backName), backName);
await K.toList();
const items = await K.p.evaluate(() => {
  const list = document.querySelector("#scroll .list");
  const all = [...list.querySelectorAll(":scope > [role=listitem]")];
  return [
    list.getAttribute("role"),
    all.length,
    all[1].getAttribute("aria-posinset"),
    all[1].getAttribute("aria-setsize"),
  ];
});
ok(
  "the places are a list, and each says which it is of how many",
  items[0] === "list" && items[2] === "2" && Number(items[3]) >= items[1] && items[1] > 50,
  items.join(" "),
);
const inRow = () =>
  K.p.evaluate(() => {
    const row = document.activeElement?.closest("[role=toolbar]");
    const chips = row ? [...row.querySelectorAll("button, a")] : [];
    return [row?.id, chips.indexOf(document.activeElement), chips.filter((x) => x.tabIndex === 0).length].join(" ");
  });
const rows = await K.p.evaluate(() => [...document.querySelectorAll("[role=toolbar]")].map((x) => x.id));
await K.p.evaluate((id) => {
  /** @type {any} */ (document.querySelector(`#${id} [tabindex="0"]`)).focus();
}, rows[0]);
await K.p.keyboard.press("ArrowRight");
await K.p.keyboard.press("ArrowRight");
await K.p.keyboard.press("ArrowLeft");
ok(
  "in a row of chips the arrow keys lead on, and it is one stop for Tab",
  (await inRow()) === `${rows[0]} 1 1`,
  await inRow(),
);
await K.p.keyboard.press("End");
await K.p.keyboard.press("Home");
ok("Home and End too", (await inRow()) === `${rows[0]} 0 1`, await inRow());
await K.p.keyboard.press("Tab");
ok("Tab leaves the row", !(await inRow()).startsWith(rows[0]), await inRow());

// somebody else deletes the place that is open
must(
  await t.api(t.owner, "PUT", "doc/places/for-a-while", { name: "For a while", cat: "food", lat: 38.71, lng: -9.14 }),
);
await K.has('[data-id="for-a-while"]');
await K.p.evaluate(() => /** @type {any} */ (document.querySelector('[data-id="for-a-while"]')).focus());
await K.p.keyboard.press("Enter");
await K.has(".dtitle");
must(await t.api(t.owner, "DELETE", "doc/places/for-a-while"));
ok(
  "a place that somebody deletes says so by its name",
  await K.toasted("For a while"),
  JSON.stringify(await K.toasts()),
);
ok(
  "and the focus goes to the list's heading, not to nothing",
  await until(() => K.p.evaluate(() => !!document.activeElement?.matches("#sheethead h2"))),
  await K.p.evaluate(() => document.activeElement?.outerHTML.slice(0, 80)),
);
await K.ctx.close();

/* ---------- the owner: dates, a question, and big letters ---------- */
const O = await open(t, "anna", { viewport: { width: 390, height: 844 } });
await O.p.goto(`${BASE}/${t.slug}/#settings`);
await O.clickText(".rows button", /Name and dates/);
await O.has("#tripSettings .datepair");
const [first, last] = [O.p.locator(".datepair input").first(), O.p.locator(".datepair input").last()];
await last.fill("2020-01-01");
const tied = await O.p.evaluate(() => {
  const field = document.querySelectorAll(".datepair input")[1];
  return [
    field.getAttribute("aria-invalid"),
    document.getElementById(field.getAttribute("aria-describedby"))?.textContent,
  ];
});
ok(
  "a last day before the first: the field itself says it",
  tied[0] === "true" && /before the first/.test(tied[1]),
  tied.join(" "),
);
const side = async () => {
  const [a, b] = [await first.boundingBox(), await last.boundingBox()];
  return a.y === b.y;
};
ok("the two dates stand side by side", await until(side));
await O.p.evaluate(() => {
  document.documentElement.style.fontSize = "200%";
});
ok("with letters twice as large one below the other, with the year", await until(async () => !(await side())));
await shot(O, "5-large-dates");
const icon = await O.p.evaluate(() => document.querySelector("#back svg").getBoundingClientRect().width);
ok("and the icons grow along", icon > 30, `${icon}`);
await O.p.goto(`${BASE}/${t.slug}/`);
await O.loaded();
await O.p.goto(`${BASE}/${t.slug}/#people`);
await O.has("#signOut, .thisdevice");
await O.clickText(".people button", /^Sign out…/);
await O.has(".people .rollbox");
await O.p.keyboard.press("Escape");
ok(
  "Escape takes back a question and stays on the screen",
  (await O.gone(".people .rollbox")) && (await O.count(".people")) === 1,
);
await O.ctx.close();
await done();
