// The settings, the history and "Meet here" where something is typed letter by letter, taken back, removed and made again, or answered
// too late.   test/local.sh settings-edges
import { done, freshHost, get, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip(), A = await open(t, "anna", { geolocation: { latitude: 38.7105, longitude: -9.1366 }, permissions: ["geolocation"] }), { p } = A;
await A.live();
const config = async () => (await get(t, "trip", "config")).data, tab = async (name) => { await A.toList(); await A.click("#adminBtn"); await A.click(`#at-${name}`); };
const val = (sel) => p.evaluate((s) => /** @type {any} */ (document.querySelector(s))?.value ?? "", sel);
/** Until this page has the settings as they are on the server. */
const setConfig = async (body) => { const r = must(await t.api(t.owner, "PATCH", "doc/trip/config", body)); if (!await A.heard("trip", "config", r.version)) throw new Error("the settings didn't arrive"); };

// --- categories and filters ---
await setConfig({ fields: [{ key: "km", label: "Distance", type: "number", unit: "km" }, { key: "x2", label: "Price", type: "number" }], filters: [{ key: "short", emoji: "⏱️", label: "Short", field: { key: "km", max: 10 } }] });
must(await t.api(t.owner, "PATCH", "doc/places/tasca", { extra: { x2: 12 } }));
await tab("cats"); await A.has(".filtrow input");
const words = '.filtrow:not(.fieldrow) input[aria-label="Keywords"]', max = ".rulerow label:last-of-type input";
await p.locator(words).focus(); await p.keyboard.type("hot chocolate, xmas");
ok("a filter's keywords can be typed, with spaces and commas", await val(words) === "hot chocolate, xmas", await val(words));
await p.fill(max, "5");
await A.clickText(".savebar button", /Undo my edits/);
ok("Undo my edits puts back what is saved, also the numbers of a filter", await A.until((s) => /** @type {any} */ (document.querySelector(s))?.value === "10", max, 4000) && await val(words) === "", await val(max));
await p.locator(words).focus(); await p.keyboard.type("hot chocolate, xmas"); await p.fill(max, "7,5"); await A.click("#catSave");
await until(async () => (await config()).filters?.[0]?.field?.max === 7.5);
ok("…and they are saved", JSON.stringify((await config()).filters[0].tags) === '["hot chocolate","xmas"]' && (await config()).filters[0].field.max === 7.5, JSON.stringify((await config()).filters[0]));
// a field that is removed, and a new one
await A.until(() => /** @type {any} */ (document.querySelector("#catSave")).disabled);
await p.locator(".fieldrow").nth(1).locator("button.danger").click(); await A.click("#catSave"); await until(async () => (await config()).fields.length === 1);
await A.until(() => /** @type {any} */ (document.querySelector("#catSave")).disabled);
await A.click("#fieldAdd"); await p.locator(".fieldrow").nth(1).locator("input").first().fill("Dogs welcome"); await p.locator(".fieldrow").nth(1).locator("select").first().selectOption("yesno");
await A.click("#catSave"); await until(async () => (await config()).fields.length === 2);
await A.toList(); await A.openPlace("tasca");
ok("a new field doesn't show the values of one that was removed", !(await A.text("#scroll")).includes("Dogs welcome"), JSON.stringify([(await config()).fields[1], (await get(t, "places", "tasca")).data.extra]));
// the same with a category and a sub-category
await tab("cats"); await A.click("#catAdd"); await p.locator(".catbody label input").first().fill("Boats"); await A.clickText(".catbody .btn", /Sub-category/); await p.locator(".catbody .subrow input").last().fill("Sail");
await A.click("#catSave"); const boats = await until(async () => Object.entries((await config()).categories || {}).find(([, c]) => c.name === "Boats"));
must(await t.api(t.owner, "PATCH", "doc/places/sample-3", { cat: boats[0], sub: boats[1].subs[0][0] }));
await A.has("#catSave"); await A.until(() => /** @type {any} */ (document.querySelector("#catSave")).disabled);
await p.locator(".catbody .row button.danger").last().click(); await A.click("#catSave"); await until(async () => !(await config()).categories[boats[0]]);
await A.until(() => /** @type {any} */ (document.querySelector("#catSave")).disabled);
await A.click("#catAdd"); await p.locator(".catbody label input").first().fill("Caves"); await A.clickText(".catbody .btn", /Sub-category/); await p.locator(".catbody .subrow input").last().fill("Deep"); await A.click("#catSave");
const caves = await until(async () => Object.entries((await config()).categories || {}).find(([, c]) => c.name === "Caves"));
ok("a new category doesn't take the places of one that was removed", caves[0] !== boats[0] && caves[1].subs[0][0] !== boats[1].subs[0][0], JSON.stringify([boats, caves]));

// --- a sub-category that is removed while its list is open ---
await A.toList(); const B = await open(t, "ben"); await B.live();
await B.clickText("#chips .chip", /^Sights/); await B.click('#subchips [data-sub="landmarks"]'); await B.says("#listTitle", "Landmarks");
const cats = (await config()).categories;
const r = must(await t.api(t.owner, "PATCH", "doc/trip/config", { categories: { ...cats, sight: { ...cats.sight, subs: [] } } })); await B.heard("trip", "config", r.version);
must(await t.api(t.owner, "PUT", "doc/places/plain-sight", { name: "Plain sight", cat: "sight", lat: 38.7111, lng: -9.1391 }));
ok("the list then shows the whole category, not a part that nothing on the screen names", await B.has('[data-id="plain-sight"]', 4000), await B.text("#listTitle"));

// --- languages ---
await tab("langs"); await A.has(".langs select");
await p.locator(".langs input[type=checkbox]").uncheck(); await A.has(".srow input"); const first = ".langs .srow input", from = await val(".langs select");
const other = await p.evaluate(() => [.../** @type {any} */ (document.querySelector(".langs select")).options].map((o) => o.value).find((v) => v !== /** @type {any} */ (document.querySelector(".langs select")).value));
await p.fill(first, "My translation");
await p.locator(".langs select").selectOption(other);
ok("choosing another language asks before what was typed is lost", await A.has(".pdialog", 4000));
await A.clickText(".pdialog button", /Stay here/);
ok("…and staying keeps the language and the text", await A.gone(".pdialog") && await val(".langs select") === from && await val(first) === "My translation", `${await val(".langs select")} ${await val(first)}`);
await A.clickText(".langs button", /Add language/);
ok("…and so does Add language", await A.has(".pdialog", 4000));
await A.click("#leaveUnsaved"); ok("…which then opens", await A.says(".langs", "Add a language"));

// --- the history: older rows while something new comes in ---
await A.toList(); await tab("history"); await A.until(() => document.querySelectorAll(".arow").length >= 5);
for (let i = 0; i < 110; i++) must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { hours: `v${i}` }));
await A.toList(); await tab("history"); await A.until(() => document.querySelectorAll(".arow").length === 100);
let go = () => {}; const held = new Promise((x) => { go = () => x(null); });
await p.route(/activity\?.*before=/, async (x) => { const a = await x.fetch(); await held; await x.fulfill({ response: a }); });
await A.clickText(".activity .btn", /^Older$/); await sleep(300);
must(await t.api(t.owner, "PATCH", "doc/places/sample-9", { hours: "the newest" })); await A.says(".arow", "the newest");
go();
ok("older rows still come when something new arrives meanwhile", await A.until(() => document.querySelectorAll(".arow").length > 101, undefined, 5000), String(await A.count(".arow")));
ok("…each once", await p.evaluate(() => { const x = [...document.querySelectorAll(".arow li")].map((e) => e.textContent).filter((y) => /hours/.test(y)); return new Set(x).size === x.length; }));
await p.unroute(/activity\?.*before=/);
await Promise.all(Array.from({ length: 130 }, (_, i) => t.api(t.owner, "PATCH", "doc/places/sample-10", { hours: `burst ${i}` })));
await A.says(".arow", "burst"); await sleep(1500);
for (let i = 0; i < 2; i++) { const n = await A.count(".arow"); await A.clickText(".activity .btn", /^Older$/); await A.until((n) => document.querySelectorAll(".arow").length > n, n); }
ok("after very many changes at once, no row between the new ones and the old ones is missing", await p.evaluate(() => new Set([...document.querySelectorAll(".arow li")].map((e) => (e.textContent || "").match(/→ (burst \d+)$/)?.[1]).filter(Boolean)).size) === 130, String(await p.evaluate(() => new Set([...document.querySelectorAll(".arow li")].map((e) => (e.textContent || "").match(/→ (burst \d+)$/)?.[1]).filter(Boolean)).size)));

// --- "Meet here": the phone's position arrives after a point was chosen on the map ---
await p.evaluate(() => { const g = navigator.geolocation; g.getCurrentPosition = (yes) => { /** @type {any} */ (window).__late = () => yes(/** @type {any} */ ({ coords: { latitude: 1.5, longitude: 2.5, accuracy: 5 } })); }; });
await A.toList(); await A.click("#meetBtn"); await A.click("#meetGps"); await A.click("#meetPick"); await sleep(600);
await p.evaluate(() => { const c = /** @type {any} */ (window).__map; c.fire("click", { latlng: { lat: 38.7201, lng: -9.1401 }, containerPoint: { x: 5, y: 5 } }); });
await A.until(() => !/** @type {any} */ (document.querySelector("#meetShare")).disabled);
await p.evaluate(() => /** @type {any} */ (window).__late()); await sleep(200);
await A.click("#meetShare");
const mine = await until(async () => (await get(t, "meet", "anna"))?.data);
ok("the point chosen on the map is shared, not a position that came later", Math.abs(mine.lat - 38.7201) < 1e-3, JSON.stringify(mine));
await A.click(".meetbar .meetrow"); await A.has(".meet-open");
await p.locator(".meet-open .danger").dblclick();
await A.gone(".meet-open"); await sleep(800);
ok("Remove pressed twice says no error", !(await A.toasts()).some((x) => x.includes("didn’t work")), (await A.toasts()).join(" | "));

// --- an archived trip ---
must(await t.api(t.owner, "PUT", "doc/places/hut", { name: "Hut", cat: "stay", stayType: "hut", lat: 38.71, lng: -9.14, from: "2027-04-10", to: "2027-04-12" }));
await tab("trip"); await A.has("#tripSettings"); await p.locator("#tripSettings input[type=date]").first().fill("2027-04-11"); await A.click("#tripSettings button.primary"); await A.has("#shiftStays");
const host = await freshHost(); must(await host.call("PATCH", `/api/trips/${t.id}`, { status: "archived" }));
await sleep(1500);
await A.clickText("#shiftStays button", /Move them/); await sleep(500);
ok("nothing is said to be moved when the trip can't be changed any more", !(await A.toasts()).includes("Moved"), (await A.toasts()).join(" | "));
await done();
