// Pictures of every screen of the invented sample trip on a 375px phone (light and dark) and a laptop, for looking at.
//   test/local.sh shots   → test/shots/*.png (never committed)
import { mkdirSync } from "node:fs";
import { done, mapDrawn, ok, open, sampleTrip, sleep } from "./helpers.mjs";

const t = await sampleTrip(), dir = "test/shots";
mkdirSync(dir, { recursive: true });
async function shots(tag, options) {
  const D = await open(t, "anna", options), shot = async (name) => { await sleep(500); await D.p.screenshot({ path: `${dir}/${tag}-${name}.png` }); };
  ok(`${tag}: the map is drawn`, await mapDrawn(D, 60_000));
  await shot("1-list");
  await D.openPlace("tasca"); await shot("2-place");
  await D.click("#edit"); await D.has("#f-name"); await shot("3-form");
  await D.toList(); await D.click("#tripBtn2"); await shot("4-trip");
  await D.click("#peopleBtn"); await D.has(".people"); await shot("5-people");
  await D.toList(); await D.click("#adminBtn"); await D.click("#at-history"); await D.has(".arow"); await shot("6-history");
  await D.toList(); await D.click("#sOpen"); await D.p.fill("#tq", "museum"); await shot("7-search");
  await D.ctx.close();
}
await shots("light", { viewport: { width: 375, height: 740 } });
await shots("dark", { viewport: { width: 375, height: 740 }, colorScheme: "dark" });
await shots("laptop", { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } });
await done();
