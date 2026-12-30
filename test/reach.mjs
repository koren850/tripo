// The app for who enlarges everything, has one finger for the map, or hears the page instead of seeing it.
//   test/local.sh reach   SHOTS=<folder> puts pictures there
import { done, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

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
await done();
