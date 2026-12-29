// Pictures of the main screens of the invented sample trip, on a phone and a laptop, light and dark, for looking at.
//   test/local.sh shots   → test/shots/*.png (never committed), or the folder in SHOTS
// The map in them is the tests' stand-in (test/stubs.mjs: half water, one street per tile), not a real one.
import { mkdirSync } from "node:fs";
import { BASE, device, done, mapDrawn, ok, open, openMapPanel, sampleTrip, sleep } from "./helpers.mjs";

const t = await sampleTrip();
const dir = process.env.SHOTS || "test/shots";
mkdirSync(dir, { recursive: true });
async function shots(tag, options) {
  const S = await device(options);
  const D = await open(t, "anna", options);
  const shot = async (name, d = D) => {
    await sleep(600);
    await d.p.screenshot({ path: `${dir}/${tag}-${name}.png` });
  };
  await S.p.goto(`${BASE}/${t.slug}/`);
  await S.has(".getin");
  await shot("00-get-in", S);
  await S.ctx.close();
  ok(`${tag}: the map is drawn`, await mapDrawn(D, 60_000));
  await D.live();
  await shot("01-list");
  await D.openPlace("tasca");
  await shot("02-place");
  await D.click("#edit");
  await D.has("#f-name");
  await shot("03-form");
  await D.toList();
  await D.click("#tripBtn2");
  await shot("04-trip-info");
  await D.toList();
  await D.click("#menuPeople");
  await D.has(".prow");
  await shot("05-people");
  await D.p.locator("button.phead", { hasText: "Ben" }).click();
  await shot("06-person");
  await D.toList();
  await D.click("#adminBtn");
  await D.click("#at-history");
  await D.has(".arow");
  await shot("07-history");
  for (const [n, tab, sel] of [
    ["08-settings", "trip", "#tripSettings"],
    ["09-categories", "cats", ".catrow"],
    ["10-stats", "stats", ".stats"],
  ]) {
    await D.click("#back");
    await D.click(`#at-${tab}`);
    await D.has(sel);
    await shot(n);
  }
  await D.toList();
  await D.click("#sOpen");
  await D.p.fill("#tq", "museum");
  await sleep(2000);
  await shot("11-search");
  await D.p.fill("#tq", "");
  await D.loaded();
  await openMapPanel(D);
  await D.has("#offPanel");
  await shot("12-save-the-map");
  await D.ctx.close();
}
const phone = { viewport: { width: 390, height: 844 } };
const desktop = { model: "Desktop Chrome", viewport: { width: 1440, height: 900 } };
await shots("phone-light", phone);
await shots("phone-dark", { ...phone, colorScheme: "dark" });
await shots("desktop-light", desktop);
await shots("desktop-dark", { ...desktop, colorScheme: "dark" });
await done();
