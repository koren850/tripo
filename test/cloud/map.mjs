// The invented sample trip on a deployed Worker with the real map (OpenFreeMap) and one real place search (Photon), on phones and a laptop, light and dark:
// pictures to look at, then the real map saved for offline use and drawn without a connection.
//   BASE=https://… SETUP_SECRET=… REAL_MAP=1 SHOTS=<folder> node test/cloud/map.mjs
// Saving asks OpenFreeMap for some 200 files, within its terms (lib/geo.ts, OFFLINE). Run it seldom.
import { mkdirSync } from "node:fs";
import {
  BASE,
  REAL_MAP,
  device,
  done,
  mapColours,
  mapDrawn,
  ok,
  open,
  requestsSoFar,
  sampleTrip,
  saveMap,
  savedMapFiles,
  savedPhotos,
  sleep,
  until,
} from "../helpers.mjs";

if (!REAL_MAP) {
  console.log("  ✗ run it with REAL_MAP=1");
  process.exit(1);
}
const t = await sampleTrip();
const dir = process.env.SHOTS || "test/shots";
mkdirSync(dir, { recursive: true });
/** Nothing sticks out at the side, and no button is off the screen. */
const wide = (d) =>
  d.p.evaluate(() => {
    const out =
      document.documentElement.scrollWidth > innerWidth
        ? [`the page is ${document.documentElement.scrollWidth} wide`]
        : [];
    for (const b of document.querySelectorAll("button, input, select, textarea, h1, h2, a.btn")) {
      const r = b.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(b).visibility === "hidden") continue;
      let sideways = false;
      for (let p = b.parentElement; p; p = p.parentElement)
        if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth + 1)
          sideways = true;
      if (!sideways && (r.left < -1 || r.right > innerWidth + 1))
        out.push(`${b.id || b.className || b.tagName} ${Math.round(r.left)}…${Math.round(r.right)}`);
    }
    return out;
  });
async function shots(tag, options, all = true) {
  const D = await open(t, "anna", options);
  const bad = [];
  const shot = async (name, d = D) => {
    await sleep(1200);
    await d.p.screenshot({ path: `${dir}/${tag}-${name}.png` });
    bad.push(...(await wide(d)).map((x) => `${name}: ${x}`));
  };
  ok(
    `${tag}: the real map is drawn`,
    await mapDrawn(D, 90_000),
    (await mapColours(D))
      .slice(0, 4)
      .map((x) => x.toFixed(2))
      .join(" "),
  );
  await D.live();
  await sleep(4000);
  await shot("01-list");
  await D.p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7105, -9.139], 16, { animate: false }));
  await sleep(4000);
  await shot("02-map-near");
  await D.openPlace("tasca");
  await sleep(1500);
  await shot("03-place");
  if (all) {
    await D.click("#edit");
    await D.has("#f-name");
    await shot("04-form");
    await D.toList();
    await D.click("#tripBtn2");
    await shot("05-trip-info");
    await D.toList();
    await D.click("#menuPeople");
    await D.has(".prow");
    await D.p.locator("button.phead", { hasText: "Ben" }).click();
    await shot("06-people");
    await D.toList();
    await D.click("#adminBtn");
    await D.click("#at-history");
    await D.has(".arow");
    await shot("07-history");
    await D.click("#back");
    await D.click("#at-cats");
    await D.has(".catrow");
    await shot("08-categories");
    await D.click("#back");
    await D.click("#at-stats");
    await D.has(".stats");
    await shot("09-stats");
    await D.toList();
    await D.click("#offBtn");
    await D.has("#offPanel");
    await shot("10-save-the-map");
    const S = await device(options);
    await S.p.goto(`${BASE}/${t.slug}/`);
    await S.has(".getin");
    await shot("11-get-in", S);
    await S.ctx.close();
  }
  ok(`${tag}: nothing sticks out of the screen`, !bad.length, bad.slice(0, 6).join("; "));
  await D.ctx.close();
}
const phone = { viewport: { width: 390, height: 844 } };
const small = { viewport: { width: 360, height: 640 } };
const laptop = { model: "Desktop Chrome", viewport: { width: 1440, height: 900 } };
await shots("phone-light", phone);
await shots("phone-dark", { ...phone, colorScheme: "dark" });
await shots("small-light", small, false);
await shots("small-dark", { ...small, colorScheme: "dark" }, false);
await shots("laptop-light", laptop, false);
await shots("laptop-dark", { ...laptop, colorScheme: "dark" }, false);

// One real search (a sight everybody knows), answered by Photon and saved as a place.
{
  const D = await open(t, "anna", phone);
  const field = (id) => D.p.locator(id).inputValue();
  await D.toList();
  await D.click("#addBtn");
  await D.has("#f-where");
  await D.p.fill("#f-where", "Torre de Belém");
  await D.p.keyboard.press("Enter");
  ok(
    "a real search finds the sight",
    (await D.until(
      () => /Bel[ée]m/.test(document.querySelector("#f-found button")?.textContent || ""),
      undefined,
      30_000,
    )) && D.outside.searches.length === 1,
    (await D.texts("#f-found button")).slice(0, 3).join(" | "),
  );
  await D.p.screenshot({ path: `${dir}/search-1.png` });
  await D.click("#f-found button");
  const name = await field("#f-name");
  const spot = await D.text("#f-ll");
  await D.p.screenshot({ path: `${dir}/search-2.png` });
  const [, lat, lng] = /(-?\d+\.\d+), (-?\d+\.\d+)/.exec(spot) || [];
  ok(
    "the pin of the sight that was found is where the tower stands (38.6916, -9.2160)",
    Math.abs(Number(lat) - 38.6916) < 0.003 && Math.abs(Number(lng) + 9.216) < 0.003,
    `${name}: ${spot}`,
  );
  await D.click('#f button[type="submit"]');
  ok(
    "the sight that was found is saved",
    !!(await until(async () =>
      (await D.api("GET", "docs")).body.docs.some(
        (d) => d.col === "places" && d.data.name === name && Math.abs(d.data.lat - Number(lat)) < 1e-4,
      ),
    )),
  );
  await D.ctx.close();
}

// The real map without a connection.
const K = await open(t, "anna", { ...phone, worker: true });
ok("the photos are kept", await until(async () => (await savedPhotos(K)) >= 80, 120_000));
let bytes = 0;
let files = 0;
K.ctx.on("requestfinished", async (r) => {
  if (r.url().includes("openfreemap.org")) {
    files++;
    bytes += (await r.sizes().catch(() => null))?.responseBodySize || 0;
  }
});
await K.click("#offBtn");
await K.has("#offPanel");
const says = await K.text("#offPanel");
const from = Date.now();
ok(
  "the real map is saved",
  await saveMap(K),
  `${says.replace(/\s+/g, " ").slice(0, 120)} → ${await K.text("#offPanel")} · ${(await savedMapFiles(K)).length} files kept, ${files} asked, ${(bytes / 1e6).toFixed(1)} MB over the net, ${Math.round((Date.now() - from) / 1000)} s`,
);
await K.click("#offBtn");
await K.until(() => !!navigator.serviceWorker.controller, undefined, 60_000);
await K.ctx.setOffline(true);
for (const scheme of /** @type {const} */ (["light", "dark"])) {
  await K.p.emulateMedia({ colorScheme: scheme });
  await K.p.reload();
  ok(`offline, ${scheme}: the trip and the real map`, (await K.loaded()) && (await mapDrawn(K, 60_000)));
  await sleep(4000);
  await K.p.screenshot({ path: `${dir}/offline-${scheme}-1.png` });
  await K.p.evaluate(() => /** @type {any} */ (window).__map.setView([38.7105, -9.139], 16, { animate: false }));
  await sleep(4000);
  await K.p.screenshot({ path: `${dir}/offline-${scheme}-2.png` });
}
console.log(`(${requestsSoFar()} requests ran the Worker)`);
await done();
