// Settings (owners only): its rows and their screens, deleting places and bringing them back, settings, stats, languages, a second owner,
// devices signed out for being idle, and signing everyone out.   test/local.sh admin
import { confirm } from "./api/helpers.mjs";
import { BASE, addPerson, checkedAgo, device, docs, done, get, invite, isOut, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip(), A = await open(t), B = await open(t, "ben", { model: "iPhone 15" });
const config = async () => (await get(t, "trip", "config")).data, tab = async (name) => { await A.has(".admin"); if (!await A.count("#at-trip")) await A.click("#back"); await A.click(`#at-${name}`); };
ok("only the owner has the admin button", await A.count("#adminBtn") === 1 && !await B.count("#adminBtn"));
await A.click("#adminBtn");
for (const [name, sel] of [["online", ".devs li"], ["history", ".arow"], ["trip", "#tripSettings"], ["cats", ".catrow"], ["people", ".prow"]]) {
  await tab(name);
  ok(`the row "${name}" opens its screen`, await A.has(sel));
}
await tab("online");
ok("the devices of everyone are there, and who is online", await A.until(() => { const l = [...document.querySelectorAll(".devs li")]; return l.some((x) => /Ben/.test(x.textContent) && /iPhone/.test(x.textContent) && x.querySelector(".dot.on")); }), (await A.texts(".devs li")).join(" | ").slice(0, 200));

// deleting: owners only, and it can be brought back
ok("an editor can't delete a place, nor undo a delete", (await B.api("DELETE", "doc/places/sample-1")).status === 403);
await A.toList(); await A.openPlace("sample-1");
await A.click("#del"); await A.click("#delYes");
ok("an owner deletes a place from its page", await until(async () => !await get(t, "places", "sample-1")) && await B.gone('[data-id="sample-1"]'));
const entry = must(await t.api(t.owner, "GET", "activity?kind=deleted&limit=5")).find((e) => e.action === "delete" && e.doc_id === "sample-1");
ok("the history has it", !!entry);
ok("an editor can't bring it back", (await B.api("POST", "restore", { entry: entry.id })).status === 403 && (await B.api("PUT", "doc/places/sample-1", { name: "Again" })).status === 403);
await A.toList(); await A.click("#adminBtn"); await tab("history");
await A.clickText(".arow button", /Bring it back/);
ok("the owner brings it back from the history", await until(async () => !!await get(t, "places", "sample-1")) && await B.has('[data-id="sample-1"]'));

// settings: the form and the raw ones; bad values are refused with the reason
await tab("trip"); await A.has("#tripSettings");
await A.p.fill("#tripSettings input", "Renamed trip"); await A.click("#tripSettings button.primary");
ok("the owner renames the trip", await until(async () => (await config()).title === "Renamed trip") && await B.until(() => document.title === "Renamed trip"));
const area = JSON.stringify((await config()).bounds);
ok("…and the other settings stay", area === JSON.stringify([[38.65, -9.25], [38.80, -9.05]]), area);
await tab("raw"); await A.has("#cfgJson");
await A.p.fill("#cfgJson", JSON.stringify({ ...await config(), units: "miles" }));
await A.click("#cfgJson ~ .row .primary");
ok("a bad setting is refused, and says why", await A.until(() => [...document.querySelectorAll(".admin .warn")].some((x) => /units/.test(x.textContent))), await A.text(".admin .warn"));
ok("an editor can't change settings", (await B.api("PATCH", "doc/trip/config", { title: "Hacked" })).status === 403);

// two people change the same setting at once: nothing is overwritten unseen
await tab("trip"); await A.has("#tripSettings"); await A.p.fill("#tripSettings input", "Mine");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { units: "mi" }));
await A.click("#tripSettings button.primary");
ok("someone else's change of another setting is no conflict", await until(async () => { const c = await config(); return c.title === "Mine" && c.units === "mi"; }));
await A.p.fill("#tripSettings input", "Mine again");
must(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Theirs" }));
await A.click("#tripSettings button.primary");
ok("the same setting: both are shown, and nothing is saved", await A.says(".clash", "Theirs") && /Mine again/.test(await A.text(".clash")) && (await config()).title === "Theirs", await A.text(".clash"));
await A.clickText(".clash button", /Take theirs/);
ok("taking theirs fills the form with it", await A.gone(".clash") && await A.p.inputValue("#tripSettings input") === "Theirs");
await A.p.fill("#tripSettings input", "Mine at last"); must(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Theirs 2" }));
await A.click("#tripSettings button.primary"); await A.clickText(".clash button", /Save mine/);
ok("saving mine replaces it", await until(async () => (await config()).title === "Mine at last") && await A.gone(".clash"));

// another start: the stays can move along
must(await t.api(t.owner, "PUT", "doc/places/hut", { name: "Hut", cat: "stay", stayType: "hut", lat: 38.71, lng: -9.14, from: "2027-04-10", to: "2027-04-12" })); await sleep(1500); // until this phone has it
await A.p.locator("#tripSettings input[type=date]").first().fill("2027-04-12"); await A.p.locator("#tripSettings input[type=date]").last().fill("2027-04-17");
await A.click("#tripSettings button.primary"); await A.has("#shiftStays"); await A.clickText("#shiftStays button", /Move them/);
ok("moving the trip's dates moves the stays when asked", await until(async () => { const d = (await get(t, "places", "hut")).data; return d.from === "2027-04-12" && d.to === "2027-04-14"; }), JSON.stringify((await get(t, "places", "hut")).data));

// the map area: places outside are named before anything is saved
must(await t.api(t.owner, "PUT", "doc/places/far", { name: "Far tower", cat: "sight", lat: 38.79, lng: -9.24 }));
await A.ctx.route((u) => u.hostname === "photon.komoot.io", (r) => r.fulfill({ headers: { "access-control-allow-origin": "*" }, contentType: "application/json", body: JSON.stringify({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "Point", coordinates: [-9.0, 39.2] }, properties: { type: "city", name: "Vila Nova", country: "Portugal", extent: [-9.05, 39.25, -8.95, 39.15] } }] }) }));
await tab("area"); await A.clickText("#areaForm button", /another place/); await A.p.fill(".destq", "Vila Nova"); await A.p.keyboard.press("Enter"); await A.clickText(".destlist button", /Vila Nova/);
ok("moving the map away from the places warns before saving", await A.says("#areaOutside", "outside this area") && JSON.stringify((await config()).bounds) === area, await A.text("#areaOutside"));
await A.clickText("#areaOutside button", /bigger/); ok("…and one press makes the area hold them", await A.gone("#areaOutside"));
await A.click("#areaSave"); ok("the new area is saved", await until(async () => (await config()).bounds[1][0] > 39.2 && (await config()).bounds[0][0] < 38.7), JSON.stringify((await config()).bounds));

// stats and languages
await tab("stats");
ok("the numbers screen shows numbers", await A.until(() => document.querySelectorAll(".stats .cards div").length >= 5));
const stats = await A.api("GET", "stats");
ok("stats: places, people, days, space", stats.body.places.total === (await docs(t)).filter((d) => d.col === "places" && !d.deleted && d.data.cat !== "stay").length && stats.body.people.length === 3 && stats.body.days.length > 0 && stats.body.photos === 40 && stats.body.bytes > 100_000 && (await B.api("GET", "stats")).status === 403, JSON.stringify(stats.body.places));
await tab("langs"); await A.clickText(".langs button", /Add language/);
await A.p.locator(".langs input").nth(0).fill("de"); await A.p.locator(".langs input").nth(1).fill("Deutsch"); await A.click(".langs button.primary");
ok("the owner adds a language", await until(async () => (await get(t, "i18n", "de"))?.data.name === "Deutsch"));
ok("…and gets the list of texts to translate", await A.until(() => document.querySelectorAll(".langs .srow").length > 10));
await A.p.fill(".langs input[type=search]", "Places");
await A.p.locator(".langs .srow").filter({ has: A.p.locator(".en", { hasText: /^Places$/ }) }).locator("input").fill("Orte"); await A.click(".langs > button.primary");
ok("a translated text is saved", await until(async () => (await t.api(t.owner, "GET", "admin/strings?lang=de")).body.strings.Places === "Orte"));
ok("editors can't change translations", (await B.api("POST", "admin/strings", { lang: "de", strings: { Places: "x" } })).status === 403);

// a connector does only what the owner allows
const bot = await addPerson(t, "Helper", "assistant");
const mcp = async (name, args = {}) => { const r = await fetch(`${BASE}/mcp`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${bot.token}` }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) }); const j = await r.json(); return { bad: !!(j.error || j.result?.isError), text: j.result?.content?.[0]?.text || JSON.stringify(j) }; };
ok("an assistant adds a place, and every phone gets it", !(await mcp("create_place", { id: "bot-place", place: { name: "Found by the helper", cat: "food", lat: 38.712, lng: -9.14 } })).bad && await B.has('[data-id="bot-place"]'));
ok("…but deletes nothing and changes no settings until the owner allows it", (await mcp("delete_place", { id: "bot-place" })).bad && (await mcp("update_trip_config", { title: "Bot" })).bad);
await A.api("PATCH", "doc/trip/config", { assistant: { delete: true } });
ok("…then it may, and only that", !(await mcp("delete_place", { id: "bot-place" })).bad && (await mcp("update_trip_config", { title: "Bot" })).bad);

// devices unused for longer than idleDays are signed out (off unless the owner sets it)
ok("idleDays is a checked setting", (await A.api("PATCH", "doc/trip/config", { idleDays: -1 })).status === 400 && !(await config()).idleDays);

// signing everyone out asks for the passkey again
checkedAgo(t, 6 * 60_000);
ok("signing everyone out: owners only, and only with a fresh passkey", (await B.api("POST", "admin/lockdown", {})).status === 403 && (await t.api(t.owner, "POST", "admin/lockdown", {})).body.error === "passkey_needed");
const link = await invite(t, "mia");
must(await confirm(t.owner, `/t/${t.id}/api`, t.owner.key));
must(await t.api(t.owner, "POST", "admin/lockdown", {}));
ok("everyone else is out at once", await isOut(B, 15_000) && await isOut(A, 15_000) && (await B.api("GET", "docs")).status === 401);
ok("the device that did it stays signed in", (await t.api(t.owner, "GET", "docs")).status === 200);
ok("waiting invitations have ended", (await (await device()).p.goto(link)).status() === 404);
ok("the history shows it", must(await t.api(t.owner, "GET", "activity?kind=access&limit=5")).some((e) => e.action === "lockdown"));
await done();
