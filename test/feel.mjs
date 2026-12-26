// How the app feels under a finger: messages that cover nothing one needs, what is pressed shows it, screens that are there
// at once, nothing that jumps, no word that makes the page wider.   test/local.sh feel
import { done, ok, open, sampleTrip, sleep } from "./helpers.mjs";

const t = await sampleTrip();
const B = await open(t, "ben");

/* ---------- where messages stand ---------- */
let n = 0;
/** Someone else changes a place, which is said here. What that message covers of the things it must leave free. */
async function covers(d) {
  await d.gone("#toast", 15_000);
  const r = await B.api("PATCH", "doc/places/sample-9", { hours: `9-${10 + (n++ % 12)}` });
  if (!(await d.has("#toast"))) return [`no message (${r.status})`];
  await sleep(500); // where it stands is looked at again five times a second
  return d.p.evaluate(() => {
    const toast = document.querySelector("#toast")?.getBoundingClientRect();
    if (!toast) return ["gone too soon"];
    if (toast.top < 0 || toast.bottom > innerHeight || toast.left < 0 || toast.right > innerWidth)
      return ["off screen"];
    return ["#tq", "#tqx", "#sOpen", "#fOpen", "#chips .chip", "#addBtn", "#locBtn", ".formbar"].filter((s) =>
      [...document.querySelectorAll(s)].some((el) => {
        const r = el.getBoundingClientRect();
        const over = r.left < toast.right && toast.left < r.right && r.top < toast.bottom && toast.top < r.bottom;
        return over && el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      }),
    );
  });
}
for (const [what, letters] of [
  ["360 px", ""],
  ["360 px, letters twice as large", "200%"],
]) {
  const S = await open(t, "anna", { viewport: { width: 360, height: 640 } });
  await S.live();
  await S.p.evaluate((size) => {
    document.documentElement.style.fontSize = size;
  }, letters);
  if (!letters) {
    await S.click("#hintx");
    await S.p.evaluate(() => {
      document.querySelector("#scroll").scrollTop = 0;
    });
    ok(
      "a small phone with the browser's bars: the half-open drawer shows a place's name",
      await S.until(() => document.querySelector("#scroll .card h3")?.getBoundingClientRect().bottom <= innerHeight),
    );
  }
  const free = async (where) => {
    const on = await covers(S);
    ok(`${what}, ${where}: a message covers nothing one needs`, !on.length, on.join(", "));
  };
  const key = async (k) => {
    await S.p.focus("#handle");
    await S.p.keyboard.press(k);
    await sleep(400);
  };
  await free("the drawer half open");
  await key("End");
  await free("the drawer closed");
  await key("Home");
  await free("the drawer full");
  await key("ArrowDown");
  await S.click("#sOpen");
  await free("the search open");
  await S.p.fill("#tq", "a");
  await free("the results of a search");
  await S.click("#tqx");
  await S.click("#addBtn");
  await S.has(".formbar");
  await free("the form");
  await S.ctx.close();
}

/* ---------- pressed ---------- */
const A = await open(t, "anna");
const { p } = A;
/** How large a thing is drawn while it is held down, of its own size. */
async function held(selector) {
  const box = await p.locator(selector).first().boundingBox();
  await p.mouse.move(box.x + box.width / 2, box.y + Math.min(20, box.height / 2));
  await p.mouse.down();
  await sleep(200);
  const scale = await p.evaluate((s) => parseFloat(getComputedStyle(document.querySelector(s)).scale) || 1, selector);
  await p.mouse.move(2, 200);
  await p.mouse.up();
  return scale;
}
for (const selector of ["#menuBtn", "#addBtn", "#chips .chip", "#offBtn"]) {
  const scale = await held(selector);
  ok(`${selector} gives way while it is pressed`, scale > 0.95 && scale < 0.99, `${scale}`);
}
ok(
  "without the browser's own blue flash",
  await A.until(
    () => getComputedStyle(document.querySelector("#menuBtn")).webkitTapHighlightColor === "rgba(0, 0, 0, 0)",
  ),
);

/* ---------- screens ---------- */
await sleep(4000); // they are fetched ahead when nothing else is to be done
for (const [button, there] of [
  ["#menuPeople", ".people .prow"],
  ["#adminBtn", "#at-area"],
  ["#addBtn", "#f"],
]) {
  await A.click(button);
  const waited = await p.evaluate(
    (s) =>
      new Promise((yes) => {
        let frames = 0;
        const look = () => {
          if (document.querySelector(s) || frames > 100) yes(frames);
          else {
            frames++;
            requestAnimationFrame(look);
          }
        };
        look();
      }),
    there,
  );
  ok(`${button}: the screen is there at once`, waited <= 2, `${waited} frames`);
  await A.toList();
}

/* ---------- people ---------- */
await p.reload(); // nothing is known from before
await A.loaded();
await p.route("**/api/people", async (r) => {
  await sleep(800);
  await r.continue().catch(() => {});
});
await A.click("#menuPeople");
const rows = () =>
  p.evaluate(() =>
    [...document.querySelectorAll(".people .prow")].map((x) => Math.round(x.getBoundingClientRect().top)),
  );
await A.has(".people .prow");
await sleep(400);
const before = await rows();
ok("the people the app knows are there before the answer", before.length >= 2 && !(await A.count(".people .pon")));
await A.has(".people .pon");
await sleep(200);
const after = await rows();
ok(
  "the answer moves no row",
  before.every((y, i) => Math.abs(y - after[i]) <= 1),
  JSON.stringify([before, after]),
);
await A.toList();

/* ---------- a word without an end ---------- */
await B.api("PATCH", "doc/places/tasca", {
  about: `https://example.org/${"without-a-break".replaceAll("-", "").repeat(20)}`,
});
await A.openPlace("tasca");
ok(
  "a word without an end doesn't make a place's page wider",
  await A.until(() => {
    const list = document.querySelector("#scroll");
    return /withoutabreak/.test(list?.textContent || "") && list.scrollWidth <= list.clientWidth;
  }),
);
await done();
