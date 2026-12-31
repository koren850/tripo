// On a large screen with a mouse: everything is larger there, the search and "Add a place" say what they are, the photo of
// a place comes first and grows out of its small one, and what is under the mouse answers.   test/local.sh desktop
import { BASE, done, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const at = (width, height) => ({ model: "Desktop Chrome", viewport: { width, height } });
const D = await open(t, "anna", at(2560, 1300));
const { p } = D;

/* ---------- sizes ---------- */
/** The panel, the letters, and what lies over what. */
const look = (d) =>
  d.p.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect();
    const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    const parts = ["#sheet", "#sOpen", "#fOpen", "#chips", "#locBtn", "#addBtn", ".zoompair", ".offrow"];
    const boxes = parts.map(box);
    return {
      letters: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      panel: [box("#sheet").left, box("#sheet").width].join(" "),
      search: Math.round(box("#fOpen").right - box("#sOpen").left),
      wide: box("#sheet").width,
      hits: parts.flatMap((a, i) =>
        parts.slice(i + 1).flatMap((b, j) => (over(boxes[i], boxes[i + 1 + j]) ? `${a} ${b}` : [])),
      ),
    };
  });
for (const [width, height, letters, panel] of /** @type {[number, number, number, string][]} */ ([
  [2560, 1300, 19.5, "20 600"],
  [1920, 950, 18, "16 510"],
  [1680, 900, 17, "16 460"],
  [1440, 800, 16, "12 410"],
])) {
  await p.setViewportSize({ width, height });
  await sleep(200);
  const seen = await look(D);
  ok(`${width} px: letters and panel`, seen.letters === letters && seen.panel === panel, JSON.stringify(seen));
  ok(`${width} px: the search and the filters are as wide as the panel`, Math.abs(seen.search - seen.wide) <= 1);
  ok(`${width} px: nothing lies over something else`, !seen.hits.length, seen.hits.join(", "));
}
ok(
  "the two say what they are",
  (await p.locator("#sOpen .say").isVisible()) && (await p.locator("#addBtn .say").isVisible()),
);
await p.setViewportSize({ width: 2560, height: 1300 });
// The page before the app is there: its empty panel is where the panel will be.
const E = await open(t, "anna", at(2560, 1300));
const panelTop = await E.p.evaluate(() => document.querySelector("#sheet").getBoundingClientRect().top);
await E.p.route(/\/assets\/.*\.js/, () => {}); // the app never comes
await E.p.goto(`${BASE}/${t.slug}/`, { waitUntil: "commit" });
await E.until(() => document.styleSheets.length > 0 && !!document.querySelector("#root"));
const empty = await E.p.evaluate(() => {
  const s = getComputedStyle(document.querySelector("#root"), "::before");
  return [s.left, s.width, s.top].join(" ");
});
ok("before the app is there, its place is kept", empty === `20px 600px ${panelTop}px`, `${empty}, top ${panelTop}`);
await E.ctx.close();

/* ---------- under the mouse ---------- */
const styleOf = (selector, name) =>
  p.evaluate(([s, n]) => getComputedStyle(document.querySelector(s))[n], [selector, name]);
const nothing = "rgba(0, 0, 0, 0)";
const ground = await styleOf("#scroll .card", "backgroundColor");
await p.hover("#scroll .card");
ok(
  "a place under the mouse shows its ground",
  ground === nothing && (await until(async () => (await styleOf("#scroll .card", "backgroundColor")) !== nothing)),
  ground,
);
ok(
  "and stays where it is",
  (await styleOf("#scroll .card", "translate")) === "none" && (await styleOf("#scroll .card", "transform")) === "none",
);
await p.mouse.move(1500, 1290);
ok(
  "away from it, it is as before",
  await until(async () => (await styleOf("#scroll .card", "backgroundColor")) === nothing),
);

/* ---------- the mark of what is chosen ---------- */
/** Which pseudo-elements move right after this press. */
const marks = (d, press) =>
  d.p.evaluate((s) => {
    /** @type {any} */ (document.querySelector(s)).click();
    return new Promise((yes) =>
      requestAnimationFrame(() =>
        yes(
          document
            .getAnimations()
            .map((a) => /** @type {any} */ (a.effect)?.pseudoElement)
            .filter(Boolean),
        ),
      ),
    );
  }, press);
if (await D.count("#days [data-day]:not([aria-pressed='true'])"))
  ok("the mark moves to another day", (await marks(D, "#days [aria-pressed='false']")).includes("::before"));
await D.p.evaluate(() => /** @type {any} */ (document.querySelector('#days [data-day=""]'))?.click());

/* ---------- a place ---------- */
/** What moves right after this press. */
const moves = (d, press) =>
  d.p.evaluate((s) => {
    /** @type {any} */ (document.querySelector(s)).click();
    return new Promise((yes) =>
      requestAnimationFrame(() =>
        yes(
          document
            .getAnimations()
            .filter((a) =>
              /** @type {any} */ (a.effect)?.getKeyframes().some((k) => /scale|translate/.test(k.transform)),
            )
            .map((a) => /** @type {any} */ (a.effect).target.className),
        ),
      ),
    );
  }, press);
const WITH_PHOTO = "#scroll .card:has(img.thumb)";
ok("the photos of the list are there", await D.until((s) => !!document.querySelector(s), WITH_PHOTO));
const first = await moves(D, WITH_PHOTO);
ok(
  "the photo grows out of its small one, and nothing else moves",
  first.includes("gallery") && !first.includes("dtitle"),
  first.join(),
);
const photoFirst = (d) =>
  d.p.evaluate(() => {
    const [photo, title] = [".photos", ".dtitle"].map((s) => document.querySelector(s));
    return !!(photo.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
ok("beside the map the photo comes before the name", await photoFirst(D));
ok(
  "then all of it stands still",
  await D.until(() => !document.querySelector("#scroll")?.getAnimations({ subtree: true }).length),
);
const back = await moves(D, ".sheethead .back");
ok("back: the list is there, and nothing in it moves", !back.length, back.join());

/* ---------- and nobody else has it ---------- */
const R = await open(t, "anna", { ...at(1440, 800), reducedMotion: "reduce" });
await R.has(WITH_PHOTO);
const calm = await moves(R, WITH_PHOTO);
ok(
  "nothing moves for who asked for less motion",
  !calm.some((name) => /gallery|dtitle|actbar/.test(name)),
  calm.join(),
);
const S = await open(t, "ben", { viewport: { width: 390, height: 844 } });
ok(
  "a phone has its small buttons",
  !(await S.p.locator("#sOpen .say").isVisible()) && !(await S.p.locator("#addBtn .say").isVisible()),
);
await S.has(WITH_PHOTO);
const small = await moves(S, WITH_PHOTO);
ok(
  "there nothing grows, and what to do comes before the photo",
  !small.includes("gallery") && !(await photoFirst(S)),
  small.join(),
);
await done();
