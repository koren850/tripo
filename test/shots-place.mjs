// Pictures of the list and the place page, for looking at.   SHOTS=<folder> test/local.sh shots-place
import { mkdirSync } from "node:fs";
import { done, emptyTrip, invite, must, open, phone, sampleTrip, sleep } from "./helpers.mjs";

const t = await sampleTrip();
const dir = process.env.SHOTS || "test/shots";
mkdirSync(dir, { recursive: true });
const photo = (i) => `asset:${i.toString(16).padStart(32, "a")}`;
const put = async (id, d) => must(await t.api(t.owner, "PUT", `doc/places/${id}`, d));
const week = (h, off = []) =>
  Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, off.includes(d) ? [] : h]));
await put("v-1", {
  name: "Miradouro do Exemplo",
  cat: "sight",
  sub: "views",
  lat: 38.7122,
  lng: -9.1302,
  short: "The whole river at sunset, with a kiosk",
  about: "A terrace with old trees, a small kiosk and the best view over the roofs.",
  must: true,
  rating: 4.7,
  ratingCount: 5400,
  ratingSrc: "Google",
  crowd: "busy",
  crowdTimes: "Quiet before 10",
  open: week([["00:00", "24:00"]]),
  tips: "Come half an hour before sunset and bring something warm.",
  notes: "Mia wants to draw here",
  tags: ["view", "sunset", "outdoor"],
  for: ["mia"],
  img: photo(3),
  imgs: [photo(4), photo(5)],
  credits: {
    [photo(3).slice(6)]: { author: "Ana Exemplo", license: "CC BY-SA 4.0", source: "https://example.org/photo" },
  },
  confidence: "high",
  verified: "2027-02-01",
  sources: [{ title: "City tourist office", url: "https://example.org" }],
});
await put("v-2", {
  name: "Casa de Fado Exemplo",
  cat: "food",
  sub: "local",
  lat: 38.7125,
  lng: -9.131,
  short: "Dinner with live fado, four tables",
  about: "Family kitchen, singers from nine.",
  book: true,
  bookPri: 1,
  bookHow: "By phone, two weeks before",
  bookUrl: "https://example.org/book",
  rating: 4.5,
  open: week([["19:00", "01:00"]], ["mon"]),
  day: "2027-04-12",
  time: "20:30",
  img: photo(6),
  veg: "ok",
  vegDish: "Chickpea stew",
});
await put("v-3", {
  name: "The Extraordinarily Long Named Museum of Tiles, Ceramics and Everyday Kitchen Life in the Old Convent by the River",
  cat: "museum",
  sub: "museums",
  lat: 38.7119,
  lng: -9.1312,
  short: "Blue tiles from five centuries, and a very long line of text that must be cut",
  booked: true,
  book: true,
  bookRef: "TM-2041",
});
for (const id of ["sample-1", "sample-4"]) must(await t.api(t.owner, "PATCH", `doc/places/${id}`, { done: true }));
for (const [who, ids] of /** @type {[string, string[]][]} */ ([
  ["ben", ["v-1", "v-2"]],
  ["mia", ["v-1"]],
])) {
  const p = phone();
  const link = await invite(t, who);
  must({ ...(await p.call("GET", new URL(link).pathname)), body: {} });
  await p.post(new URL(link).pathname);
  for (const id of ids) must(await t.api(p, "PUT", `doc/marks/${id}.${who}`, { want: true }));
}
const solo = await emptyTrip({
  name: "Solo trip",
  owner: "Rui",
  config: {
    title: "Solo trip",
    city: "Lisbon",
    center: { lat: 38.711, lng: -9.139 },
    start: "2027-05-01",
    end: "2027-05-04",
  },
});
async function shots(tag, options) {
  const D = await open(t, "anna", options);
  const shot = async (name, d = D) => {
    await sleep(900);
    await d.p.screenshot({ path: `${dir}/${tag}-${name}.png` });
  };
  await D.live();
  await D.click("#hintx");
  await sleep(1500);
  await shot("01-list");
  await D.click("#sortWant");
  await D.click("#menuBtn");
  await shot("02-menu");
  await D.click("#menuBtn");
  await D.p.evaluate(() => {
    /** @type {any} */ (document.querySelector("#scroll")).scrollTop = 0;
  });
  if (tag.startsWith("390")) {
    await D.p.mouse.click(120, 440);
    await shot("03-list-full");
    await D.p.mouse.click(120, 100);
  }
  await D.openPlace("v-1");
  await D.click("#tWant");
  await shot("04-place");
  await D.p.evaluate(() => {
    /** @type {any} */ (document.querySelector("#scroll")).scrollTop = 520;
  });
  await shot("05-place-scrolled");
  await D.toList();
  await D.openPlace("v-2");
  await shot("06-to-book");
  await D.toList();
  await D.openPlace("v-3");
  await shot("07-long-name");
  await D.click("#del");
  await D.click("#delYes");
  await D.has("#undoBtn");
  await shot("08-undo");
  await D.click("#undoBtn");
  await D.has('[data-id="v-3"]');
  await D.click("#doneFold");
  for (let i = 0; i < 4; i++) {
    await D.p.evaluate(() => document.querySelector("#doneFold")?.scrollIntoView({ block: "center" }));
    await sleep(200);
  }
  await shot("09-done");
  await D.click("#homeBtn");
  await shot("10-stay");
  await D.toList();
  await D.click("#fOpen");
  await shot("11-filters");
  await D.click("#fOpen");
  await D.click("#sOpen");
  await D.p.fill("#tq", "zzzz");
  await shot("12-nothing-found");
  await D.click("#tqx");
  await put("v-4", {
    name: "No photo here",
    cat: "drinks",
    lat: 38.7117,
    lng: -9.1306,
    img: `asset:${"b".repeat(32)}`,
    status: "check",
    note: "Hours not confirmed",
  });
  await D.has('[data-id="v-4"]');
  await D.openPlace("v-4");
  await shot("14-photo-missing");
  must(await t.api(t.owner, "DELETE", "doc/places/v-4"));
  if (tag.startsWith("390"))
    for (const [width, height] of [
      [320, 568],
      [844, 390],
    ]) {
      await D.toList();
      await D.p.setViewportSize({ width, height });
      await sleep(500);
      await D.click("#menuBtn");
      await shot(`19-menu-${width}`);
      await D.click("#menuBtn");
      await D.openPlace("v-1");
      await shot(`20-place-${width}`);
    }
  await D.ctx.close();
  const S = await open(solo, "owner", { cards: 0, ...options });
  await shot("13-empty", S);
  await S.ctx.close();
}
const small = { viewport: { width: 390, height: 844 } };
const wide = { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } };
const all = {
  "390-light": small,
  "390-dark": { ...small, colorScheme: "dark" },
  "1280-light": wide,
  "1280-dark": { ...wide, colorScheme: "dark" },
};
for (const [tag, options] of Object.entries(all))
  if (!process.env.ONLY || process.env.ONLY.split(",").includes(tag)) await shots(tag, options);
await done();
