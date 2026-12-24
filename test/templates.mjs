// Templates and the category editor (Settings → Categories and filters): a trip starts from a template (nature, road trip, beach, ski,
// city) and the owner reshapes categories, icons, colours, sub-categories, filters and fields.   test/local.sh templates
import { PRESETS, presetConfig } from "../lib/presets.js";
import { checkTripConfig, tripCategories } from "../lib/shared.js";
import { done, get, ok, open, sampleTrip, until } from "./helpers.mjs";

// every template is a valid setting, and "none" means only its own categories (plus stays)
for (const k of Object.keys(PRESETS)) {
  const body = Object.fromEntries(Object.entries(presetConfig(k)).filter(([, v]) => v !== null));
  const bad = checkTripConfig(body);
  ok(`template "${k}" passes the settings check`, bad === null, bad || "");
}
ok(
  "a template's categories replace the built-in ones",
  Object.keys(tripCategories(presetConfig("nature"))).join() === "trail,peak,water,hut,nature,village,practical,stay",
);
ok("without a template: the built-in city categories", Object.keys(tripCategories({})).includes("food"));

const t = await sampleTrip();
const A = await open(t);
const B = await open(t, "ben", { model: "iPhone 15" });
await A.live();
await B.live();
const chip = (d, text) =>
  d.until((x) => [...document.querySelectorAll("#chips .chip")].some((c) => c.textContent.includes(x)), text);
const pick = async (name) => {
  await A.has(".cated details");
  await A.p.evaluate(() => {
    /** @type {any} */ (document.querySelector(".cated details")).open = true;
  });
  await A.clickText(".tpl", new RegExp(name));
};
const config = async () => (await get(t, "trip", "config")).data;

await A.click("#adminBtn");
await A.click("#at-cats");
ok(
  "the settings have a Categories row that lists the trip's categories",
  await A.until(() => document.querySelectorAll(".catrow").length >= 5),
);
await pick("Nature");
ok("picking a template warns how many places don't fit it", await A.says(".cated .rollbox", "places use a category"));
ok(
  "the picked template is marked, and what it does has the focus",
  await A.until(
    () =>
      document.querySelectorAll('.tpl[aria-pressed="true"]').length === 1 &&
      !!document.activeElement?.matches(".cated .rollbox"),
  ),
);
await A.click("#tplApply");
ok(
  "applying it: the editor shows the template's categories",
  await A.until(() => document.querySelector(".catrow b")?.textContent === "Trails"),
);
ok(
  "a template changes the category chips of every phone live",
  await chip(B, "Trails"),
  (await B.texts("#chips .chip")).slice(0, 6).join(" | "),
);
ok("places from categories it doesn't have still show (under the first)", (await B.cards()).length > 50);

// edit: rename the first, give it an emoji icon and a colour, add a sub-category, add a category, save
ok("a category is opened by a button that says so", (await A.p.getAttribute(".catopen", "aria-expanded")) === "false");
await A.p.locator(".catopen").first().press("Enter");
ok(
  "Enter opens a category",
  (await A.has(".catbody")) &&
    (await A.p.evaluate(() => {
      const button = document.querySelector('.catopen[aria-expanded="true"]');
      return !!document.getElementById(button?.getAttribute("aria-controls") || "-");
    })),
);
ok("nothing changed: no Save bar", !(await A.count(".savebar")));
await A.has(".catbody");
await A.p.fill(".catbody label input", "Walks");
await A.p.fill(".catbody .emojiin", "🥾");
await A.p.fill(".catbody input[type=color]", "#112233");
await A.clickText(".catbody .btn", /Sub-category/);
await A.p.locator(".catbody .subrow input").last().fill("Night walks");
await A.click("#catAdd");
await A.until(
  () =>
    document.querySelectorAll(".catbody").length === 1 &&
    /** @type {any} */ (document.querySelector(".catbody label input"))?.value === "New category",
);
await A.p.fill(".catbody label input", "Wild swimming");
await A.click("#catSave");
await until(async () => (await config()).categories?.trail?.name === "Walks");
const cfg = await config();
const trail = cfg.categories?.trail || {};
ok(
  "saved: renamed, emoji icon, colour, new sub-category",
  trail.icon === "🥾" && trail.color === "#112233" && trail.subs?.some((s) => s[1] === "Night walks"),
  JSON.stringify(trail).slice(0, 120),
);
ok("saved: the new category, last", Object.values(cfg.categories).at(-1)?.name === "Wild swimming");
ok("the other phone shows the new names", await chip(B, "Walks"));
const bad = await A.api("PATCH", "doc/trip/config", { categories: { trail: { name: "X", icon: "<script>" } } });
ok("a bad icon is refused, with the reason", bad.status === 400 && /icon/.test(bad.body.message || ""));
ok("editors can't change categories", (await B.api("PATCH", "doc/trip/config", { base: "none" })).status === 403);

// place fields: a hike with distance and difficulty shows them, the "Under 10 km" filter finds it, bad values are refused
const hike = "doc/places/test-ridge-loop";
ok(
  "a place with the trip's own fields is saved",
  (
    await A.api("PUT", hike, {
      name: "Testy Ridge Loop",
      cat: "trail",
      sub: "day",
      lat: 38.72,
      lng: -9.14,
      short: "Invented test hike",
      extra: { km: 7.5, level: "easy", ascent: 420 },
    })
  ).status === 200,
);
ok(
  "a value of the wrong type and an unknown field are refused",
  (await A.api("PATCH", hike, { extra: { km: "far" } })).status === 400 &&
    (await A.api("PATCH", hike, { extra: { nope: 1 } })).status === 400,
);
ok(
  "the card shows the fields",
  await B.until(() => {
    const c = document.querySelector('[data-id="test-ridge-loop"]')?.textContent || "";
    return /7[.,]5 km/.test(c) && c.includes("Easy");
  }),
);
await B.click("#fOpen");
await B.clickText("#fpanel .chip", /Under 10 km/);
ok(
  "a filter on a field finds the hike only",
  await B.until(
    () =>
      [...document.querySelectorAll("#scroll .card")].map((c) => /** @type {any} */ (c).dataset.id).join() ===
      "test-ridge-loop",
  ),
);
await B.click("#subchips .pill, #chips .pill");
// dated stays: Ben's home is the stay he's in today (the earlier one is over), and its dates show
const stay = (name, from, to) => ({
  name,
  cat: "stay",
  stayType: "apartment",
  guests: ["ben"],
  lat: 38.721,
  lng: -9.141,
  from,
  to,
});
await A.api("PUT", "doc/places/test-stay-old", stay("Old Test Flat", "2001-01-01", "2001-01-05"));
await A.api("PUT", "doc/places/test-stay-now", stay("Now Test Flat", "2001-01-05", "2099-12-31"));
ok(
  "a check-out before check-in is refused",
  (await A.api("PATCH", "doc/places/test-stay-old", { to: "2000-12-01" })).status === 400,
);
ok(
  "home is the stay for today's date",
  await until(async () => {
    await B.toList();
    await B.click("#homeBtn");
    return B.until(() => /Now Test Flat/.test(document.querySelector("#sheet")?.textContent || ""), undefined, 1500);
  }),
);
ok(
  "the stay's page shows its dates",
  await B.until(() => [...document.querySelectorAll(".factlist dd")].some((d) => /2099|December/.test(d.textContent))),
);
// back to the city defaults
await pick("City");
await A.click("#tplApply");
await B.toList();
ok("the city template brings back the built-in categories", await chip(B, "Food"));
await done();
