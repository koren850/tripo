// The settings, the history and "Meet here" where something is typed letter by letter, taken back, removed and made again, or answered
// too late.   test/local.sh settings-edges
import { docs, done, freshHost, get, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t, "anna", {
  geolocation: { latitude: 38.7105, longitude: -9.1366 },
  permissions: ["geolocation"],
});
const { p } = A;
await A.live();
const config = async () => (await get(t, "trip", "config")).data;
const tab = async (name) => {
  await A.toList();
  await A.click("#adminBtn");
  await A.click(`#at-${name}`);
};
const val = (sel) => p.evaluate((s) => /** @type {any} */ (document.querySelector(s))?.value ?? "", sel);
/** Until this page has the settings as they are on the server. */
const setConfig = async (body) => {
  const r = must(await t.api(t.owner, "PATCH", "doc/trip/config", body));
  if (!(await A.heard("trip", "config", r.version))) throw new Error("the settings didn't arrive");
};

// --- categories and filters ---
await setConfig({
  fields: [
    { key: "km", label: "Distance", type: "number", unit: "km" },
    { key: "x2", label: "Price", type: "number" },
  ],
  filters: [{ key: "short", emoji: "⏱️", label: "Short", field: { key: "km", max: 10 } }],
});
must(await t.api(t.owner, "PATCH", "doc/places/tasca", { extra: { x2: 12 } }));
await tab("cats");
await A.has(".filtrow input");
const words = '.filtrow:not(.fieldrow) input[aria-label="Keywords"]';
const max = ".rulerow label:last-of-type input";
await p.locator(words).focus();
await p.keyboard.type("hot chocolate, xmas");
ok(
  "a filter's keywords can be typed, with spaces and commas",
  (await val(words)) === "hot chocolate, xmas",
  await val(words),
);
await p.fill(max, "5");
await A.clickText(".savebar button", /Undo my edits/);
ok(
  "Undo my edits puts back what is saved, also the numbers of a filter",
  (await A.until((s) => /** @type {any} */ (document.querySelector(s))?.value === "10", max, 4000)) &&
    (await val(words)) === "",
  await val(max),
);
await p.locator(words).focus();
await p.keyboard.type("hot chocolate, xmas");
await p.fill(max, "7,5");
await A.click("#catSave");
await until(async () => (await config()).filters?.[0]?.field?.max === 7.5);
ok(
  "after Undo my edits, new words and a number with a comma are saved",
  JSON.stringify((await config()).filters[0].tags) === '["hot chocolate","xmas"]' &&
    (await config()).filters[0].field.max === 7.5,
  JSON.stringify((await config()).filters[0]),
);
// a field that is removed, and a new one
await A.gone("#catSave");
await p.locator(".fieldrow").nth(1).locator("button.danger").click();
await A.click("#catSave");
await until(async () => (await config()).fields.length === 1);
await A.gone("#catSave");
await A.click("#fieldAdd");
await p.locator(".fieldrow").nth(1).locator("input").first().fill("Dogs welcome");
await p.locator(".fieldrow").nth(1).locator("select").first().selectOption("yesno");
await A.click("#catSave");
await until(async () => (await config()).fields.length === 2);
await A.toList();
await A.openPlace("tasca");
ok(
  "a new field doesn't show the values of one that was removed",
  !(await A.text("#scroll")).includes("Dogs welcome"),
  JSON.stringify([(await config()).fields[1], (await get(t, "places", "tasca")).data.extra]),
);
// the same with a category and a sub-category
await tab("cats");
await A.click("#catAdd");
await p.locator(".catbody label input").first().fill("Boats");
await A.clickText(".catbody .btn", /Sub-category/);
await p.locator(".catbody .subrow input").last().fill("Sail");
await A.click("#catSave");
const boats = await until(async () =>
  Object.entries((await config()).categories || {}).find(([, c]) => c.name === "Boats"),
);
must(await t.api(t.owner, "PATCH", "doc/places/sample-3", { cat: boats[0], sub: boats[1].subs[0][0] }));
await A.gone("#catSave");
await p.locator(".catbody .row button.danger").last().click();
await A.click("#catSave");
await until(async () => !(await config()).categories[boats[0]]);
await A.gone("#catSave");
await A.click("#catAdd");
await p.locator(".catbody label input").first().fill("Caves");
await A.clickText(".catbody .btn", /Sub-category/);
await p.locator(".catbody .subrow input").last().fill("Deep");
await A.click("#catSave");
const caves = await until(async () =>
  Object.entries((await config()).categories || {}).find(([, c]) => c.name === "Caves"),
);
ok(
  "a new category doesn't take the places of one that was removed",
  caves[0] !== boats[0] && caves[1].subs[0][0] !== boats[1].subs[0][0],
  JSON.stringify([boats, caves]),
);
await A.gone("#catSave");
const rows = await p.evaluate(() =>
  [...document.querySelectorAll(".catrow small")].map((x) => Number(x.textContent?.match(/\d+/)?.[0])),
);
const all = (await docs(t)).filter((d) => d.col === "places" && !d.deleted && d.data.cat !== "stay").length;
ok(
  "the places of a category that is gone are counted where they show, with the first one",
  rows.reduce((a, b) => a + b, 0) === all,
  `${rows.join(" ")} of ${all}`,
);
await tab("stats");
await A.has(".stats tbody td");
const names = await A.texts(".stats tbody td:first-child");
ok("the numbers name every category once", new Set(names).size === names.length, names.join());

// --- a sub-category that is removed while its list is open ---
await A.toList();
const B = await open(t, "ben");
await B.live();
await B.clickText("#chips .chip", /^Sights/);
await B.click('#subchips [data-sub="landmarks"]');
await B.says("#listTitle", "Landmarks");
const cats = (await config()).categories;
const r = must(
  await t.api(t.owner, "PATCH", "doc/trip/config", {
    base: "none", // (else the app's own sub-categories stay)
    categories: { ...cats, sight: { ...cats.sight, subs: [] } },
  }),
);
await B.heard("trip", "config", r.version);
must(
  await t.api(t.owner, "PUT", "doc/places/plain-sight", {
    name: "Plain sight",
    cat: "sight",
    lat: 38.7111,
    lng: -9.1391,
  }),
);
ok(
  "the list then shows the whole category, not a part that nothing on the screen names",
  await B.has('[data-id="plain-sight"]', 4000),
  await B.text("#listTitle"),
);

// --- languages ---
await tab("langs");
await A.click("#langsHere button");
await A.has(".langs select");
await p.locator(".langs input[type=checkbox]").uncheck();
await A.has(".srow input");
const first = ".langs .srow input";
const from = await val(".langs select");
const other = await p.evaluate(() =>
  [.../** @type {any} */ (document.querySelector(".langs select")).options]
    .map((o) => o.value)
    .find((v) => v !== /** @type {any} */ (document.querySelector(".langs select")).value),
);
await p.fill(first, "My translation");
await p.locator(".langs select").selectOption(other);
ok("choosing another language asks before what was typed is lost", await A.has(".pdialog", 4000));
await A.clickText(".pdialog button", /Stay here/);
ok(
  "staying when asked keeps the language and the text",
  (await A.gone(".pdialog")) && (await val(".langs select")) === from && (await val(first)) === "My translation",
  `${await val(".langs select")} ${await val(first)}`,
);
await A.clickText(".langs button", /All languages/);
ok("the way back to the languages asks before what was typed is lost", await A.has(".pdialog", 4000));
await A.click("#leaveUnsaved");
ok("the list of languages then opens", await A.has("#langsHere"));
await A.click("#langOther");
ok("a language that isn't ready-made can be added", await A.says(".langs", "Add a language"));
// what the server says about texts and languages, in words
await p.locator(".langs input").nth(0).fill("it");
await p.locator(".langs input").nth(1).fill("Italiano");
await A.ctx.setOffline(true);
await A.click(".langs button.primary");
ok(
  "without a connection it isn't the language's code that is blamed",
  await A.says(".langs .pwrong", "needs a connection"),
  await A.text(".langs .pwrong"),
);
await A.ctx.setOffline(false);
await A.click(".langs button.primary");
await A.has(first);
await p.fill(first, "Ciao");
for (const [error, status, words] of /** @type {const} */ ([
  ["read_only", 403, "This trip is archived"],
  ["quota", 507, "no space left"],
])) {
  await p.route("**/api/admin/strings", (r) => r.fulfill({ status, json: { error } }));
  await A.click("#langSave");
  ok(
    `why translations weren't saved is said in words: ${error}`,
    await A.says(".savebar .pwrong", words, 5000),
    await A.text(".savebar .pwrong"),
  );
  await p.unroute("**/api/admin/strings");
}
await A.click("#langSave");
await A.gone("#langSave");

// --- the history: older rows while something new comes in ---
await A.toList();
await tab("history");
await A.until(() => document.querySelectorAll(".arow").length >= 5);
for (let i = 0; i < 110; i++) must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { hours: `v${i}` }));
await A.toList();
await tab("history");
await A.until(() => document.querySelectorAll(".arow").length === 100);
let go = () => {};
const held = new Promise((x) => {
  go = () => x(null);
});
await p.route(/activity\?.*before=/, async (x) => {
  const a = await x.fetch();
  await held;
  await x.fulfill({ response: a });
});
await A.clickText(".activity .btn", /^Older$/);
await sleep(300);
must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { hours: "the newest" }));
await A.says(".arow", "the newest");
go();
ok(
  "older rows still come when something new arrives meanwhile",
  await A.until(() => document.querySelectorAll(".arow").length > 101, undefined, 5000),
  String(await A.count(".arow")),
);
ok(
  "the older rows come once each",
  await p.evaluate(() => {
    const x = [...document.querySelectorAll(".arow li")].map((e) => e.textContent).filter((y) => /hours/.test(y));
    return new Set(x).size === x.length;
  }),
);
await p.unroute(/activity\?.*before=/);
await Promise.all(
  Array.from({ length: 130 }, (_, i) => t.api(t.owner, "PATCH", "doc/places/sample-10", { hours: `burst ${i}` })),
);
await A.says(".arow", "burst");
await sleep(1500);
// (on a slow computer they come in parts, and then every row is there already: no "Older" to press)
for (let i = 0; i < 4 && (await A.count(".activity .older")); i++) {
  const n = await A.count(".arow");
  await A.click(".activity .older");
  await A.until((n) => document.querySelectorAll(".arow").length > n, n);
}
ok(
  "after very many changes at once, no row between the new ones and the old ones is missing",
  (await p.evaluate(
    () =>
      new Set(
        [...document.querySelectorAll(".arow li")]
          .map((e) => (e.textContent || "").match(/→ (burst \d+)$/)?.[1])
          .filter(Boolean),
      ).size,
  )) === 130,
  String(
    await p.evaluate(
      () =>
        new Set(
          [...document.querySelectorAll(".arow li")]
            .map((e) => (e.textContent || "").match(/→ (burst \d+)$/)?.[1])
            .filter(Boolean),
        ).size,
    ),
  ),
);

// --- "Meet here" (a position that comes late: test/late-answers.mjs) ---
await A.toList();
await A.click("#meetBtn");
await A.click("#meetPick");
await sleep(600);
await p.evaluate(() => {
  const c = /** @type {any} */ (window).__map;
  c.fire("click", { latlng: { lat: 38.7201, lng: -9.1401 }, containerPoint: { x: 5, y: 5 } });
});
await A.click("#meetShare");
await A.click(".meetbar .meetrow");
await A.has(".meet-open");
await p.locator(".meet-open .danger").dblclick();
await A.gone(".meet-open");
await sleep(800);
ok(
  "Remove pressed twice says no error",
  !(await A.toasts()).some((x) => x.includes("didn’t work")),
  (await A.toasts()).join(" | "),
);

// --- after how many days an unused device is signed out ---
await tab("online");
await A.has("#idleForm");
await p.selectOption("#idleForm select", "90");
await A.click("#back");
ok("a choice with a Save button asks before it is lost", await A.has(".pdialog", 4000));
await A.click("#leaveUnsaved");
await A.gone(".pdialog");

// --- the trip info: links with brackets, and in bold words ---
const info = must(
  await t.api(t.owner, "PUT", "doc/trip/brief", {
    text: "[Old town](https://example.org/wiki/Alfama_(Lisbon)), [map](https://example.org/a).\n**Read [this](https://example.org/b) first**",
  }),
);
await A.heard("trip", "brief", info.version);
await A.toList();
await p.evaluate(() => /** @type {any} */ (document.querySelector("#menuBtn")).click());
await A.click("#tripBtn2");
await A.has("#briefView a");
const links = await p.evaluate(() =>
  [...document.querySelectorAll("#briefView a")].map((a) => `${a.textContent} ${a.getAttribute("href")}`),
);
ok(
  "links in the trip info lead where they say, and show in bold words too",
  links.join() ===
    "Old town https://example.org/wiki/Alfama_(Lisbon),map https://example.org/a,this https://example.org/b" &&
    (await A.text("#briefView")) === "Old town, map.Read this first",
  `${links.join()} | ${await A.text("#briefView")}`,
);

// --- two owners who save the same ---
for (const local of [null, { pt: { title: "Nome antigo" } }]) {
  await setConfig({ title: "Old name", local });
  await tab("trip");
  await A.has("#tripSettings");
  await p.fill("#tripSettings input", "Same name");
  must(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Same name" }));
  await A.click("#tripSave");
  ok(
    `another owner has saved the same name${local ? ", and it has old ones in other languages" : ""}: no question, and nothing is left to save`,
    (await A.gone("#tripSave", 5000)) &&
      !(await A.count(".clash")) &&
      (await config()).title === "Same name" &&
      !(await config()).local,
    await A.text("#tripSettings"),
  );
}

// --- an archived trip ---
must(
  await t.api(t.owner, "PUT", "doc/places/hut", {
    name: "Hut",
    cat: "stay",
    stayType: "hut",
    lat: 38.71,
    lng: -9.14,
    from: "2027-04-10",
    to: "2027-04-12",
  }),
);
await tab("trip");
await A.has("#tripSettings");
await p.locator("#tripSettings input[type=date]").first().fill("2027-04-11");
await A.click("#tripSave");
await A.has("#shiftStays");
const host = await freshHost();
must(await host.call("PATCH", `/api/trips/${t.id}`, { status: "archived" }));
await sleep(1500);
await A.clickText("#shiftStays button", /Move them/);
await sleep(500);
ok(
  "nothing is said to be moved when the trip can't be changed any more",
  !(await A.toasts()).includes("Moved"),
  (await A.toasts()).join(" | "),
);
await done();
