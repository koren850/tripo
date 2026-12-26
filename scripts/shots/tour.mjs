// The tour: a film of a good minute that shows what the app does, from the invitation to a trip that Claude
// makes. It is made of the real app with the invented trips, like every picture here. Its words are in docs/GUIDE.md too, for people
// who can't see it: change both.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, sayAndStop } from "../demo/site.mjs";
import { makeWholeTrip, sendAsAssistant } from "./assistant.mjs";
import { LAPTOP, LOW_PHONE, connectClaude, openPlace, press, still, touchOn, tripIsOpen } from "./stage.mjs";
import { Film, hasFfmpeg } from "./video.mjs";

const PHONE_SIZE = LOW_PHONE.viewport;
/** A link as people copy it, with the pin of a castle that everyone in Lisbon sees. */
const CASTLE =
  "https://www.google.com/maps/place/Castelo+de+S%C3%A3o+Jorge/@38.7139,-9.1335,17z/data=!3d38.7139!4d-9.1335";

/** The scenes of a page: each shows it as it is now, beside a title and a line of words. */
function sceneOf(p) {
  const scene = async (title, words, name) => ({
    screens: [{ png: await still(p), ...p.viewportSize(), name }],
    title,
    words,
  });
  return scene;
}

/** Make <name>.mp4 and <name>-still.webp in `dir`.
 *  @param {Awaited<ReturnType<typeof import("./stage.mjs").openStage>>} stage */
export async function tour(stage, dir, name) {
  if (!hasFfmpeg())
    sayAndStop("The tour is a film, and needs ffmpeg: https://ffmpeg.org. Everything else works without.");
  const film = new Film();
  try {
    await film.card(
      join(ROOT, "docs/brand/tripo-3d-still.png"),
      "Tripopotamus",
      "One private map for everyone on the trip",
    );
    await joining(film, stage);
    const trip = await stage.ownTrip();
    await onePlace(film, stage, trip);
    await planning(film, stage, trip);
    await filtering(film, stage, trip);
    await adding(film, stage, trip);
    await together(film, stage, trip);
    await offline(film, stage, trip);
    await assistant(film, stage, trip);
    await wide(film, stage, trip);
    await fromOneSentence(film, stage);
    await film.card(
      readFileSync(join(ROOT, "static/tripo.svg")),
      "Run your own copy",
      "Free, on Cloudflare’s free plan. No ads, no tracking.",
      {
        seconds: 4,
      },
    );
    await film.save(dir, name);
  } finally {
    film.end();
  }
}

/** Press something that is on the page: first in the film, then for real. */
async function tap(film, p, selector, title, words) {
  const target = p.locator(selector).first();
  await target.waitFor();
  await target.scrollIntoViewIfNeeded();
  const scene = await sceneOf(p)(title, words);
  await film.press(scene, touchOn(await target.boundingBox()));
  await target.click();
}

async function joining(film, { ownTrip, device }) {
  const trip = await ownTrip();
  const p = await device(LOW_PHONE);
  await p.goto(await trip.invite("leo"));
  await tap(film, p, "form button", "Open the link, press Join", "No app store, no account, no password.");
  await tripIsOpen(p);
  await film.show(
    await sceneOf(p)("The whole trip on one map", "Every place you want to see, and what is near you now."),
    {
      seconds: 3.2,
      isStill: true,
    },
  );
}

async function onePlace(film, { device, openTrip }, trip) {
  const p = await openTrip(await device(LOW_PHONE), trip, "ben");
  const scene = sceneOf(p);
  await openPlace(p, "canela");
  await p.locator("#grab").click();
  await film.show(
    await scene("Everything about a place", "How far it is, when it opens, who wants to go, and a tip."),
    {
      seconds: 3.4,
    },
  );
}

async function planning(film, { device, openTrip }, trip) {
  const p = await openTrip(await device(LOW_PHONE), trip, "ben");
  await tap(film, p, '#days [aria-current="date"]', "Day by day", "Give a place a day, and it is in the plan.");
  await p.waitForSelector(".daystay");
  await p.locator("#grab").click();
  await film.show(await sceneOf(p)("Today’s plan", "By time, with the place where you sleep on top."), {
    seconds: 3,
  });
}

async function filtering(film, { device, openTrip }, trip) {
  const p = await openTrip(await device(LOW_PHONE), trip, "ben");
  const scene = sceneOf(p);
  await press(p, "#fOpen");
  await p.waitForSelector("#fpanel");
  await tap(
    film,
    p,
    '#fpanel .chip:has-text("Indoor")',
    "It rains?",
    "Filter for what is indoors, free or not crowded.",
  );
  await film.show(await scene("Only what fits", "The list and the map show the same places."), { seconds: 2.8 });
}

async function adding(film, { device, openTrip }, trip) {
  const p = await openTrip(await device(LOW_PHONE), trip, "ben");
  const scene = sceneOf(p);
  await tap(film, p, "#addBtn", "Add a place", "Press +");
  await tap(film, p, "#f-where", "Add a place", "Search by name, or paste a link from Google Maps.");
  await p.fill("#f-where", CASTLE); // (a link, because then nothing here depends on what the search service answers)
  const sights = p.locator('#f-cats label:has(input[value="sight"])');
  await sights.evaluate((e) => e.scrollIntoView({ block: "center" }));
  await sights.click();
  await tap(film, p, ".formbar .btn.primary", "Add a place", "Say what it is, and save.");
  await p.waitForSelector("#f", { state: "detached" });
  await film.show(await scene("It is on everyone’s map", "Nobody has to refresh anything."), { seconds: 2.8 });
}

async function together(film, { device, openTrip }, trip) {
  const ben = await openTrip(await device(LOW_PHONE), trip, "ben");
  const mia = await openTrip(await device({ ...LOW_PHONE, colorScheme: "dark" }), trip, "mia");
  for (const p of [ben, mia]) await openPlace(p, "canela");
  const both = async (title, words) => ({
    screens: [
      { png: await still(ben), ...PHONE_SIZE, name: "Ben’s phone" },
      { png: await still(mia), ...PHONE_SIZE, name: "Mia’s phone" },
    ],
    title,
    words,
  });
  const before = await both("Always the same", "Ben marks a place as done…");
  await film.press(before, touchOn(await ben.locator("#tDone").boundingBox()), { seconds: 2.4 });
  await ben.click("#tDone");
  await mia.waitForSelector("#tDone.on"); // it came by itself: nothing on Mia's phone was touched
  await film.show(await both("Always the same", "…and Mia’s phone shows it, untouched."), { seconds: 3 });
}

async function offline(film, { device, openTrip }, trip) {
  const p = await openTrip(await device(LOW_PHONE), trip, "ben");
  const scene = sceneOf(p);
  await tap(film, p, "#offBtn", "No signal? No problem", "Save the map before you leave, on Wi-Fi.");
  await tap(film, p, "#mapSave", "No signal? No problem", "Places and photos are kept by themselves.");
  await p.waitForSelector("#mapRemove");
  await p.locator("#offBtn").click();
  await p.context().setOffline(true);
  await p.waitForSelector(".livedot:not(.on)");
  await openPlace(p, "gato-azul");
  await p.locator("#tDone").click();
  await p.waitForSelector(".syncdot");
  await film.show(
    await scene("In the middle of nowhere", "The map is still there. What you change waits on the phone."),
    {
      seconds: 3.4,
    },
  );
  await p.context().setOffline(false);
  await p.waitForSelector(".livedot.on");
  await film.show(await scene("Back online", "It was sent by itself."), { seconds: 2.4 });
}

async function assistant(film, { site, device, openTrip }, trip) {
  const p = await openTrip(await device(LOW_PHONE), trip, "anna");
  await press(p, "#menuBtn");
  await press(p, "#menuPeople");
  await p.waitForSelector(".prow");
  await p.locator("#addAssistant").click();
  await p.locator("#assistants input").first().fill("Claude");
  await p.locator("#assistants .btn.primary").click();
  const address = (await p.locator("#assistants .linkbox code").textContent()) || "";
  await press(p, "#back");
  await tripIsOpen(p);
  await sendAsAssistant(site, address);
  await p.locator("#scroll .card", { hasText: "Horta da Avenida" }).click();
  await p.waitForSelector(".dtitle");
  const words = "Connect Claude and ask for a vegetarian lunch. What it adds is marked, and you can undo it.";
  await film.show(await sceneOf(p)("An assistant can help", words), { seconds: 4.2 });
}

async function wide(film, { device, openTrip }, trip) {
  const p = await openTrip(await device({ ...LAPTOP, viewport: { width: 1280, height: 720 } }), trip, "ben");
  await openPlace(p, "patio-limoeiro");
  await film.show(await sceneOf(p)("Plan it at home on a laptop", "The same trip, with the list beside the map."), {
    seconds: 3.4,
  });
}

async function fromOneSentence(film, { site, host, device, keyDevice, signIn }) {
  const computer = await device(LAPTOP);
  await signIn(computer, host);
  const link = await makeWholeTrip(site, await connectClaude(computer, site));
  const p = await keyDevice(LOW_PHONE);
  await p.goto(link);
  await tap(film, p, "form button", "A trip from one sentence", "Ask Claude: “Lisbon, four friends, 10 to 15 April.”");
  await p.locator(".pdialog .btn.primary").click();
  await tripIsOpen(p);
  const hint = p.locator("#scroll button", { hasText: "Got it" }); // here it may come a moment later
  await hint.click({ timeout: 4000 }).catch(() => {});
  await film.show(
    await sceneOf(p)("The map, the days, the places", "Now change what you like, and invite the others."),
    {
      seconds: 3.6,
    },
  );
}
