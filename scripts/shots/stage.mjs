// What every picture of the app starts from: a browser, the app on this computer, the invented trips, and phones that are
// signed in to them.
import { addHike, addLisbon, fillSite, freePort, startSite } from "../demo/site.mjs";
import { frame, writeMoving } from "./frames.mjs";

/** How long one thing may take to appear, and a map to be complete. */
const LIMIT = 90_000;
/** The phone in most pictures. */
export const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
/** A phone in a recording: lower, like the page between the bars of a browser. */
export const LOW_PHONE = { ...PHONE, viewport: { width: 390, height: 700 } };
/** Wide enough for the list to stand beside the map. */
export const LAPTOP = { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 };

/** The address the pictures show. This computer's own ("localhost:4797") would only puzzle people. */
export const SHOWN_SITE = "tripopotamus.example.workers.dev";

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** The pictures are made at any hour, but show an early afternoon, or the HOUR one asks for: the trip gets the time zone
 *  where it is that now. */
function afternoon() {
  const hour = Number(process.env.HOUR) || 14;
  const ahead = Math.max(-12, hour - new Date().getUTCHours()); // -12 to 14, and never another date
  return ahead ? `Etc/GMT${ahead > 0 ? "-" : "+"}${Math.abs(ahead)}` : "Etc/GMT"; // (these names count the other way round)
}

/** Write the invented address over this computer's, and dots over the key in an assistant's address. */
const disguise = (p) =>
  p.evaluate((site) => {
    const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      const node = texts.currentNode;
      const shown = node.nodeValue
        .replace(/http:\/\/localhost:\d+/g, `https://${site}`)
        .replace(/localhost:\d+/g, site)
        .replace(/\/mcp\/[\w~.-]+/g, "/mcp/••••••••••••••••");
      if (shown !== node.nodeValue) node.nodeValue = shown;
    }
  }, SHOWN_SITE);

/** The page as a PNG, once it has stopped changing: the map's tiles, its names and the photos are all there. */
export async function still(p) {
  await p.mouse.move(0, 0); // nothing looks touched
  await p.addStyleTag({ content: "#toast,.toast{visibility:hidden}" });
  await p.waitForLoadState("networkidle", { timeout: LIMIT }).catch(() => {});
  const take = async () => {
    await disguise(p);
    return p.screenshot({ animations: "disabled", caret: "hide" });
  };
  let last = await take();
  for (const end = Date.now() + LIMIT; Date.now() < end;) {
    await wait(700);
    const next = await take();
    if (next.equals(last)) return next;
    last = next;
  }
  throw new Error("the page never stopped changing");
}

/** Press something by script, also when the drawer covers it. */
export const press = (p, selector) =>
  p.evaluate((s) => /** @type {any} */ (document.querySelector(s)).click(), selector);
export const openPlace = async (p, id) => {
  await press(p, `[data-id="${id}"]`);
  await p.waitForSelector(".dtitle");
};
/** "Connect Claude" on the Admin page: the address stays on the screen, and is returned. The device is the host's. */
export async function connectClaude(p, site) {
  await p.goto(`${site.url}/#host/access`);
  await p.locator("#siteAdd").click();
  return (await p.locator("#siteAssistant .linkbox code").textContent()) || "";
}
/** Scroll the list or the open place until this is near the top. */
export const scrollTo = (p, selector, above = 12) =>
  p.evaluate(
    ([s, gap]) => {
      const l = document.querySelector("#scroll");
      const x = l.querySelector(String(s));
      l.scrollTop += x.getBoundingClientRect().top - l.getBoundingClientRect().top - Number(gap);
    },
    [selector, above],
  );
/** The trip is there, and live. The first hint is put away. */
export async function tripIsOpen(p, { cards = true } = {}) {
  if (cards) await p.waitForSelector("#scroll .card");
  await p.waitForSelector(".livedot.on");
  await p.evaluate(() =>
    /** @type {any} */ (
      [...document.querySelectorAll("#scroll button")].find((b) => b.textContent === "Got it")
    )?.click(),
  );
  // (it opens on today: the pictures begin with the whole trip)
  if (await p.locator('#days [aria-current="date"][aria-pressed="true"]').count())
    await p.locator('#days [data-day=""]').click();
}

/** Where a finger touches something: on a wide button beside its words, so that they can still be read. */
export const touchOn = (box) => ({
  x: box.x + (box.width > 90 ? box.width - (box.width > 220 ? 34 : 8) : box.width / 2),
  y: box.y + box.height / 2,
});

/**
 * Several screens one after another, as a person would see them, with a line of words above each.
 * The words of a tap stay while the dot shows where to press; what it leads to is the next frame.
 */
export class Recording {
  /** @type {{png: Buffer, ms: number, still?: boolean}[]} */
  frames = [];
  /** The page as it is now. isStill: this frame stands for the whole recording where nothing should move. */
  async show(p, words, { ms = 2600, isStill = false } = {}) {
    await this.#add(p, words, ms, null, isStill);
  }
  /** Show the page, then the dot on `selector`, then press it. onlyShow: don't really press. centre: bring it
   *  to the middle first, away from the bar with Save. */
  async tap(p, selector, words, { ms = 1900, isStill = false, onlyShow = false, centre = false } = {}) {
    const target = p.locator(selector).first();
    await target.waitFor();
    if (centre) await target.evaluate((e) => e.scrollIntoView({ block: "center" }));
    else await target.scrollIntoViewIfNeeded();
    const png = await this.#add(p, words, ms, null, false);
    const box = await target.boundingBox();
    await this.#add(p, words, 800, touchOn(box), isStill, png);
    if (!onlyShow) await target.click();
  }
  async #add(p, words, ms, finger, isStill, png = null) {
    const { width, height } = p.viewportSize();
    const shot = png || (await still(p));
    this.frames.push({
      png: await frame({ screens: [{ png: shot, width, height }], words, finger }),
      ms,
      still: isStill,
    });
    return shot;
  }
  save(dir, name) {
    return writeMoving(this.frames, dir, name);
  }
}

/** Start the app, fill it, and give what the pictures need of it. */
export async function openStage(browser, port) {
  const site = await startSite(await freePort(port));
  const others = []; // sites that a recording started for itself
  const stop = async () => {
    for (const s of [site, ...others]) await s.stop();
  };
  try {
    const lisbon = await fillSite(site);
    const { host } = lisbon;
    const atDaytime = async (t) => {
      const r = await t.trip.api(t.trip.owner, "PATCH", "doc/trip/config", { tz: afternoon() });
      if (r.status !== 200) throw new Error(`the time zone: ${r.status} ${r.text}`);
      return t;
    };
    await atDaytime(lisbon);
    const hike = await atDaytime(await addHike(site, host));

    /** A new device. Texts and dates are those of someone who reads English. */
    const device = async (options = PHONE) => {
      const context = await browser.newContext({ locale: "en-GB", timezoneId: afternoon(), ...options });
      const p = await context.newPage();
      p.setDefaultTimeout(LIMIT);
      p.on("pageerror", (e) => console.error(String(e)));
      return p;
    };
    /** A device that can make passkeys, as with a face or a fingerprint that is always the right one. */
    const keyDevice = async (options = PHONE) => {
      const p = await device(options);
      const chrome = await p.context().newCDPSession(p);
      await chrome.send("WebAuthn.enable");
      await chrome.send("WebAuthn.addVirtualAuthenticator", {
        options: {
          protocol: "ctap2",
          transport: "internal",
          hasResidentKey: true,
          hasUserVerification: true,
          isUserVerified: true,
          automaticPresenceSimulation: true,
        },
      });
      return p;
    };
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
    const signedIn = new Map(); // trip and person → the cookies they got
    /** Open a trip as someone. The first time they press Join; later pictures use the same sign-in again, because a person
     *  may have only a few devices. "anna" is the owner, who has a passkey. */
    const openTrip = async (p, t, person) => {
      const key = `${t.trip.id} ${person}`;
      const cookies = signedIn.get(key);
      if (person === "anna") await signIn(p, t.trip.owner);
      else if (cookies) await p.context().addCookies(cookies);
      if (person === "anna" || cookies) await p.goto(`${site.url}/${t.trip.slug}/`);
      else {
        await p.goto(await t.invite(person));
        await p.click("form button");
      }
      await tripIsOpen(p);
      if (person !== "anna" && !cookies) signedIn.set(key, await p.context().cookies());
      return p;
    };
    return {
      site,
      lisbon,
      hike,
      host,
      device,
      keyDevice,
      signIn,
      openTrip,
      /** The Lisbon trip once more, for a recording that changes it. */
      ownTrip: async () => atDaytime(await addLisbon(site, host)),
      /** A site on which nothing was done yet, not even /setup. */
      newSite: async () => {
        const s = await startSite(await freePort(port + 60));
        others.push(s);
        return s;
      },
      stop,
    };
  } catch (e) {
    await stop();
    throw e;
  }
}
