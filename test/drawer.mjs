// The drawer, with real touch events on a 375px phone.   test/local.sh drawer
import { done, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const W = 375;
const H = 740;
const D = await open(await sampleTrip(), "anna", { viewport: { width: W, height: H } });
await D.click("#hintx").catch(() => {}); // the first-visit hint, if there is one
const cdp = await D.ctx.newCDPSession(D.p);
const touch = (type, pts) =>
  cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) });
const state = () =>
  D.p.evaluate(() => {
    const s = document.getElementById("sheet");
    const r = s.getBoundingClientRect();
    return {
      vis: Math.round(innerHeight - r.top),
      top: Math.round(r.top),
      dragging: s.classList.contains("dragging"),
      scroll: Math.round(document.getElementById("scroll").scrollTop),
      view: document.querySelector(".dtitle") ? "detail" : "list",
    };
  });
/** Where the drawer comes to rest: the same for a quarter of a second. */
async function rest() {
  let last = "";
  let same = 0;
  await until(async () => {
    const now = JSON.stringify(await state());
    same = now === last ? same + 1 : 0;
    last = now;
    return same >= 3;
  }, 5000);
  return JSON.parse(last);
}
async function drag(x, y1, y2, ms = 250) {
  const n = Math.max(4, Math.round(ms / 16));
  await touch("touchStart", [[x, y1]]);
  for (let i = 1; i <= n; i++) {
    await touch("touchMove", [[x, y1 + ((y2 - y1) * i) / n]]);
    await sleep(16);
  }
  await touch("touchEnd", []);
  return rest();
}
async function tap(x, y) {
  await touch("touchStart", [[x, y]]);
  await sleep(40);
  await touch("touchEnd", []);
  return rest();
}
const top = async (sel) => (await D.p.locator(sel).first().boundingBox()).y;
const show = JSON.stringify;

let s = await rest();
const HALF = s.vis;
const cardY = (await top("#scroll .card")) + 30;
s = await drag(200, cardY, cardY - 320);
ok("drag up on the list at half → full", s.vis > H * 0.8, show(s));
s = await drag(200, 600, 250, 300);
ok("at full, dragging up scrolls the list (the drawer stays)", s.vis > H * 0.8 && s.scroll > 50, show(s));
s = await drag(200, 250, 600, 300);
ok("pulling down a scrolled list scrolls it, the drawer stays", s.vis > H * 0.8, show(s));
await D.p.evaluate(() => {
  document.getElementById("scroll").scrollTop = 0;
});
s = await drag(200, 300, 620, 300);
ok("at the top, pulling the list down lowers the drawer", s.vis < H * 0.8, show(s));
let y = (await top("#sheethead")) + 10;
s = await drag(200, y, y + 500, 120);
ok("fling down → only the thin handle", s.vis <= 34, show(s));
const PEEK = s.vis;
s = await tap(187, (await top("#grab")) + 12);
ok("tap the handle when down → half", Math.abs(s.vis - HALF) < 30, show(s));
s = await tap(200, (await top("#sheethead")) + 15);
ok("tap the header at half → full", s.vis > H * 0.8, show(s));
s = await tap(200, (await top("#sheethead")) + 15);
ok("tap the header at full → half", Math.abs(s.vis - HALF) < 30, show(s));
const card = await D.p.locator("#scroll .card").first().boundingBox();
s = await tap(card.x + card.width / 2, card.y + 20);
ok("tap a card at half opens it", s.view === "detail", show(s));
await D.toList();
await rest();
y = await top("#scroll .card");
s = await drag(200, y + 15, y + 215, 200);
ok("dragging down from a card lowers the drawer and doesn't open the card", s.view === "list" && s.vis < 110, show(s));

// random drags, flings and taps: always ends at a stop, never stuck. The same ones every time.
let seed = 7;
let bad = 0;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
for (let k = 0; k < 40; k++) {
  const r = await state();
  const from = Math.min(H - 20, Math.max(r.top + 10, r.top + 20 + rnd() * Math.max(10, r.vis - 40)));
  if (rnd() < 0.2) await tap(187, Math.min(H - 8, (await top("#grab")) + 12));
  else await drag(150 + rnd() * 100, from, Math.max(10, Math.min(H - 5, from + (rnd() - 0.5) * 700)), 60 + rnd() * 400);
  if ((await state()).view === "detail") await D.toList();
  const e = await rest();
  if (e.dragging || !([PEEK, HALF].some((v) => Math.abs(e.vis - v) < 6) || e.vis > H * 0.85)) {
    bad++;
    console.log("   off", show(e));
  }
}
ok("40 random gestures: always settles at a stop", bad === 0, `${bad} bad`);
const one = await tap(187, Math.min(H - 8, (await top("#grab")) + 12));
const two = await tap(187, Math.min(H - 8, (await top("#grab")) + 12));
ok("a tap on the header still works after that", one.vis !== two.vis, `${one.vis} → ${two.vis}`);
await done();
