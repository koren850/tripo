// From 744px on the list stands beside the map: upright tablets, phones on their side, a low window. And small
// phones that are turned.   test/local.sh tablet
import { done, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
for (const [width, height] of [
  [743, 1100],
  [744, 1133],
  [768, 1024],
  [820, 1180],
  [1024, 768],
  [844, 390],
  [960, 288],
]) {
  const size = `${width}x${height}`;
  const d = await open(t, "anna", { viewport: { width, height }, reducedMotion: "reduce" });
  await d.has("#scroll .card");
  const box = (sel) =>
    d.p.evaluate((s) => {
      const { left, top, right, bottom, width } = document.querySelector(s).getBoundingClientRect();
      return { left, top, right, bottom, width };
    }, sel);
  const sheet = await box("#sheet");
  if (width < 744) {
    ok(`${size}: still a drawer over the whole width`, sheet.width === width && sheet.top > height * 0.3);
    await d.p.context().close();
    continue;
  }
  ok(`${size}: a panel at the left`, sheet.left === 12 && sheet.width >= 340 && sheet.width <= 410, sheet.width);
  ok(`${size}: at least half of the map is free`, width - sheet.right >= width / 2);
  const chips = await box("#chips");
  const search = await box("#sOpen");
  if (height <= 480) {
    ok(`${size}: the panel takes the whole height`, sheet.top <= 8 && sheet.bottom >= height - 8);
    ok(`${size}: search and chips stand beside it`, search.left >= sheet.right);
  } else ok(`${size}: search and chips stand above it`, search.bottom <= sheet.top && chips.bottom <= sheet.top + 8);
  await d.clickText("#chips .chip", /^Food/);
  await d.has("#subchips");
  ok(`${size}: the sub-categories don't lie on it`, (await box("#subchips")).left >= sheet.right);

  // A form: room for a field between the panel's heading and its buttons.
  await d.click("#addBtn");
  await d.has("#f-name");
  const scroll = await box("#scroll");
  ok(`${size}: a form has room`, scroll.bottom - scroll.top >= 130, Math.round(scroll.bottom - scroll.top));
  ok(
    `${size}: nothing is wider than the screen`,
    await d.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  await d.p.context().close();
}

// A small phone that is turned stays below 744 px. The open place shows its buttons, and its pin comes back to the middle.
const small = await open(t, "anna", { viewport: { width: 375, height: 553 }, reducedMotion: "reduce" });
await small.openPlace("tasca");
const { lat, lng } = (await small.api("GET", "docs")).body.docs.find(
  (x) => x.id === "tasca" && x.col === "places",
).data;
/** Where its pin is on the screen, and how high the drawer stands. */
const now = () =>
  small.p.evaluate(
    ([lat, lng]) => {
      const { x, y } = /** @type {any} */ (window).__map.latLngToContainerPoint([lat, lng]);
      return {
        x: Math.round(x),
        y: Math.round(y),
        top: Math.round(document.querySelector("#sheet").getBoundingClientRect().top),
      };
    },
    [lat, lng],
  );
const settles = async (fits) => {
  await until(async () => fits(await now()));
  await sleep(300);
  return now();
};
const inTheMiddle = (p, width) => Math.abs(p.x - width / 2) < 12;
const upright = await settles((p) => inTheMiddle(p, 375));
await small.p.setViewportSize({ width: 667, height: 331 });
const turned = await settles((p) => inTheMiddle(p, 667) && p.top < 100);
ok(
  "a small phone turned on its side: the place's pin is in the middle of what a half open drawer leaves",
  inTheMiddle(turned, 667) && turned.y > 75 && turned.y < 165,
  JSON.stringify(turned),
);
ok(
  "a small phone turned on its side: the place's buttons are on the screen",
  await small.p.evaluate(() => document.querySelector("#tDone").getBoundingClientRect().bottom <= innerHeight),
);
await small.p.setViewportSize({ width: 375, height: 553 });
const back = await settles((p) => inTheMiddle(p, 375) && p.top === upright.top);
ok(
  "turned back: the pin and the drawer are where they were",
  back.top === upright.top && inTheMiddle(back, 375) && Math.abs(back.y - upright.y) < 12,
  `${JSON.stringify(upright)} → ${JSON.stringify(back)}`,
);
await small.p.evaluate(() => /** @type {any} */ (window).__map.panBy([80, 0], { animate: false }));
const moved = await now();
await small.p.setViewportSize({ width: 375, height: 300 });
await sleep(500);
const typing = await now();
ok("a keyboard that opens is no turn: the map stays", Math.abs(typing.x - moved.x) < 3, `${moved.x} → ${typing.x}`);
await done();
