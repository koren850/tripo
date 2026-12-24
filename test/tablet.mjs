// From 744px on the list stands beside the map: upright tablets, phones on their side, a low window.   test/local.sh tablet
import { done, ok, open, sampleTrip } from "./helpers.mjs";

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
await done();
