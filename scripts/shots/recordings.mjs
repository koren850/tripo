// The moving pictures of the app, by their names: a few screens one after another, each with a line that says what to do,
// and a dot where to press. Every button that is named here is found on the real page, so a renamed one stops the script.
import { execFile } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { ROOT } from "../demo/site.mjs";
import { frame, writeMoving } from "./frames.mjs";
import { LOW_PHONE, Recording, openPlace, press, still, touchOn, tripIsOpen } from "./stage.mjs";
import { terminalFrames } from "./terminal.mjs";

/** @typedef {Awaited<ReturnType<typeof import("./stage.mjs").openStage>>} Stage */

const DAY = 86_400_000;
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

/** Open the way to the People screen, from the list. */
async function toPeople(r, p) {
  await r.tap(p, "#menuBtn", "Press ⋯ at the top of the list");
  await r.tap(p, "#menuPeople", "Then People");
  await p.waitForSelector(".prow");
}

/** What an assistant could have found for the group. Made up, like the rest of the trip. */
const FROM_CLAUDE = [
  {
    name: "Café da Sesta",
    cat: "sweets",
    sub: "coffee",
    lat: 38.7131,
    lng: -9.1331,
    short: "Good coffee, late breakfast, no hurry",
    about: "A corner room with a long bench. Opens at eight, and nobody looks at the clock.",
    must: true,
  },
  {
    name: "Horta da Avenida",
    cat: "food",
    sub: "veggie",
    lat: 38.7154,
    lng: -9.1388,
    short: "Vegetarian lunch in a garden",
    about: "Three dishes a day, all of them without meat. Noor can eat everything.",
  },
  {
    name: "Miradouro da Última Luz",
    cat: "sight",
    sub: "views",
    lat: 38.7178,
    lng: -9.1296,
    short: "The sun goes down behind the bridge",
    about: "A small wall to sit on. Free, and quiet on weekdays.",
  },
];

/** @type {Record<string, (stage: Stage, dir: string, name: string) => Promise<unknown>>} */
export const RECORDINGS = {
  "setup-terminal": async ({ device }, dir, name) => writeMoving(await terminalFrames(device), dir, name),

  setup: async ({ newSite, keyDevice }, dir, name) => {
    const site = await newSite();
    const p = await keyDevice(LOW_PHONE);
    const r = new Recording();
    await p.goto(`${site.url}/setup`);
    await p.locator("#s").waitFor();
    await r.show(p, "Open the address of your new site, with /setup at the end");
    await p.fill("#s", site.secret);
    await r.tap(p, "#secret button", "1. Paste the setup secret and press Continue");
    await r.tap(p, "#make", "2. Create your passkey: with your face, fingerprint or PIN", { isStill: true });
    await p.locator("#first").waitFor();
    await r.tap(p, "#newTrip", "3. That was all. Make your first trip");
    await p.locator(".destq").waitFor();
    await r.show(p, "Now the app asks where you are going", { ms: 3500 });
    await r.save(dir, name);
  },

  "first-trip": async ({ newSite, keyDevice }, dir, name) => {
    const site = await newSite();
    const p = await keyDevice(LOW_PHONE);
    await p.goto(`${site.url}/setup`);
    await p.fill("#s", site.secret);
    await p.click("#secret button");
    await p.click("#make");
    await p.click("#newTrip");
    const r = new Recording();
    await p.locator(".destq").fill("Porto");
    await r.tap(p, ".destbar button", "1. Where to? Type a town, a region or a country");
    await r.tap(p, ".destlist button", "Choose it from the list");
    await p.locator("input[type=date]").first().fill(inDays(100));
    await p.locator("input[type=date]").last().fill(inDays(105));
    await p.locator("input[type=date]").last().blur();
    await r.tap(p, ".btn.big", "2. When? Leave it empty if you don’t know yet");
    await r.tap(p, ".style", "3. What kind of trip? Choose one and press Next", { isStill: true });
    await p.locator(".btn.big").click();
    await p.fill("#newowner", "Anna");
    await r.tap(p, ".btn.big", "4. A name for the trip, and yours");
    await r.tap(p, ".pkcard .btn.primary", "Each trip has a passkey of its own");
    await p.waitForSelector("#starter");
    await tripIsOpen(p, { cards: false });
    await r.show(p, "Your map is there, with the first things to do", { ms: 3800 });
    await r.save(dir, name);
  },

  invite: async ({ ownTrip, device, openTrip }, dir, name) => {
    const trip = await ownTrip();
    const p = await openTrip(await device(LOW_PHONE), trip, "anna");
    const r = new Recording();
    await toPeople(r, p);
    await r.tap(p, "#invitePerson", "Press Invite someone");
    await p.locator("#addPerson input").first().fill("Olga");
    await r.tap(p, "#addPerson button.primary", "Type a name, choose what they can do, and make their invitation");
    await p.locator(".linkbox .qr").waitFor();
    const link = (await p.locator(".linkbox code").textContent()) || "";
    await r.tap(p, ".linkbox a.btn", "Send it with WhatsApp, SMS or any other app, or let them scan the code", {
      ms: 3000,
      isStill: true,
      onlyShow: true, // (it would open WhatsApp's own page)
    });
    const friend = await device(LOW_PHONE);
    await friend.goto(link);
    await r.tap(friend, "form button", "On Olga’s phone: open the link and press Join the trip");
    await tripIsOpen(friend);
    await r.show(friend, "Olga is in. No account, no password", { ms: 3500 });
    await r.save(dir, name);
  },

  "add-place": async ({ ownTrip, device, openTrip }, dir, name) => {
    const p = await openTrip(await device(LOW_PHONE), await ownTrip(), "ben");
    const r = new Recording();
    await r.tap(p, "#addBtn", "Press + on the map");
    await p.fill("#f-where", "Castelo de São Jorge");
    await r.tap(p, "#f-search", "1. Search for the place, or paste a map link");
    await r.tap(p, "#f-found button", "2. Choose it from what was found", { isStill: true });
    await r.tap(p, '#f-cats label:has(input[value="sight"])', "3. Choose a category", { centre: true });
    await r.tap(p, ".formbar .btn.primary", "4. Save");
    await p.waitForSelector("#f", { state: "detached" });
    await r.show(p, "It is on everyone’s map now", { ms: 3500 });
    await r.save(dir, name);
  },

  live: async ({ ownTrip, device, openTrip }, dir, name) => {
    const trip = await ownTrip();
    const a = await openTrip(await device(LOW_PHONE), trip, "ben");
    const b = await openTrip(await device({ ...LOW_PHONE, colorScheme: "dark" }), trip, "mia");
    for (const p of [a, b]) await openPlace(p, "canela");
    const size = LOW_PHONE.viewport;
    const pair = (left, right, finger = null) =>
      frame({
        screens: [
          { png: left, ...size, name: "Ben’s phone" },
          { png: right, ...size, name: "Mia’s phone" },
        ],
        words: "Ben marks a place as done. Mia’s phone shows it without a touch",
        finger,
      });
    const before = [await still(a), await still(b)];
    const box = await a.locator("#tDone").boundingBox();
    const finger = touchOn(box);
    await a.click("#tDone");
    await b.waitForSelector("#tDone.on"); // it came by itself: nothing on Mia's phone was touched
    const after = [await still(a), await still(b)];
    await writeMoving(
      [
        { png: await pair(before[0], before[1]), ms: 2000 },
        { png: await pair(before[0], before[1], finger), ms: 800 },
        { png: await pair(after[0], before[1], finger), ms: 500 },
        { png: await pair(after[0], after[1]), ms: 3200, still: true },
      ],
      dir,
      name,
    );
  },

  offline: async ({ ownTrip, device, openTrip }, dir, name) => {
    const p = await openTrip(await device(LOW_PHONE), await ownTrip(), "ben");
    const r = new Recording();
    await r.tap(p, "#offBtn", "Before you leave, on Wi-Fi: press Save map offline");
    await r.tap(p, "#mapSave", "Then Save, and keep the app open");
    await p.waitForSelector("#mapRemove");
    await r.tap(p, "#offBtn", "Saved: the button has a tick", { isStill: true });
    await p.context().setOffline(true);
    await p.waitForSelector(".livedot:not(.on)");
    await r.show(p, "No connection. The map, the places and the photos are still there");
    await openPlace(p, "canela");
    await r.tap(p, "#tDone", "You can go on: mark a place as done");
    await p.waitForSelector(".syncdot");
    await r.show(p, "The change waits on the phone", { ms: 2800 });
    await p.context().setOffline(false);
    await p.waitForSelector(".livedot.on");
    await r.show(p, "Back online: it was sent by itself", { ms: 3500 });
    await r.save(dir, name);
  },

  claude: async ({ site, ownTrip, device, openTrip }, dir, name) => {
    const trip = await ownTrip();
    const p = await openTrip(
      await device({ ...LOW_PHONE, permissions: ["clipboard-read", "clipboard-write"] }),
      trip,
      "anna",
    );
    const r = new Recording();
    await toPeople(r, p);
    await r.tap(p, "#addAssistant", "Further down: Add an assistant…");
    await p.locator("#assistants input").first().fill("Claude");
    await r.tap(p, "#assistants .btn.primary", "Name it, and press Make its address");
    await p.locator("#assistants .linkbox").waitFor();
    const address = (await p.locator("#assistants .linkbox code").textContent()) || "";
    await r.tap(p, "#assistants .linkbox .btn.primary", "Copy the address. It is a key: keep it private", {
      isStill: true,
    });
    await r.show(p, "In Claude: Settings → Connectors → Add custom connector. Paste it there", { ms: 3600 });
    await press(p, "#back");
    await tripIsOpen(p);
    await r.show(p, "Ask Claude for coffee, a vegetarian lunch and a view at sunset", { ms: 3000 });

    // What Claude does then, done here by the script that anyone can use for it.
    const folder = mkdtempSync(join(tmpdir(), "tripopotamus-shots-"));
    try {
      const key = join(folder, "key");
      const jobs = join(folder, "jobs.json");
      writeFileSync(key, address, { mode: 0o600 });
      writeFileSync(jobs, JSON.stringify([{ tool: "upsert_places", args: { places: FROM_CLAUDE } }]));
      await promisify(execFile)(process.execPath, [join(ROOT, "scripts/mcp.mjs"), site.url, key, "--batch", jobs]);
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
    await p.locator("#scroll .card", { hasText: "Café da Sesta" }).waitFor();
    await r.show(p, "What it finds comes onto everyone’s map", { ms: 3000 });
    await p.locator("#scroll .card", { hasText: "Horta da Avenida" }).click();
    await p.waitForSelector(".dtitle");
    await r.show(p, "Check it: an assistant can be wrong. The history can undo it", { ms: 3800 });
    await r.save(dir, name);
  },

  restore: async ({ ownTrip, device, openTrip }, dir, name) => {
    const trip = await ownTrip();
    const ben = await openTrip(await device(LOW_PHONE), trip, "ben");
    const changed = await ben.evaluate(async (at) => {
      const r = await fetch(at, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ about: "test test", tips: null }),
      });
      return r.status;
    }, `/t/${trip.trip.id}/api/doc/places/canela`);
    if (changed !== 200) throw new Error(`the change to undo: ${changed}`);
    const p = await openTrip(await device(LOW_PHONE), trip, "anna");
    await openPlace(p, "canela");
    await p.locator("#grab").click();
    const r = new Recording();
    await p.locator("#hist").scrollIntoViewIfNeeded();
    await r.show(p, "Oh no: somebody typed over the text of this place");
    await r.tap(p, "#hist", "Press History at the end of its page");
    await p.waitForSelector(".arow");
    await r.tap(p, ".arow:last-child .small-btn", "Every version is there. Press Restore this version", {
      ms: 3000,
      isStill: true,
    });
    await p.locator(".arow", { hasText: "Back to the version" }).waitFor();
    await press(p, "#back");
    await p.waitForSelector(".dtitle");
    await p.waitForSelector("#undoBtn", { state: "detached" }); // it lies over the end of the page for a moment
    await p.locator("#hist").scrollIntoViewIfNeeded();
    await r.show(p, "The old text is back, for everyone", { ms: 3500 });
    await r.save(dir, name);
  },
};
