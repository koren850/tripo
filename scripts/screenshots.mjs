#!/usr/bin/env node
// npm run screenshots: every picture of the app in the README and the guides (docs/shots), in one go. They show the real
// app with the invented trips of scripts/demo, never a real trip. The map in them is the real one, so this needs the
// internet, and once: npx playwright install chromium
//   npm run screenshots                          all of them, into docs/shots
//   npm run screenshots -- --only=live,hike      only these   ·   --to=<folder>   somewhere else   ·   SKIP_BUILD=1   use dist/ as it is
// Afterwards: look at every picture, then put the lines this prints into the list in scripts/check-repo.mjs.
//
// Two things to know when a picture looks wrong:
// - It uses the full Chromium, not Playwright's small headless one: that one left an empty strip across the map.
// - There are no fixed waits for the map. A picture is taken when two in a row are the same.
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT, addHike, checkTools, fillSite, freePort, run, sayAndStop, startSite } from "./demo/site.mjs";

checkTools();
const { chromium } = await import("playwright");
const { default: sharp } = await import("sharp");

const option = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const dir = option("to") || join(ROOT, "docs/shots");
const only = option("only")?.split(",");
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const LAPTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };
const LIMIT = 90_000; // for one thing to appear, and for a map to be complete
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

mkdirSync(dir, { recursive: true });
// First, because it says what to do when there is none.
const browser = await chromium
  .launch({ channel: "chromium", args: ["--enable-unsafe-swiftshader"] })
  .catch((e) =>
    sayAndStop(
      /Executable doesn't exist|playwright install/.test(e.message)
        ? "The browser for the pictures is missing. Run this once:  npx playwright install chromium"
        : e.message,
    ),
  );
if (!process.env.SKIP_BUILD) await run("vite/bin/vite.js", ["build", "--logLevel", "error"]);
const site = await startSite(await freePort(Number(process.env.PORT) || 4797));

/** A new device. Texts, dates and times are those of someone in Lisbon who reads English. */
async function device(options) {
  const p = await (await browser.newContext({ locale: "en-GB", timezoneId: "Europe/Lisbon", ...options })).newPage();
  p.setDefaultTimeout(LIMIT);
  p.on("pageerror", (e) => console.error(String(e)));
  return p;
}
const signedIn = new Map(); // trip and person → the cookies they got
/** Open a trip as someone and wait until it is there and live. The first time they press Join; later pictures use the same
 *  sign-in again, because a person may have only a few devices. t: {trip, invite} */
async function openTrip(p, t, person) {
  const key = `${t.trip.id} ${person}`;
  const cookies = signedIn.get(key);
  if (cookies) {
    await p.context().addCookies(cookies);
    await p.goto(`${site.url}/${t.trip.slug}/`);
  } else {
    await p.goto(await t.invite(person));
    await p.click("form button");
  }
  await p.waitForSelector("#scroll .card");
  await p.waitForSelector(".livedot.on");
  await p.evaluate(() =>
    /** @type {any} */ (
      [...document.querySelectorAll("#scroll button")].find((b) => b.textContent === "Got it")
    )?.click(),
  ); // the first hint
  if (!cookies) signedIn.set(key, await p.context().cookies());
  return p;
}
/** The page as a PNG, once it has stopped changing: the map's tiles, its names and the photos are all there. */
async function still(p) {
  await p.mouse.move(0, 0); // nothing looks touched
  await p.addStyleTag({ content: "#toast,.toast{visibility:hidden}" });
  await p.waitForLoadState("networkidle", { timeout: LIMIT }).catch(() => {});
  const take = () => p.screenshot({ animations: "disabled", caret: "hide" });
  let last = await take();
  for (const end = Date.now() + LIMIT; Date.now() < end;) {
    await wait(700);
    const next = await take();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("the page never stopped changing");
}
const save = async (p, name) => {
  await sharp(await still(p))
    .webp({ quality: 82, effort: 6 })
    .toFile(join(dir, `${name}.webp`));
};
const press = (p, selector) => p.evaluate((s) => /** @type {any} */ (document.querySelector(s)).click(), selector);
const openPlace = async (p, id) => {
  await press(p, `[data-id="${id}"]`);
  await p.waitForSelector(".dtitle");
};
/** Scroll the list or the open place until this is near the top. */
const scrollTo = (p, selector, above = 12) =>
  p.evaluate(
    ([s, gap]) => {
      const l = document.querySelector("#scroll");
      const x = l.querySelector(String(s));
      l.scrollTop += x.getBoundingClientRect().top - l.getBoundingClientRect().top - Number(gap);
    },
    [selector, above],
  );
/** Give a device the sign-in of a test phone (test/api/helpers.mjs). */
const signIn = (p, phone) =>
  p.context().addCookies(
    [...phone.jar].map(([name, value]) => ({
      name,
      value,
      url: site.url.replace("http:", "https:"),
      secure: true,
      httpOnly: true,
      sameSite: /** @type {const} */ ("Lax"),
    })),
  );

/** Two phones side by side as one frame of the GIF. finger: where Ben's finger is, or null. */
const LIVE = { width: 390, height: 700, shown: 350, gap: 20, top: 44 };
async function pair(left, right, finger) {
  const scale = LIVE.shown / LIVE.width;
  const high = Math.round(LIVE.height * scale);
  const width = LIVE.shown * 2 + LIVE.gap * 3;
  const height = high + LIVE.top + LIVE.gap;
  const at = (n) => LIVE.gap + n * (LIVE.shown + LIVE.gap);
  const corners = Buffer.from(
    `<svg width="${LIVE.shown}" height="${high}"><rect width="100%" height="100%" rx="18"/></svg>`,
  );
  const screen = (png) =>
    sharp(png)
      .resize(LIVE.shown, high)
      .composite([{ input: corners, blend: "dest-in" }])
      .png()
      .toBuffer();
  const names = ["Ben's phone", "Mia's phone"]
    .map(
      (n, i) =>
        `<text x="${at(i) + LIVE.shown / 2}" y="29" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="18" font-weight="bold" fill="#0d0d0d">${n}</text>`,
    )
    .join("");
  const tap = finger
    ? `<circle cx="${at(0) + finger.x * scale}" cy="${LIVE.top + finger.y * scale}" r="20" fill="#e8593b" fill-opacity=".45" stroke="#ffffff" stroke-width="3"/>`
    : "";
  return sharp({ create: { width, height, channels: 3, background: "#e2f2f2" } })
    .composite([
      { input: await screen(left), left: at(0), top: LIVE.top },
      { input: await screen(right), left: at(1), top: LIVE.top },
      { input: Buffer.from(`<svg width="${width}" height="${height}">${names}${tap}</svg>`), left: 0, top: 0 },
    ])
    .png()
    .toBuffer();
}

try {
  const lisbon = await fillSite(site);
  const { trip, host } = lisbon;
  const hike = await addHike(site, host);
  const ben = async (options = PHONE) => openTrip(await device(options), lisbon, "ben");
  /** Every picture by its name; the unit tests compare these names with the ones the README and the guides show. */
  const PICTURES = {
    "map-phone": async (name) => {
      await save(await ben(), name);
    },
    "map-phone-dark": async (name) => {
      await save(await ben({ ...PHONE, colorScheme: "dark" }), name);
    },
    "list-phone": async (name) => {
      const p = await ben();
      await p.locator("#grab").click();
      await scrollTo(p, ".card");
      await save(p, name);
    },
    "place-phone": async (name) => {
      const p = await ben();
      await openPlace(p, "canela");
      await p.locator("#grab").click();
      await save(p, name);
    },
    "map-laptop": async (name) => {
      const p = await ben(LAPTOP);
      await openPlace(p, "patio-limoeiro");
      await save(p, name);
    },
    "hike-phone": async (name) => {
      await save(await openTrip(await device(PHONE), hike, "ben"), name);
    },
    "hike-place": async (name) => {
      const p = await openTrip(await device(PHONE), hike, "ben");
      await openPlace(p, "marmot-path");
      await p.locator("#grab").click();
      await save(p, name);
    },
    "home-phone": async (name) => {
      const p = await ben();
      await openTrip(p, hike, "ben");
      await p.goto(`${site.url}/`);
      await p.waitForSelector(".tcard");
      await save(p, name);
    },
    "new-trip-kind": async (name) => {
      const p = await device({ ...PHONE, viewport: { width: 390, height: 960 } });
      await signIn(p, host);
      await p.goto(`${site.url}/#new`);
      await p.getByRole("button", { name: "Decide this later" }).click();
      await p.locator(".step form .btn.primary").click();
      await p.waitForSelector(".style");
      await save(p, name);
    },
    "invite-phone": async (name) => {
      const p = await device(PHONE);
      await signIn(p, trip.owner);
      await p.goto(`${site.url}/${trip.slug}/`);
      await p.waitForSelector("#scroll .card");
      await press(p, "#menuPeople");
      await p.waitForSelector(".prow");
      // The link in it leads to this computer's own site, which is gone when the pictures are done.
      await press(p, "#invitePerson");
      const form = p.locator("#addPerson");
      await form.locator("input").first().fill("Olga");
      await form.locator("button.primary").click();
      await p.locator("canvas, svg.qr, .qr").first().waitFor();
      await save(p, name);
    },
    "offline-phone": async (name) => {
      const p = await ben();
      await p.click("#offBtn");
      await p.click("#mapSave");
      await p.waitForSelector("#mapRemove");
      await save(p, name);
    },
    live: async (name) => {
      const size = {
        viewport: { width: LIVE.width, height: LIVE.height },
        isMobile: true,
        hasTouch: true,
        deviceScaleFactor: 2,
      };
      const a = await openTrip(await device(size), lisbon, "ben");
      const b = await openTrip(await device({ ...size, colorScheme: "dark" }), lisbon, "mia");
      for (const p of [a, b]) {
        await openPlace(p, "canela");
        await still(p);
      }
      const before = [await still(a), await still(b)];
      const box = await a.locator("#tDone").boundingBox();
      const finger = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await a.click("#tDone");
      await b.waitForSelector("#tDone.on"); // it came by itself: nothing on Mia's phone was touched
      const after = [await still(a), await still(b)];
      const frames = [
        await pair(before[0], before[1], null),
        await pair(before[0], before[1], finger),
        await pair(after[0], before[1], finger),
        await pair(after[0], after[1], null),
      ];
      await sharp(frames, { join: { animated: true } })
        .gif({ delay: [1800, 700, 500, 3000], loop: 0, colours: 128, dither: 0.6, effort: 10 })
        .toFile(join(dir, `${name}.gif`));
      await sharp(frames[3])
        .webp({ quality: 82 })
        .toFile(join(dir, `${name}-still.webp`)); // for who prefers less motion
    },
  };
  for (const name of only || [])
    if (!PICTURES[name]) throw new Error(`no picture "${name}". There are: ${Object.keys(PICTURES).join(", ")}`);
  for (const [name, take] of Object.entries(PICTURES)) {
    if (only && !only.includes(name)) continue;
    await take(name);
    console.log(name);
    for (const c of browser.contexts()) await c.close();
  }
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await browser.close();
  await site.stop();
}
if (!process.exitCode) {
  const files = readdirSync(dir)
    .filter((f) => /\.(webp|gif)$/.test(f))
    .sort()
    .map((f) => join(dir, f));
  console.log(
    `\n${files.length} pictures, ${(files.reduce((n, f) => n + statSync(f).size, 0) / 1e6).toFixed(2)} MB. Look at every one. Then these lines go into the list in scripts/check-repo.mjs:\n`,
  );
  for (const f of files)
    console.log(
      `  "${relative(ROOT, f).replaceAll("\\", "/")} ${execFileSync("git", ["hash-object", f], { encoding: "utf8" }).trim()}",`,
    );
}
