// A new, empty trip works with no code changes, set up only through its connector: settings, a language, a place, then a
// template, place fields, a dated stay and the map for trails.   test/local.sh new-trip
import { BASE, addPerson, device, done, emptyTrip, invite, mapDrawn, must, ok, open, theHost } from "./helpers.mjs";
import { BRAND } from "../lib/brand.ts";

// made by the host with no settings at all
const made = must(await (await theHost()).post("/api/trips", { name: "x" }));
const page = await device();
await page.p.goto(made.join);
ok("a trip can be made with a name only, and its owner's invitation opens", (await page.count("form button")) === 1);
await page.ctx.close();

const t = await emptyTrip({ name: "New trip", owner: "Dana" });
const bot = await addPerson(t, "Helper", "assistant");
const mcp = async (name, args = {}) => {
  const r = await (
    await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${bot.token}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    })
  ).json();
  if (r.error || r.result?.isError) throw new Error(`${name}: ${JSON.stringify(r).slice(0, 300)}`);
  const text = r.result.content[0].text;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};
const refused = (name, args) =>
  mcp(name, args).then(
    () => "",
    (e) => String(e.message),
  );

// 1. Nothing set up yet
const D = await open(t, "owner", { cards: 0, model: "iPhone 15" });
ok(
  "an empty trip opens with its name",
  (await D.has("#sheet")) && (await D.until(() => document.title === "New trip")) && (await D.has("#addBtn")),
  await D.p.title(),
);
await D.click("#tripBtn2");
ok(
  "Trip info with nothing in it: its owner reads what belongs there, and there is no history yet",
  (await D.says("#briefView", "Write down what everyone needs")) &&
    (await D.count("#briefEdit.primary")) === 1 &&
    (await D.count("#briefView ~ .row button")) === 1,
);
await D.toList();
await D.click("#menuPeople");
await D.has("#showCode");
ok("somebody alone in a trip reads about nobody else", !(await D.texts(".people h3")).includes("The others"));
ok(
  "a trip in English only: the others are one press away",
  (await D.texts(".langsel button")).join() === "English,More languages" && !(await D.count("#langHint")),
);
await D.click("#moreLangs");
ok("which shows all that come with the app", (await D.count(".langsel button[lang]")) === 15);
ok(
  "and the keyboard is on the language in use",
  await D.until(() => document.activeElement?.matches('.langsel [lang="en"][aria-pressed="true"]')),
);
await D.toList();
await D.click("#menuBtn");
ok("the menu names the language, also in a trip in English only", await D.says("#langBtn", "English"));
await D.p.keyboard.press("Escape");
const intro = await mcp("get_instructions");
ok(
  "the connector's instructions name this trip's people and no other trip",
  !/Lisbon|Sample trip|Exemplo/.test(intro) && /Dana/.test(intro),
);

// 2. The owner allows it, and the connector sets the trip up: Lisbon, Italian, one place
ok(
  "settings are the owner's until they allow them",
  /owner_only|assistant/.test(await refused("update_trip_config", { city: "Lisbon" })),
);
await t.api(t.owner, "PATCH", "doc/trip/config", { assistant: { settings: true } });
await mcp("update_trip_config", {
  title: "Lisbon trip",
  city: "Lisbon",
  start: "2027-04-10",
  end: "2027-04-15",
  tz: "Europe/Lisbon",
  center: { lat: 38.711, lng: -9.139 },
  bounds: [
    [38.65, -9.25],
    [38.8, -9.05],
  ],
  offline: {
    bounds: [
      [38.7, -9.16],
      [38.72, -9.12],
    ],
  },
  local: { it: { title: "Viaggio a Lisbona", city: "Lisbona" } },
});
const { missing } = await mcp("get_ui_strings", { lang: "it", missing: true });
ok("it gets the full list of texts to translate", missing.length > 300, `${missing.length}`);
await mcp("set_ui_strings", {
  lang: "it",
  name: "Italiano",
  strings: {
    Places: "Luoghi",
    "Search {city} places…": "Cerca luoghi · {city}…",
    All: "Tutto",
    "Join the trip": "Entra nel viaggio",
  },
});
ok(
  "the trip now has Italian",
  (await mcp("list_languages")).languages.some((l) => l.code === "it" && l.name === "Italiano" && l.translated === 4),
);
await mcp("create_place", {
  id: "time-out-market",
  place: {
    name: "Time Out Market",
    cat: "food",
    sub: "local",
    lat: 38.70696,
    lng: -9.1459,
    address: "Av. 24 de Julho 49, 1200-479 Lisboa",
    about: "Food hall.",
    tr: { it: { about: "Mercato del cibo." } },
  },
});

// 3. The open app follows, live
ok("the place appears in the open app", await D.has('[data-id="time-out-market"]'));
await D.p.reload();
await D.loaded(1);
ok(
  "title and search speak of the city",
  await D.until(
    () =>
      document.title === "Lisbon trip" &&
      /Lisbon/.test(/** @type {any} */ (document.querySelector("#tq"))?.placeholder || ""),
  ),
  await D.p.title(),
);
ok(
  "the map is in Lisbon, and drawn",
  (await D.until(() => {
    const c = /** @type {any} */ (window).__mapCenter;
    return c && Math.abs(c.lat - 38.71) < 0.1 && Math.abs(c.lng + 9.14) < 0.15;
  })) && (await mapDrawn(D, 60_000)),
);
await D.click("#menuPeople");
await D.has(".langsel");
ok("People offers the trip's languages", (await D.texts(".langsel button[lang]")).join() === "English,Italiano");

// 4. Italian
await D.clickText(".langsel button", /Italiano/);
await D.toList();
ok(
  "the app is in Italian, from the trip's own data",
  await D.until(
    () =>
      document.documentElement.lang === "it" &&
      /** @type {any} */ (document.querySelector("#tq"))?.placeholder === "Cerca luoghi · Lisbona…" &&
      document.title === "Viaggio a Lisbona",
  ),
  await D.p.title(),
);
ok(
  "texts without a translation stay in English",
  await D.until(() => document.querySelector("#addBtn")?.getAttribute("aria-label") === "Add a place"),
);
const { person } = must(await t.api(t.owner, "POST", "people", { name: "Rui", role: "editor" }));
const P = await device({ locale: "it-IT" });
await P.p.goto(await invite(t, person.id));
ok("the invitation speaks Italian to an Italian phone", (await P.text("form button")) === "Entra nel viaggio");
await t.api(t.owner, "POST", "me", { lang: "en" });
await D.p.reload();
await D.until(() => document.documentElement.lang === "en");

// 5. It becomes a hiking trip: a template, the trip's own fields, a hike with values, a dated hut, the map for trails
const tpl = await mcp("apply_template", { name: "nature" });
ok(
  "a template gives its categories",
  tpl.categories?.[0] === "trail" && tpl.categories.includes("stay"),
  JSON.stringify(tpl.categories),
);
const cfg = await mcp("get_trip_config");
ok(
  "a template gives place fields, filters on them and the map for trails",
  cfg.mapStyle === "topo" && cfg.fields?.some((f) => f.key === "km") && cfg.filters?.some((f) => f.field),
);
const guide = await mcp("get_instructions");
ok(
  "the instructions list the new categories and fields",
  /"trail"/.test(guide) && /km \("Distance"\): a number in km/.test(guide),
);
await mcp("create_place", {
  id: "test-cliff-walk",
  place: {
    name: "Test Cliff Walk",
    cat: "trail",
    sub: "day",
    lat: 38.712,
    lng: -9.14,
    short: "Invented coastal test hike",
    extra: { km: 8.2, level: "moderate", ascent: 310, loop: true },
  },
});
let why = await refused("update_place", { id: "test-cliff-walk", fields: { extra: { km: "long" } } });
ok(
  "a field value of the wrong type is refused, with the reason",
  /km/.test(why) && /number/.test(why),
  why.slice(0, 120),
);
await mcp("create_place", {
  id: "test-hut",
  place: {
    name: "Test Hut",
    cat: "stay",
    stayType: "house",
    guests: ["Dana"],
    lat: 38.715,
    lng: -9.13,
    from: "2027-04-10",
    to: "2027-04-13",
  },
});
why = await refused("update_place", { id: "test-hut", fields: { to: "2027-04-01" } });
ok("check-out before check-in is refused", /check-out|before/.test(why), why.slice(0, 120));
ok(
  "the hike's card shows its fields",
  await D.until(() => {
    const c = document.querySelector('[data-id="test-cliff-walk"]')?.textContent || "";
    return /8[.,]2 km/.test(c) && /Moderate/.test(c);
  }),
  await D.text('[data-id="test-cliff-walk"]'),
);
ok("the map for trails is drawn", await mapDrawn(D, 60_000));
ok("the product's name isn't written over the trip's", BRAND.name !== (await D.p.title()));
await done();
