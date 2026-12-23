// Admin (owners only): its tabs, deleting places and bringing them back, settings, stats, languages, a second owner,
// devices signed out for being idle, and signing everyone out.   test/local.sh admin
import { confirm } from "./api/helpers.mjs";
import { BASE, addPerson, checkedAgo, device, docs, done, get, invite, isOut, must, ok, open, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip(), A = await open(t), B = await open(t, "ben", { model: "iPhone 15" });
const config = async () => (await get(t, "trip", "config")).data, tab = (name) => A.click(`#at-${name}`);
ok("only the owner has the admin button", await A.count("#adminBtn") === 1 && !await B.count("#adminBtn"));
await A.click("#adminBtn");
for (const [name, sel] of [["online", ".devs li"], ["history", ".arow"], ["trip", "#tripSettings"], ["cats", ".catrow"], ["people", ".prow"]]) {
  await tab(name);
  ok(`the tab "${name}" shows its content`, await A.has(sel));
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
await A.clickText(".arow button", /Bring back|Restore|Undo/);
ok("the owner brings it back from the history", await until(async () => !!await get(t, "places", "sample-1")) && await B.has('[data-id="sample-1"]'));

// settings: the form and the raw ones; bad values are refused with the reason
await tab("trip"); await A.has("#tripSettings");
await A.p.fill("#tripSettings input", "Renamed trip"); await A.click("#tripSettings button.primary");
ok("the owner renames the trip", await until(async () => (await config()).title === "Renamed trip") && await B.until(() => document.title === "Renamed trip"));
const area = JSON.stringify((await config()).bounds);
ok("…and the other settings stay", area === JSON.stringify([[38.65, -9.25], [38.80, -9.05]]));
await A.p.evaluate(() => { /** @type {any} */ (document.querySelector(".advanced")).open = true; });
await A.p.fill("#cfgJson", JSON.stringify({ ...await config(), units: "miles" }));
await A.click(".advanced button");
ok("a bad setting is refused, and says why", await A.until(() => [...document.querySelectorAll(".admin .warn")].some((x) => /units/.test(x.textContent))), await A.text(".admin .warn"));
ok("an editor can't change settings", (await B.api("PATCH", "doc/trip/config", { title: "Hacked" })).status === 403);

// stats and languages
await tab("stats");
ok("the Stats tab shows numbers", await A.until(() => document.querySelectorAll(".stats .cards div").length >= 5));
const stats = await A.api("GET", "stats");
ok("stats: places, people, days, space", stats.body.places.total === (await docs(t)).filter((d) => d.col === "places" && !d.deleted && d.data.cat !== "stay").length && stats.body.people.length === 3 && stats.body.days.length > 0 && stats.body.photos === 40 && stats.body.bytes > 100_000 && (await B.api("GET", "stats")).status === 403, JSON.stringify(stats.body.places));
await tab("langs"); await A.clickText(".langs button", /Add language/);
await A.p.locator(".langs input").nth(0).fill("de"); await A.p.locator(".langs input").nth(1).fill("Deutsch"); await A.click(".langs button.primary");
ok("the owner adds a language", await until(async () => (await get(t, "i18n", "de"))?.data.name === "Deutsch"));
ok("…and gets the list of texts to translate", await A.until(() => document.querySelectorAll(".langs .srow").length > 10));
await A.p.fill(".langs input[type=search]", "Places"); await A.until(() => document.querySelector(".langs .srow .en")?.textContent === "Places");
await A.p.locator(".langs .srow input").first().fill("Orte"); await A.click(".langs > button.primary");
ok("a translated text is saved", await until(async () => (await get(t, "i18n", "de")).data.strings.Places === "Orte"));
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
