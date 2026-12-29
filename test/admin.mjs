// Settings (owners only): its rows and their screens, deleting places and bringing them back, settings, stats, languages, a second owner,
// devices signed out for being idle, and signing everyone out.   test/local.sh admin
import { confirm } from "./api/helpers.mjs";
import {
  BASE,
  addPerson,
  checkedAgo,
  device,
  docs,
  done,
  get,
  invite,
  isOut,
  must,
  ok,
  open,
  sampleTrip,
  sleep,
  until,
} from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
const B = await open(t, "ben", { model: "iPhone 15" });
const config = async () => (await get(t, "trip", "config")).data;
const tab = async (name) => {
  await A.has(".admin");
  if (!(await A.count("#at-trip"))) await A.click("#back");
  await A.click(`#at-${name}`);
};
ok("only the owner has the admin button", (await A.count("#adminBtn")) === 1 && !(await B.count("#adminBtn")));
await A.click("#adminBtn");
for (const [name, sel] of [
  ["online", ".devs li"],
  ["history", ".arow"],
  ["trip", "#tripSettings"],
  ["cats", ".catrow"],
  ["people", ".prow"],
]) {
  await tab(name);
  ok(`the row "${name}" opens its screen`, await A.has(sel));
}
await tab("online");
ok(
  "the devices of everyone are there, and who is online",
  await A.until(() => {
    const l = [...document.querySelectorAll(".devs li")];
    return l.some((x) => /Ben/.test(x.textContent) && /iPhone/.test(x.textContent) && x.querySelector(".dot.on"));
  }),
  (await A.texts(".devs li")).join(" | ").slice(0, 200),
);

// deleting: owners only, and it can be brought back
ok("an editor can't delete a place, nor undo a delete", (await B.api("DELETE", "doc/places/sample-1")).status === 403);
await A.toList();
await A.openPlace("sample-1");
await A.click("#del");
await A.click("#delYes");
ok(
  "an owner deletes a place from its page",
  (await until(async () => !(await get(t, "places", "sample-1")))) && (await B.gone('[data-id="sample-1"]')),
);
const entry = must(await t.api(t.owner, "GET", "activity?kind=deleted&limit=5")).find(
  (e) => e.action === "delete" && e.doc_id === "sample-1",
);
ok("the history has it", !!entry);
ok(
  "an editor can't bring it back",
  (await B.api("POST", "restore", { entry: entry.id })).status === 403 &&
    (await B.api("PUT", "doc/places/sample-1", { name: "Again" })).status === 403,
);
await A.toList();
await A.click("#adminBtn");
await tab("history");
await A.clickText(".arow button", /Bring it back/);
ok(
  "the owner brings it back from the history",
  (await until(async () => !!(await get(t, "places", "sample-1")))) && (await B.has('[data-id="sample-1"]')),
);
// what is there already isn't offered again, and what was brought back can be undone
ok(
  "a place that is back isn't offered to be brought back again",
  (await A.until(() => [...document.querySelectorAll(".arow")].some((x) => /It’s back/.test(x.textContent)))) &&
    !(await A.texts(".arow button")).includes("Bring it back"),
);
const back = A.p.locator(".arow", { hasText: "Brought back as it was" }).first();
ok("its entry says from when, and lists no fields", (await back.count()) === 1 && !(await back.locator("li").count()));
ok("Undo after bringing a place back", await A.says("#undo", "Brought back"));
await A.click("#undoBtn");
ok(
  "takes it off the map again, and the history offers it again",
  (await until(async () => !(await get(t, "places", "sample-1")))) &&
    (await A.until(() =>
      [...document.querySelectorAll(".arow button")].some((x) => /Bring it back/.test(x.textContent)),
    )),
);
await A.clickText(".arow button", /Bring it back/);
await until(async () => !!(await get(t, "places", "sample-1")));
// an earlier version of a place, and back to the one before
must(await t.api(t.owner, "PATCH", "doc/places/sample-1", { hours: "first" }));
must(await t.api(t.owner, "PATCH", "doc/places/sample-1", { hours: "second" }));
await A.says(".arow", "second");
const hours = async () => (await get(t, "places", "sample-1")).data.hours;
const button = (/** @type {number} */ n) =>
  A.p.evaluate((n) => document.querySelectorAll(".arow")[n].querySelector(".btn")?.getAttribute("aria-label") || "", n);
ok(
  "the newest change can be undone, with a button that says of what and when",
  /^Undo this change: .+, .+\d\d:\d\d$/.test(await button(0)),
  await button(0),
);
ok(
  "the button of an earlier version says of what and when",
  /^Put it back to how it was on .+\d\d:\d\d: .+$/.test(await button(1)), // (its words first, for who says them)
  await button(1),
);
await A.p.evaluate(() => /** @type {any} */ (document.querySelectorAll(".arow")[1].querySelector(".btn")).click());
ok("an earlier version comes back", await until(async () => (await hours()) === "first"));
await A.says("#undo", "Restored");
await A.click("#undoBtn");
ok("Undo puts the version from before back", await until(async () => (await hours()) === "second"));
must(await t.api(t.owner, "PATCH", "doc/places/sample-1", { hours: "a mistake" }));
await A.says(".arow", "a mistake");
await A.click(".arow .btn");
ok(
  "“Undo this change” on the newest one brings the version before it back",
  await until(async () => (await hours()) === "second"),
);

// settings: the form and the raw ones; bad values are refused with the reason
await tab("trip");
await A.has("#tripSettings");
await A.p.fill("#tripSettings input", "Renamed trip");
await A.click("#tripSave");
ok(
  "the owner renames the trip",
  (await until(async () => (await config()).title === "Renamed trip")) &&
    (await B.until(() => document.title === "Renamed trip")),
);
const area = JSON.stringify((await config()).bounds);
ok(
  "renaming the trip leaves the other settings alone",
  area ===
    JSON.stringify([
      [38.65, -9.25],
      [38.8, -9.05],
    ]),
  area,
);
await tab("raw");
await A.has("#cfgJson");
await A.p.fill("#cfgJson", JSON.stringify({ ...(await config()), units: "miles" }));
await A.click("#cfgJson ~ .row .primary");
ok(
  "a bad setting is refused, and says why",
  await A.until(() => [...document.querySelectorAll(".admin .pwrong")].some((x) => /units/.test(x.textContent))),
  await A.text(".admin .pwrong"),
);
ok("an editor can't change settings", (await B.api("PATCH", "doc/trip/config", { title: "Hacked" })).status === 403);

// leaving with unsaved edits asks first: with the app's button, the phone's, and by going elsewhere
await A.click("#back");
ok(
  "leaving unsaved settings asks first",
  (await A.says(".pdialog", "Leave without saving?")) && (await A.count("#cfgJson")) === 1,
);
await A.clickText(".pdialog button", /Stay here/);
ok(
  "staying on a page with unsaved settings keeps what was typed",
  (await A.gone(".pdialog")) && /miles/.test(await A.p.inputValue("#cfgJson")),
);
await A.p.goBack();
ok("the phone's back button asks before unsaved settings are lost", await A.has(".pdialog"));
await A.p.keyboard.press("Escape");
ok(
  "Escape in the question about unsaved settings stays on the page",
  (await A.gone(".pdialog")) && (await A.count("#cfgJson")) === 1,
);
await A.click("#back");
await A.click("#leaveUnsaved");
ok("leaving without saving drops the unsaved settings", (await A.has("#at-raw")) && (await A.gone(".pdialog")));
await A.click("#at-cats");
await A.has(".catrow");
await A.click("#back");
ok("nothing changed, nothing asked", (await A.has("#at-cats")) && !(await A.count(".pdialog")));

// a new name takes the old one in other languages along
must(
  await t.api(t.owner, "PATCH", "doc/trip/config", {
    local: { pt: { title: "Nome antigo", city: "Lisboa" }, ru: { title: "Старое имя" } },
  }),
);
await sleep(1500);
await tab("trip");
await A.has("#tripSettings");
await A.p.fill("#tripSettings input", "Another name");
ok("the names in other languages that will go are shown", await A.says("#tripSettings", "Nome antigo, Старое имя"));
await A.click("#tripSave");
ok(
  "the trip's names in other languages go when it is renamed; the place's stay",
  await until(async () => {
    const c = await config();
    return c.title === "Another name" && JSON.stringify(c.local) === JSON.stringify({ pt: { city: "Lisboa" } });
  }),
  JSON.stringify((await config()).local),
);

// History: settings with many parts are named, not printed; the category editor sends only what was changed
await tab("cats");
await A.click(".catrow .catopen");
const [firstName, secondName] = await A.texts(".catrow .catopen b");
const removes = await A.text(".catbody > .row .danger");
ok(
  "removing a category says where its places go, the first one's to the second",
  /^Remove category \((1 place moves|\d+ places move) to “.+”\)$/.test(removes) &&
    removes.includes(secondName) &&
    !removes.includes(firstName),
  removes,
);
await A.p.locator(".catbody input").first().fill("Eating");
const before = await config();
await A.click("#catSave");
await A.gone("#catSave");
const after = await config();
ok(
  "the category editor saves the categories and nothing else",
  after.categories.food.name === "Eating" &&
    ["base", "filters", "quick", "ideas", "fields"].every(
      (k) => JSON.stringify(before[k]) === JSON.stringify(after[k]),
    ),
  JSON.stringify([Object.keys(before), Object.keys(after)]),
);
const two = [
  ["☕", "coffee"],
  ["🍺", "beer"],
];
must(await t.api(t.owner, "PATCH", "doc/trip/config", { ideas: two }));
await tab("history");
await A.says(".arow", "Search ideas");
ok(
  "the history says that the categories changed, and of a short list how many there are, without their data",
  (await A.texts(".arow li")).includes("Categories: updated") &&
    (await A.texts(".arow li")).includes("Search ideas: updated, 2 now") &&
    !/[{}[\]]/.test((await A.texts(".arow li")).join()),
  (await A.texts(".arow li")).join(" | ").slice(0, 300),
);

// what is only chosen is saved at once; two choices in a row both count
await tab("look");
await A.has("#lookForm");
ok("Map style has no Save button", !(await A.count("#lookForm button")));
await A.click('#lookForm input[value="drive"]');
await A.click('#lookForm input[value="topo"]');
ok(
  "a choice in Map style is saved at once",
  await until(async () => (await config()).travel === "drive" && (await config()).mapStyle === "topo"),
);
await A.ctx.route("**/api/doc/trip/config", (r) => r.abort());
await A.click('#lookForm input[value="hike"]');
ok(
  "a choice that couldn't be saved goes back, and it says so",
  (await A.has("#lookForm .pwrong")) && (await A.has('#lookForm input[value="drive"]:checked')),
);
await A.ctx.unroute("**/api/doc/trip/config");
await A.click('#lookForm input[value="walk"]');
await A.click('#lookForm input[value="streets"]');
ok(
  "after that, the next choice is saved",
  await until(async () => !(await config()).travel && !(await config()).mapStyle),
);
await tab("cover");
await A.click(".swatches input:not(:checked)");
ok("a colour is saved at once", await until(async () => /^#/.test((await config()).color || "")));
ok("the address has no Save before it is changed", !(await A.count("#slugSave")));
await A.p.fill("#slug", "another-address");
ok("then it has one", await A.has("#slugSave"));
await A.p.fill("#slug", t.slug);
ok("and none when it is the old one again", await A.gone("#slugSave"));

// an owner who isn't the host can archive, and is told whom to ask to delete
await tab("danger");
ok(
  "an owner who isn't the host can archive the trip, not delete it",
  (await A.has("#archiveBtn")) && (await A.says("#askHost", "this site’s admin")) && !(await A.count("#deleteBtn")),
);

// two people change the same setting at once: nothing is overwritten unseen
await tab("trip");
await A.has("#tripSettings");
await A.p.fill("#tripSettings input", "Mine");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { units: "mi" }));
await A.click("#tripSave");
ok(
  "someone else's change of another setting is no conflict",
  await until(async () => {
    const c = await config();
    return c.title === "Mine" && c.units === "mi";
  }),
);
// typed on while the save is on its way: that stays in the form
let saveArrives = () => {};
const held = new Promise((r) => {
  saveArrives = () => r(null);
});
await A.p.route("**/api/doc/trip/config", async (r) => {
  const answer = await r.fetch();
  await held;
  await r.fulfill({ response: answer });
});
await A.p.fill("#tripSettings input", "Sent");
await A.click("#tripSave");
await until(async () => (await config()).title === "Sent");
await A.p.fill("#tripSettings input", "Typed on");
saveArrives();
ok(
  "what is typed while a save is on its way stays",
  (await A.until(() => !(/** @type {any} */ (document.querySelector("#tripSave")).disabled))) &&
    (await A.p.inputValue("#tripSettings input")) === "Typed on" &&
    (await config()).title === "Sent",
);
await A.p.unroute("**/api/doc/trip/config");
await A.p.fill("#tripSettings input", "Mine again");
await A.p.locator("#tripSettings input").nth(1).fill("My typed place");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Theirs" }));
const size = A.p.viewportSize();
await A.p.setViewportSize({ ...size, height: 700 }); // (a lower phone: the box doesn't fit without scrolling)
await A.click("#tripSave");
ok(
  "the same setting: both are shown, and nothing is saved",
  (await A.says(".clash", "Theirs")) &&
    /Mine again/.test(await A.text(".clash")) &&
    (await config()).title === "Theirs",
  await A.text(".clash"),
);
ok(
  "and both answers are in sight, above the bar with Save",
  await A.until(() => {
    const bar = document.querySelector(".savebar").getBoundingClientRect();
    return [...document.querySelectorAll(".clash button")].every((x) => x.getBoundingClientRect().bottom <= bar.top);
  }),
);
await A.p.setViewportSize(size);
await A.clickText(".clash button", /Take theirs/);
ok(
  "taking theirs fills the form with it, and keeps what else was typed",
  (await A.gone(".clash")) &&
    (await A.p.inputValue("#tripSettings input")) === "Theirs" &&
    (await A.p.locator("#tripSettings input").nth(1).inputValue()) === "My typed place",
);
await A.click("#tripSave");
ok(
  "what was typed can be saved after taking theirs",
  await until(async () => {
    const c = await config();
    return c.title === "Theirs" && c.city === "My typed place";
  }),
  JSON.stringify(await config()).slice(0, 120),
);
await A.p.fill("#tripSettings input", "Mine at last");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Theirs 2" }));
await A.click("#tripSave");
await A.clickText(".clash button", /Save mine/);
ok(
  "saving mine replaces it",
  (await until(async () => (await config()).title === "Mine at last")) && (await A.gone(".clash")),
);

// another start: the stays can move along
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
await sleep(1500); // until this phone has it
await A.p.locator("#tripSettings input[type=date]").first().fill("2027-04-12");
await A.p.locator("#tripSettings input[type=date]").last().fill("2027-04-17");
await A.click("#tripSave");
await A.has("#shiftStays");
await A.clickText("#shiftStays button", /Move them/);
ok(
  "moving the trip's dates moves the stays when asked",
  await until(async () => {
    const d = (await get(t, "places", "hut")).data;
    return d.from === "2027-04-12" && d.to === "2027-04-14";
  }),
  JSON.stringify((await get(t, "places", "hut")).data),
);

// a date corrected twice before answering: both steps count
const first = A.p.locator("#tripSettings input[type=date]").first();
const start = async (day) => {
  await first.fill(day);
  await A.click("#tripSave");
  await until(async () => (await config()).start === day);
};
await start("2027-04-22");
ok("the offer to move the stays says how far", await A.says("#shiftStays", "10 days later"));
await tab("look");
await tab("trip");
ok("the offer is there again after the page was left", await A.says("#shiftStays", "10 days later"));
await start("2027-04-23");
ok(
  "how far the stays move adds up when the date is corrected",
  await A.says("#shiftStays", "11 days later"),
  await A.text("#shiftStays b"),
);
await A.clickText("#shiftStays button", /Move them/);
ok(
  "the stay follows the trip to its new dates",
  await until(async () => (await get(t, "places", "hut")).data.from === "2027-04-23"),
  JSON.stringify((await get(t, "places", "hut")).data),
);
await start("2027-04-25");
await A.has("#shiftStays");
await start("2027-04-23");
ok("back to the old date: nothing to move", await A.gone("#shiftStays"));
await start("2027-04-20");
await sleep(500);
ok("a trip that begins earlier, with all its stays still in it: no offer", !(await A.count("#shiftStays")));

// the category editor: taking theirs keeps the other lists, and a stray Back asks
await tab("cats");
await A.has(".catrow");
await A.click("#fieldAdd");
await A.p.locator(".fieldrow input").first().fill("Ascent");
await A.click("#back");
ok("the category editor asks before its edits are lost", await A.has(".pdialog"));
await A.clickText(".pdialog button", /Stay here/);
await A.click(".catrow .catopen");
await A.p.locator(".catbody input").first().fill("My food");
const cats = { food: { name: "Their food", icon: "food", color: "#c2461f" } };
must(await t.api(t.owner, "PATCH", "doc/trip/config", { categories: { ...(await config()).categories, ...cats } }));
await A.click("#catSave");
await A.has(".clash");
await A.clickText(".clash button", /Take theirs/);
ok(
  "taking their categories keeps my new field",
  (await A.gone(".clash")) &&
    (await A.has(".fieldrow")) &&
    (await A.until(() =>
      [...document.querySelectorAll(".fieldrow input")].some((x) => /** @type {any} */ (x).value === "Ascent"),
    )) &&
    /Their food/.test(await A.text(".cated")) &&
    !/My food/.test(await A.text(".cated")),
  JSON.stringify([
    await A.texts(".catrow b"),
    await A.p.evaluate(() =>
      [...document.querySelectorAll(".fieldrow input")].map((x) => /** @type {any} */ (x).value),
    ),
    await A.text(".clash"),
  ]),
);
await A.click("#catSave");
ok(
  "the new field that was kept after taking their categories can be saved",
  await until(
    async () =>
      (await config()).fields?.some((f) => f.label === "Ascent") &&
      (await config()).categories.food.name === "Their food",
  ),
  JSON.stringify([
    await A.text(".cated .pwrong"),
    await A.text(".clash"),
    await A.count("#catSave"),
    (await config()).fields,
  ]),
);

// the map area: places outside are named before anything is saved
must(await t.api(t.owner, "PUT", "doc/places/far", { name: "Far tower", cat: "sight", lat: 38.79, lng: -9.24 }));
await A.ctx.route(
  (u) => u.hostname === "photon.komoot.io",
  (r) =>
    r.fulfill({
      headers: { "access-control-allow-origin": "*" },
      contentType: "application/json",
      body: JSON.stringify({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [-9.0, 39.2] },
            properties: { type: "city", name: "Vila Nova", country: "Portugal", extent: [-9.05, 39.25, -8.95, 39.15] },
          },
        ],
      }),
    }),
);
await tab("area");
await A.clickText("#areaForm button", /another place/);
await A.p.fill(".destq", "Vila Nova");
await A.p.keyboard.press("Enter");
await A.clickText(".destlist button", /Vila Nova/);
ok(
  "moving the map away from the places warns before saving",
  (await A.says("#areaOutside", "outside this area")) && JSON.stringify((await config()).bounds) === area,
  await A.text("#areaOutside"),
);
await A.clickText("#areaOutside button", /bigger/);
ok("one press makes the area hold the places outside it", await A.gone("#areaOutside"));
await A.click("#areaSave");
ok(
  "the new area is saved",
  await until(async () => (await config()).bounds[1][0] > 39.2 && (await config()).bounds[0][0] < 38.7),
  JSON.stringify((await config()).bounds),
);

// stats and languages
await tab("stats");
ok("the numbers screen shows numbers", await A.until(() => document.querySelectorAll(".stats .cards div").length >= 5));
const stats = await A.api("GET", "stats");
ok(
  "stats: places, people, days, space",
  stats.body.places.total ===
    (await docs(t)).filter((d) => d.col === "places" && !d.deleted && d.data.cat !== "stay").length &&
    stats.body.people.length === 3 &&
    stats.body.days.length > 0 &&
    stats.body.photos === 40 &&
    stats.body.bytes > 100_000 &&
    (await B.api("GET", "stats")).status === 403,
  JSON.stringify(stats.body.places),
);
await tab("langs");
await A.click("#langOther");
await A.p.locator(".langs input").nth(0).fill("it");
await A.p.locator(".langs input").nth(1).fill("Italiano");
await A.click(".langs button.primary");
ok("the owner adds a language", await until(async () => (await get(t, "i18n", "it"))?.data.name === "Italiano"));
ok(
  "after adding a language the owner gets the list of texts to translate",
  await A.until(() => document.querySelectorAll(".langs .srow").length > 10),
);
await A.p.fill(".langs input[type=search]", "Places");
ok(
  "every text to translate names its field",
  await A.p.evaluate(() =>
    [...document.querySelectorAll(".langs .srow input")].every(
      (x) => /** @type {any} */ (x).labels[0]?.querySelector(".en")?.textContent,
    ),
  ),
);
await A.p
  .locator(".langs .srow")
  .filter({ has: A.p.locator(".en", { hasText: /^Places$/ }) })
  .locator("input")
  .fill("Luoghi");
await A.click("#langSave");
ok(
  "a translated text is saved",
  await until(async () => (await t.api(t.owner, "GET", "admin/strings?lang=it")).body.strings.Places === "Luoghi"),
);
ok(
  "editors can't change translations",
  (await B.api("POST", "admin/strings", { lang: "it", strings: { Places: "x" } })).status === 403,
);

// a connector does only what the owner allows
const bot = await addPerson(t, "Helper", "assistant");
const mcp = async (name, args = {}) => {
  const r = await fetch(`${BASE}/mcp`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${bot.token}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
  });
  const j = await r.json();
  return { bad: !!(j.error || j.result?.isError), text: j.result?.content?.[0]?.text || JSON.stringify(j) };
};
ok(
  "an assistant adds a place, and every phone gets it",
  !(
    await mcp("create_place", {
      id: "bot-place",
      place: { name: "Found by the helper", cat: "food", lat: 38.712, lng: -9.14 },
    })
  ).bad && (await B.has('[data-id="bot-place"]')),
);
ok(
  "the assistant deletes nothing and changes no settings until the owner allows it",
  (await mcp("delete_place", { id: "bot-place" })).bad && (await mcp("update_trip_config", { title: "Bot" })).bad,
);
await A.api("PATCH", "doc/trip/config", { assistant: { delete: true } });
ok(
  "once allowed to delete, the assistant may do that, and only that",
  !(await mcp("delete_place", { id: "bot-place" })).bad && (await mcp("update_trip_config", { title: "Bot" })).bad,
);

// devices unused for longer than idleDays are signed out (off unless the owner sets it)
ok(
  "idleDays is a checked setting",
  (await A.api("PATCH", "doc/trip/config", { idleDays: -1 })).status === 400 && !(await config()).idleDays,
);

// signing everyone out asks for the passkey again
await checkedAgo(t, 6 * 60_000);
ok(
  "signing everyone out: owners only, and only with a fresh passkey",
  (await B.api("POST", "admin/lockdown", {})).status === 403 &&
    (await t.api(t.owner, "POST", "admin/lockdown", {})).body.error === "passkey_needed",
);
const link = await invite(t, "mia");
must(await confirm(t.owner, `/t/${t.id}/api`, t.owner.key));
must(await t.api(t.owner, "POST", "admin/lockdown", {}));
ok(
  "everyone else is out at once",
  (await isOut(B, 15_000)) && (await isOut(A, 15_000)) && (await B.api("GET", "docs")).status === 401,
);
ok("the device that did it stays signed in", (await t.api(t.owner, "GET", "docs")).status === 200);
ok("waiting invitations have ended", (await (await device()).p.goto(link)).status() === 404);
ok(
  "the history shows it",
  must(await t.api(t.owner, "GET", "activity?kind=access&limit=5")).some((e) => e.action === "lockdown"),
);
await done();
