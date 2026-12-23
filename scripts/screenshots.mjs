#!/usr/bin/env node
// The pictures in the README (docs/shots/*.png), taken from the invented trip of `npm run demo`, never from a real one:
//   node scripts/screenshots.mjs [folder]     needs once: npx playwright install chromium
// The map in them is the real one, so this needs the internet. Look at every picture before committing it, then add the
// lines `npm run check:repo` prints to its list.
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "playwright";
import { ROOT, checkTools, fillSite, freePort, run, startSite } from "./demo/site.mjs";

checkTools();
const dir = process.argv[2] || join(ROOT, "docs/shots");
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ args: ["--enable-unsafe-swiftshader"] }); // first: it says what to do when there is none
await run("vite/bin/vite.js", ["build", "--logLevel", "error"]);
const site = await startSite(await freePort(Number(process.env.PORT) || 4797));
try {
  const { invite } = await fillSite(site);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /** A device of Ben's with the trip open and its map drawn. */
  async function ben(viewport, scale, more = {}) {
    const p = await (await browser.newContext({ viewport, deviceScaleFactor: scale, locale: "en-GB", timezoneId: "Europe/Lisbon", ...more })).newPage();
    p.setDefaultTimeout(180_000);
    await p.goto(await invite("ben"));
    await p.click("form button");
    await p.waitForSelector("#scroll .card");
    await p.waitForSelector(".livedot.on");
    await p.evaluate(() => /** @type {any} */ ([...document.querySelectorAll("#scroll button")].find((b) => b.textContent === "Got it"))?.click());
    p.on("pageerror", (e) => console.error(e)); p.on("console", (m) => { if (m.type() === "error") console.error(m.text()); });
    await p.waitForLoadState("networkidle", { timeout: 60_000 }).catch(() => {}); // the map's tiles and names
    await wait(2500);
    return p;
  }
  const shot = async (p, name) => { await p.addStyleTag({ content: "#toast{visibility:hidden}" }); await wait(900); await p.screenshot({ path: join(dir, `${name}.png`) }); console.log(join(dir, `${name}.png`)); };
  const open = async (p, id) => { await p.evaluate((x) => /** @type {any} */ (document.querySelector(`[data-id="${x}"]`)).click(), id); await p.waitForSelector(".dtitle"); await wait(1500); };

  const phone = await ben({ width: 390, height: 844 }, 2, { isMobile: true, hasTouch: true });
  await shot(phone, "map-phone");
  await open(phone, "canela"); await shot(phone, "place-phone");
  await phone.evaluate(() => /** @type {any} */ (document.querySelector("#back")).click());
  await phone.waitForSelector("#scroll .card"); await phone.locator("#grab").click(); // the list, over the whole screen
  await phone.evaluate(() => { const l = document.querySelector("#scroll"), c = l.querySelector(".card"); l.scrollTop += c.getBoundingClientRect().top - l.getBoundingClientRect().top - 12; });
  await shot(phone, "list-phone");
  const laptop = await ben({ width: 1280, height: 800 }, 2);
  await open(laptop, "miradouro-gatos"); await shot(laptop, "map-laptop");
} finally {
  await browser.close();
  await site.stop();
}
