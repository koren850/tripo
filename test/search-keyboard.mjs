// Search on a phone, whose keyboard takes about 260px of the screen: what was found stands above it.   test/local.sh search-keyboard
import { done, ok, open, sampleTrip } from "./helpers.mjs";

const KEYBOARD = 260;
const t = await sampleTrip();
for (const [width, height] of [
  [320, 568],
  [375, 667],
  [393, 793],
]) {
  const size = `${width}x${height}`;
  const d = await open(t, "anna", {
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  await d.has("#scroll .card");
  const sheetTop = () => d.p.evaluate(() => Math.round(document.querySelector("#sheet").getBoundingClientRect().top));
  const before = await sheetTop();

  ok(`${size}: the hint stands in the list`, await d.has("#hintx"));

  await d.click("#sOpen");
  ok(
    `${size}: while the field is empty, the search ideas are in sight`,
    await d.p.locator("#ideas .chip").first().isVisible(),
  );
  ok(`${size}: and the drawer stays`, (await sheetTop()) === before);

  await d.p.fill("#tq", "a");
  const room = height - KEYBOARD;
  ok(
    `${size}: the whole first card is above the keyboard`,
    await d.until((end) => {
      const card = document.querySelector("#scroll .card")?.getBoundingClientRect();
      const box = document.querySelector(".sbox").getBoundingClientRect();
      return !!card && card.top >= box.bottom && card.bottom <= end;
    }, room),
    await d.p.evaluate(() => Math.round(document.querySelector("#scroll .card")?.getBoundingClientRect().bottom ?? -1)),
  );
  ok(`${size}: no meeting points and no hint between`, (await d.count(".meetrow, #hintx")) === 0);

  await d.click("#scroll .card");
  await d.has("#tDone");
  ok(
    `${size}: a place that was found is half open: its pin shows`,
    await d.until((top) => Math.abs(document.querySelector("#sheet").getBoundingClientRect().top - top) < 3, before),
  );
  await d.click("#back");
  await d.has("#listTitle");

  if (!(await d.count("#tq"))) await d.click("#sOpen");
  await d.p.fill("#tq", "a");
  await d.p.press("#tq", "Enter");
  ok(
    `${size}: Enter closes the keyboard and shows the map again`,
    await d.until(
      (top) =>
        document.activeElement?.id !== "tq" &&
        Math.abs(document.querySelector("#sheet").getBoundingClientRect().top - top) < 3,
      before,
    ),
  );
  await d.p.tap("#tq");
  ok(
    `${size}: the field pressed again: the results come up above the keyboard`,
    await d.until((end) => document.querySelector("#scroll .card").getBoundingClientRect().bottom <= end, room),
  );
  await d.p.fill("#tq", "at");
  await d.p.press("#tq", "Escape");
  ok(
    `${size}: closed: the drawer is as high as before, and the focus on the search button`,
    await d.until(
      (top) =>
        document.activeElement?.id === "sOpen" &&
        Math.abs(document.querySelector("#sheet").getBoundingClientRect().top - top) < 3,
      before,
    ),
  );
  await d.p.context().close();
}
await done();
