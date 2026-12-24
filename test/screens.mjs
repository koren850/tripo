// The screens as a machine of states: nothing typed goes without a word, answers that come too late change nothing, the
// phone's Back closes what lies on top, and a link to a place opens it over whatever is open. (The same rules on random
// paths, without a browser: test/unit/screens.test.mjs.)   test/local.sh screens
import { BASE, checkedAgo, done, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip(), PHONE = { viewport: { width: 390, height: 844 } }, DESK = { model: "Desktop Chrome", viewport: { width: 1280, height: 800 } };
const page = `/${t.slug}/`, there = (d) => new URL(d.p.url()).pathname === page;
const HERE = { geolocation: { latitude: 38.7105, longitude: -9.1366 }, permissions: ["geolocation"] };
const list = (d) => d.gone("#back");
/** Only when a check has failed and the trip was left: open it again, for the checks after it. */
const again = async (d) => { if (!there(d)) { await d.p.goto(BASE + page); await d.loaded(); await d.live(); } };
/** The phone's own Back. */
const phoneBack = async (d) => { await d.p.goBack().catch(() => {}); await sleep(250); };
const brief = async (d) => { await d.click("#tripBtn2"); await d.click("#briefEdit"); await d.has("#bt"); await d.p.fill("#bt", "Bring the red umbrella"); };
const typedBrief = (d) => d.p.evaluate(() => /** @type {any} */ (document.querySelector("#bt"))?.value || "");

/* ---------- 1. On a phone ---------- */
const A = await open(t, "anna", { ...PHONE, ...HERE });
await A.live(); await A.click("#hintx").catch(() => {});

// The trip info is a long text: leaving it asks, whichever way.
await brief(A); await phoneBack(A);
ok("the phone's Back asks before an edit of the trip info is lost", there(A) && await A.says(".pdialog", "Leave without saving?", 3000) && await typedBrief(A) === "Bring the red umbrella", await A.text("#sheethead"));
await phoneBack(A);
ok("…Back again closes the question, and the text is still there", there(A) && await A.gone(".pdialog", 3000) && await typedBrief(A) === "Bring the red umbrella", await A.text("#sheethead"));
await again(A); if (!await A.count("#bt")) { await A.toList(); await brief(A); }
await A.back(); await A.has("#leaveUnsaved", 3000); if (await A.count("#leaveUnsaved")) await A.click("#leaveUnsaved");
ok("…and it can be left", await list(A));
await A.click("#tripBtn2"); await A.click("#briefEdit"); await A.has("#bt"); await A.back(); await sleep(200);
ok("an untouched one closes at once", !await A.count(".pdialog") && await list(A));

// Meet here: choosing on the map.
await A.click("#meetBtn"); await A.p.fill("#meetNote", "by the fountain"); await A.click("#meetPick"); await A.has("#pickHint");
await phoneBack(A);
ok("Back while choosing a meeting point ends the choosing, and the note stays", await A.gone("#pickHint") && await A.p.evaluate(() => /** @type {any} */ (document.querySelector("#meetNote"))?.value) === "by the fountain", await A.text("#sheethead"));
if (!await A.count("#meetNote")) { await A.toList(); await A.click("#meetBtn"); await A.p.fill("#meetNote", "by the fountain"); }
await phoneBack(A);
ok("…and leaving the screen with a note asks", await A.says(".pdialog", "Leave without saving?", 3000));
if (await A.count("#leaveUnsaved")) await A.click("#leaveUnsaved"); await A.toList();
await A.click("#meetBtn"); await A.click("#meetPick"); await A.has("#pickHint"); await A.clickText("#chips .chip", /^Food/); await list(A);
ok("a category chosen meanwhile ends the choosing too", await A.gone("#pickHint", 3000));
await A.p.evaluate(() => { /** @type {any} */ (window).__map.fire("click", { latlng: { lat: 38.9, lng: -9.5 }, containerPoint: { x: 3, y: 300 } }); }); await sleep(200); await A.clickText("#chips .chip", /^All/);

// The position comes after the person has chosen a point themselves.
await A.p.evaluate(() => { const g = navigator.geolocation; Object.defineProperty(g, "getCurrentPosition", { value: (yes) => { /** @type {any} */ (window).__late = () => yes({ coords: { latitude: 38.7, longitude: -9.2, accuracy: 9 } }); } }); });
let sent = null; A.p.on("request", (r) => { if (r.method() === "POST" && /\/api\/meet$/.test(r.url())) sent = r.postDataJSON(); });
const chosen = { lat: 38.7123, lng: -9.1345 };
await A.click("#meetBtn"); await A.click("#meetGps"); await A.click("#meetPick"); await A.has("#pickHint");
await A.p.evaluate((ll) => { /** @type {any} */ (window).__map.fire("click", { latlng: ll, containerPoint: { x: 200, y: 200 } }); }, chosen); await A.says(".meet", "Point set");
await A.p.evaluate(() => /** @type {any} */ (window).__late()); await sleep(200); await A.click("#meetShare"); await until(() => sent);
ok("a position that comes late doesn't replace the point chosen on the map", sent?.lat === chosen.lat && sent?.lng === chosen.lng, JSON.stringify(sent));
await A.has(".meetbar"); await A.toasted("Shared with everyone");

// Shared, but the answer comes when another form is open.
const held = []; await A.p.route("**/api/meet", async (r) => { if (r.request().method() === "POST") await new Promise((go) => held.push(go)); await r.continue(); });
await A.click("#meetBtn"); await A.click("#meetPick"); await A.has("#pickHint"); await A.p.evaluate((ll) => { /** @type {any} */ (window).__map.fire("click", { latlng: ll, containerPoint: { x: 200, y: 200 } }); }, chosen); await A.says(".meet", "Point set");
await A.click("#meetShare"); await until(() => held.length); await A.back(); await list(A); await A.click("#addBtn"); await A.has("#f-name"); await A.p.fill("#f-name", "Half a name");
for (const go of held) go(); await A.toasted("Shared with everyone");
ok("“Shared” doesn't close the form that was opened meanwhile", await A.count("#f-name") === 1 && await A.p.inputValue("#f-name") === "Half a name");
await A.p.unroute("**/api/meet"); if (await A.count("#f-name")) { await A.click("#f-discard"); await A.click("#f-discard2"); } await list(A);

// The meeting point that is open goes.
await A.click(".meetbar .meetrow"); await A.has(".meet-open"); must(await t.api(t.owner, "DELETE", "meet?id=anna"));
ok("a meeting point that is taken away while it is open: it says so, and the heading fits what is shown", await A.toasted("isn’t on this map any more", 5000) && await A.says("#sheethead h2", "Share where to meet"), await A.text("#sheethead"));
await A.toList();

// What lies over everything closes first.
await A.p.route("**/api/doc/places/tasca", (r) => (r.request().method() === "PATCH" ? r.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "invalid_field", message: "No." }) }) : r.continue()));
await A.openPlace("tasca"); await A.clickText(".actbar button", /done/i); await A.has("#notSaved"); await A.toList(); await sleep(300);
await A.click("#notSaved"); await A.has("#notSavedList"); await phoneBack(A);
ok("Back closes the list of what was not saved, and stays in the trip", there(A) && await A.gone("#notSavedList", 3000) && await A.has("#scroll .card", 3000), A.p.url());
await again(A);
await A.openPlace("pastelaria"); await A.click("#notSaved"); await A.has("#notSavedList"); await phoneBack(A);
ok("…over a place: the place stays open", there(A) && await A.gone("#notSavedList", 3000) && await A.count(".dtitle") === 1);
await again(A); await A.toList(); if (await A.count("#notSavedList")) await A.clickText("#notSavedList button", /Close/);
await A.click("#notSaved"); await A.clickText("#notSavedList button", /Discard/); await A.gone("#notSaved"); await A.p.unroute("**/api/doc/places/tasca"); await A.toList(); await sleep(300);
if (await A.p.getAttribute("#handle", "aria-label") !== "Panel half open: make it full") await A.click("#handle"); // (a full drawer covers the button)
await sleep(300); await A.click("#offBtn"); await A.has("#offPanel"); await phoneBack(A);
ok("Back closes the panel of the offline map", there(A) && await A.gone("#offPanel", 3000), A.p.url());
await again(A); if (await A.count("#offPanel")) await A.click("#offBtn");

// A link to a place, opened in the page that is open already (only the part after # changes).
const follow = (d, hash) => d.p.evaluate((h) => { const a = document.createElement("a"); a.href = h; document.body.append(a); a.click(); a.remove(); }, hash);
await A.openPlace("tasca"); await follow(A, "#place/pastelaria");
ok("a link opens its place over another one", await A.says(".dtitle", "Pastelaria", 5000) && new URL(A.p.url()).hash === "", `${await A.text(".dtitle")} ${A.p.url()}`);
await sleep(300); await phoneBack(A); ok("…and Back leads to the list", there(A) && await list(A));
await sleep(600); await A.click("#addBtn"); await A.has("#f-name"); await A.p.fill("#f-name", "Half a name"); await follow(A, "#place/pastelaria"); await sleep(600);
ok("a form that is open comes first", await A.count("#f-name") === 1 && await A.p.inputValue("#f-name") === "Half a name", await A.text("#sheethead"));
if (await A.count("#f-name")) { await A.click("#f-discard"); await A.click("#f-discard2"); }
ok("…and then the place", await A.says(".dtitle", "Pastelaria", 5000));
await A.toList(); await sleep(600); await follow(A, "#place/no-such-place");
ok("a link to a place that is gone says so", await A.toasted("isn’t on this map any more", 5000) && await list(A));

// A photo that is still on its way when the form is left.
const photos = []; await A.p.route("**/api/upload", async (r) => { await new Promise((go) => photos.push(go)); await r.continue(); });
await A.openPlace("sample-3"); await A.click("#edit"); await A.has("#f"); await A.p.setInputFiles("#f-photo-row input[type=file]", "test/fixtures/photo-s.jpg"); await until(() => photos.length);
const main = await A.p.evaluate(() => document.querySelector("#f-photo")?.textContent);
await A.back(); await A.has(".dtitle"); for (const go of photos) go();
ok("a photo that arrives after its form was left is kept as a draft, and it says so", main === "Uploading…" && await A.toasted("Kept as a draft", 8000));
await A.p.unroute("**/api/upload"); await A.click("#edit"); await A.has("#f"); 
ok("…the form has it", await A.has("#f-draft", 3000) && await A.has("#f-discard", 3000));
if (await A.count("#f-discard")) { await A.click("#f-discard"); await A.click("#f-discard2"); } await A.toList();

// The place goes while its form is open.
const shortLived = async (id) => {
  must(await t.api(t.owner, "PUT", `doc/places/${id}`, { name: "Short lived", cat: "food", lat: 38.711, lng: -9.137 })); await A.has(`[data-id="${id}"]`);
  await A.openPlace(id); await A.click("#edit"); await A.has("#f-name"); await A.p.fill("#f-notes", "Long words about it");
  must(await t.api(t.owner, "DELETE", `doc/places/${id}`)); await until(() => A.news.some((m) => m.deleted && m.id === id));
};
await shortLived("short-lived");
ok("a place deleted elsewhere leaves its open form alone", await sleep(300).then(() => A.p.inputValue("#f-notes")) === "Long words about it");
await A.click('#f button[type="submit"]'); await A.has("#notSaved"); await A.click("#notSaved");
ok("…and saving it keeps the text under “Not saved”", await A.says("#notSavedList", "Long words about it"));
await A.clickText("#notSavedList button", /Discard/); await A.gone("#notSaved"); await A.toList();
await shortLived("shorter"); await A.back();
ok("…and leaving it doesn't promise a draft that can't be opened", await A.toasted("was deleted on another phone", 5000)); await A.toList();

// Deleted here, and taken back while another form is open.
await A.openPlace("sample-5"); await A.click("#edit"); await A.click("#f-del"); await A.click("#f-del2"); await A.has("#undoBtn"); ok("deleted from its form: back to the list", await list(A));
await A.click("#addBtn"); await A.has("#f-name"); await A.p.fill("#f-name", "Half a name"); await A.click("#undoBtn"); await A.toasted("is back");
ok("Undo brings it back and leaves the form that is open alone", await A.count("#f-name") === 1 && await A.p.inputValue("#f-name") === "Half a name");
await A.click("#f-discard"); await A.click("#f-discard2"); await list(A); ok("…and it is in the list", await A.has('[data-id="sample-5"]'));

// The phone is turned.
await A.click("#addBtn"); await A.has("#f-name"); await A.p.fill("#f-name", "Turned around"); await A.click("#f-pick"); await A.has(".crosshair");
await A.p.setViewportSize({ width: 844, height: 390 }); await sleep(400);
ok("turned while choosing a point: still choosing", await A.count(".crosshair") === 1 && await A.p.evaluate(() => { const r = document.querySelector("#pinHere").getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }));
await A.click("#pinHere"); await A.gone(".crosshair");
ok("…the point is there, and the name", await A.has(".spot.set") && await A.p.inputValue("#f-name") === "Turned around");
await A.p.setViewportSize({ width: 1000, height: 700 }); await sleep(400); await A.p.setViewportSize({ width: 390, height: 844 });
ok("wide and back: the form fills the screen, with what was typed", await A.until(() => document.querySelector("#sheet").getBoundingClientRect().top < 130) && await A.p.inputValue("#f-name") === "Turned around");
await phoneBack(A); ok("Back leaves the form, and says that it is kept", await list(A) && await A.toasted("Kept as a draft"));
await A.click("#addBtn"); ok("…as it is", await A.has("#f-draft") && await A.p.inputValue("#f-name") === "Turned around");
await A.click("#f-discard"); await A.click("#f-discard2"); await list(A);

/* What one answer or question does to the next screen. */
const tap = (/** @type {any} */ ll) => A.p.evaluate((x) => { /** @type {any} */ (window).__map.fire("click", { latlng: x, containerPoint: { x: 200, y: 200 } }); }, ll);
// The same answer when the form is open again, with another note.
const slow = []; await A.p.route("**/api/meet", async (r) => { if (r.request().method() === "POST") await new Promise((go) => slow.push(go)); await r.continue(); });
await A.click("#meetBtn"); await A.click("#meetPick"); await A.has("#pickHint"); await tap(chosen); await A.says(".meet", "Point set");
await A.click("#meetShare"); await until(() => slow.length); await A.back(); await list(A); await A.click("#meetBtn"); await A.p.fill("#meetNote", "the next one");
for (const go of slow) go(); await A.toasted("Shared with everyone"); await sleep(200);
ok("“Shared” doesn't close the same form, opened again, with its new note", await A.p.evaluate(() => /** @type {any} */ (document.querySelector("#meetNote"))?.value) === "the next one", await A.text("#sheethead"));
await A.p.unroute("**/api/meet"); await A.toList(); if (await A.count("#leaveUnsaved")) await A.click("#leaveUnsaved"); await list(A);

// "Where I am now" while the map waits for a tap: one way at a time.
await A.click("#meetBtn"); await A.click("#meetPick"); await A.has("#pickHint"); await A.click("#meetGps");
ok("“Where I am now” ends the choosing on the map", await A.gone("#pickHint", 2000)); await A.toList(); await list(A);

// The question lies on top, also over choosing a point.
await A.click("#meetBtn"); await A.p.fill("#meetNote", "by the fountain"); await A.click("#meetPick"); await A.has("#pickHint"); await A.clickText("#chips .chip", /^Food/); await A.has("#leaveUnsaved"); await phoneBack(A);
ok("Back closes the question first, and the choosing goes on", !await A.count(".pdialog") && await A.count("#pickHint") === 1, `${await A.count(".pdialog")} ${await A.count("#pickHint")}`);
if (await A.count(".pdialog")) await A.clickText(".pdialog button", /Stay/); await A.toList(); if (!await A.count("#leaveUnsaved")) await A.toList(); if (await A.count("#leaveUnsaved")) await A.click("#leaveUnsaved"); await list(A);

// The passkey question lies on top too.
await checkedAgo(t, 6 * 60_000); await sleep(500); await A.click("#adminBtn"); await A.click("#at-import"); await A.click("#importToken"); await A.says(".pdialog", "Is it you?"); await phoneBack(A);
ok("Back closes the question for the passkey, and the screen under it stays", !await A.count(".pdialog") && await A.count("#importKey") === 1, await A.text("#sheethead"));
if (await A.count(".pdialog")) await A.clickText(".pdialog button", /Cancel/); await checkedAgo(t, 1000);

// A photo on its way, and the form opened again.
const kept = () => A.p.evaluate(() => { for (const v of Object.values(localStorage)) if (v.includes('"values"')) { const d = Object.entries(JSON.parse(v)).find(([k]) => k.endsWith("|sample-3")); if (d) return d[1].values; } return null; });
await A.toList(); await list(A);
const onWay = []; await A.p.route("**/api/upload", async (r) => { await new Promise((go) => onWay.push(go)); await r.continue(); });
const sendOne = async (notes = "") => { onWay.length = 0; await A.openPlace("sample-3"); await A.click("#edit"); await A.has("#f"); if (notes) await A.p.fill("#f-notes", notes); await A.p.setInputFiles("#f-photo-row input[type=file]", "test/fixtures/photo-s.jpg"); await until(() => onWay.length); await A.back(); await A.has(".dtitle"); };
const arrive = async () => { await A.gone("#toast"); await A.p.evaluate(() => { /** @type {any} */ (window).__toasts.length = 0; }); for (const go of onWay) go(); };
const before = must(await t.api(t.owner, "GET", "docs")).docs.find((d) => d.id === "sample-3").data.img;
await sendOne(); await A.click("#edit"); await A.has("#f"); await arrive();
ok("a photo that arrives when its form is open again goes into that form", await A.says("#f-photo", "Photo uploaded", 8000), await A.text("#f-photo"));
await A.p.fill("#f-notes", "typed after it"); await sleep(200);
ok("…and stays in the draft when more is typed", /^asset:/.test((await kept())?.img || "") && (await kept()).img !== before && (await kept())?.f.notes === "typed after it", JSON.stringify(await kept())?.slice(0, 200));
await A.click("#f-discard"); await A.click("#f-discard2"); await A.toList(); await list(A);
await sendOne("Words thrown away"); await A.click("#edit"); await A.has("#f-draft"); await A.click("#f-discard"); await A.click("#f-discard2"); await A.has(".dtitle"); await arrive(); await A.toasted("Kept as a draft", 8000);
const after = await kept();
ok("what was thrown away meanwhile doesn't come back with the photo", !!after && after.img !== before && after.f.notes !== "Words thrown away", JSON.stringify(after)?.slice(0, 200));
await A.toList(); await list(A);
await sendOne(); must(await t.api(t.owner, "DELETE", "doc/places/sample-3")); await until(() => A.news.some((m) => m.deleted && m.id === "sample-3")); await arrive();
ok("its place was deleted meanwhile: it says so, and promises no draft", await A.toasted("was deleted on another phone", 8000), JSON.stringify(await A.toasts()));
await A.p.unroute("**/api/upload"); await A.toList(); await list(A);

// An older version of the app didn't mark its first history entry; the page is loaded anew with a place open.
await sleep(600); await A.p.evaluate(() => history.replaceState(null, "")); await A.openPlace("tasca"); await sleep(300); await A.p.reload(); await A.loaded(90); await A.live(); await sleep(800);
await A.openPlace("tasca"); await A.has(".dtitle"); await sleep(300); await phoneBack(A);
ok("after an update with a place open, the first Back closes a screen", there(A) && await A.gone(".dtitle", 2000), A.p.url());
await again(A); await A.toList();
await A.ctx.close();

/* ---------- 2. With a wide screen the search, the filters and the map stay beside a form ---------- */
const W = await open(t, "anna", DESK), title = () => W.p.evaluate(() => /** @type {any} */ (document.querySelector("#tripSettings input"))?.value || "");
await W.live(); must(await t.api(t.owner, "POST", "meet", { lat: 38.712, lng: -9.14, hours: 1 })); await W.has(".meetpin");
const settings = async () => { if (await title() === "Half a title") return; await W.toList(); await W.click("#adminBtn"); await W.click("#at-trip"); await W.has("#tripSettings"); await W.p.locator("#tripSettings input").first().fill("Half a title"); };
for (const [what, go] of /** @type {[string, () => Promise<any>][]} */ ([
  ["the search", async () => { await W.click("#sOpen"); await W.p.locator("#tq").pressSequentially("t"); }],
  ["the filters", () => W.click("#fOpen")],
  ["a meeting point", () => W.p.evaluate(() => /** @type {any} */ (document.querySelector(".meetpin").closest(".leaflet-marker-icon")).click())],
  ["a new place", () => W.click("#addBtn")],
])) {
  await settings(); await go();
  ok(`settings that are not saved: ${what} asks first`, await W.says(".pdialog", "Leave without saving?", 3000) && await title() === "Half a title", await W.text("#sheethead"));
  if (await W.count(".pdialog")) { await W.p.keyboard.press("Escape"); await W.gone(".pdialog"); }
  if (await W.count(".top.searching")) await W.click("#tqx");
}
await settings(); await W.click("#sOpen"); await W.p.locator("#tq").pressSequentially("t"); await W.has("#leaveUnsaved", 3000); if (await W.count("#leaveUnsaved")) await W.click("#leaveUnsaved");
ok("“Leave without saving” goes on to what was asked for", await W.until(() => /** @type {any} */ (document.querySelector("#tq")).value === "t") && await list(W));
await W.click("#tqx");
await brief(W); await W.p.evaluate(() => { const m = /** @type {any} */ (window).__map, q = /** @type {any} */ (window).__pinPts()[0]; m.fire("click", { latlng: m.containerPointToLatLng([q.x, q.y]), containerPoint: { x: q.x, y: q.y } }); });
ok("a pin beside the trip info asks too", await W.says(".pdialog", "Leave without saving?", 3000) && await typedBrief(W) === "Bring the red umbrella", await W.text("#sheethead"));
if (await W.count("#leaveUnsaved")) await W.click("#leaveUnsaved"); await W.toList(); await list(W);
// The search offers a category with its kind: one step, also through the question.
await W.click("#sOpen"); await W.p.locator("#tq").pressSequentially("asia"); await W.has("#jump"); await W.p.evaluate(() => /** @type {any} */ (document.querySelector("#menuBtn")).click()); await W.click("#adminBtn"); await W.click("#at-trip"); await W.has("#tripSettings"); await W.p.locator("#tripSettings input").first().fill("Half a title");
await W.clickText("#jump .chip", /Asian/); await W.has("#leaveUnsaved");
ok("asked, the search still stands", await W.count(".top.searching") === 1);
await W.click("#leaveUnsaved"); await list(W);
ok("a category found by the search opens with its kind, also after the question", await W.until(() => document.querySelector('[data-sub="asian"]')?.getAttribute("aria-pressed") === "true", undefined, 3000), JSON.stringify(await W.texts("#subchips .chip")));
await W.ctx.close();

/* ---------- 3. Random paths through the real screens ---------- */
const SEED = Number(process.env.SEED) || 1, STEPS = Number(process.env.STEPS) || 160;
/** The same paths for the same seed (mulberry32). */
const random = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
const TAPS = ["#back", "#back", "#menuBtn", "#homeBtn", "#tripBtn2", "#meetBtn", "#menuPeople", "#adminBtn", "#addBtn", "#edit", "#hist", "#briefEdit", "#bc", "#peopleBtn", "#meetPick", "#f-pick", "#pinHere", "#pinCancel", "#fOpen", "#sOpen", "#tqx", "#hideDone", "#offBtn", "#handle", "#notSaved",
  "#at-trip", "#at-cats", "#at-history", "#at-look", "#leaveUnsaved", ".pdialog .primary", "#f-discard", "#f-discard2", "#f-over", "#f-import", "#undoBtn", "#scroll .card", "#chips .chip", "#subchips .chip", "#ideas .chip", ".tags .tag", ".meetrow", ".alink"];
const FIELDS = ["#bt", "#f-name", "#f-notes", "#meetNote", "#tq", "#tripSettings input"];
/** What the page looks like, in one look. */
const look = (d) => d.p.evaluate(() => {
  const q = (/** @type {string} */ x) => /** @type {any} */ (document.querySelector(x)), menu = q("#tripMenu"), text = q("#bt");
  return { screen: q(".dtitle") ? "place" : q("#f") ? "form" : q("#bt") ? "trip info, edited" : q(".meet, .meet-open") ? "meet" : q("#briefView") ? "trip" : q(".admin") ? "settings" : q(".people") ? "people" : q("#sheethead h2")?.id === "listTitle" ? "list" : q("#sheethead")?.textContent || "?",
    back: !!q("#back"), over: !!(menu && !menu.hidden) || !!q(".top.searching") || q("#fOpen")?.getAttribute("aria-expanded") === "true" || !!q("#notSavedList") || (!!q("#offPanel") && (innerWidth >= 860 || q("#sheet").getBoundingClientRect().top > innerHeight * 0.3)), asks: !!q("dialog[open]"),
    choosing: !!q("#pickHint"), broken: /Something went wrong/.test(document.body.textContent || ""), brief: text && text.value !== text.defaultValue ? text.value : null, name: q("#f-discard, #f-discard2") ? q("#f-name")?.value : null, pt: history.state?.pt };
});
for (const [size, options] of /** @type {[string, any][]} */ ([["390 px", PHONE], ["1280 px", DESK]])) {
  const d = await open(t, "anna", { ...options, reducedMotion: "reduce" }), rnd = random(SEED), r = (/** @type {any[]} */ l) => l[Math.floor(rnd() * l.length)], path = [], wrong = /** @type {string[]} */ ([]), been = new Set();
  await d.live(); await d.click("#hintx").catch(() => {});
  for (let i = 0; i < STEPS && !wrong.length; i++) {
    const was = await look(d), dice = rnd(); let did = "";
    if (dice < 0.14 && (was.back || was.over)) { did = "the phone's Back"; await d.p.goBack().catch(() => {}); }
    else if (dice < 0.2) { did = "Escape"; await d.p.keyboard.press("Escape"); }
    else if (dice < 0.24) { did = "a link to a place"; await follow(d, `#place/${r(["tasca", "pastelaria", "our-flat"])}`); }
    else if (dice < 0.28) { const pin = await d.p.evaluate((x) => { const w = /** @type {any} */ (window), pts = w.__pinPts(), q = pts[Math.floor(x * pts.length)]; if (!q || document.querySelector("dialog[open]")) return false; w.__map.fire("click", { latlng: w.__map.containerPointToLatLng([q.x, q.y]), containerPoint: { x: q.x, y: q.y } }); return true; }, rnd()); did = pin ? "a pin" : ""; }
    else if (dice < 0.31) { did = "turned"; const now = d.p.viewportSize(); await d.p.setViewportSize({ width: now.height, height: now.width }); }
    else if (dice < 0.42) { const f = r(FIELDS); if (await d.p.locator(f).first().isVisible().catch(() => false) && !was.asks) { did = `types in ${f}`; await d.p.locator(f).first().fill(`x${i}`, { timeout: 1000 }).catch(() => { did += " (not reached)"; }); } }
    else { // what a finger can reach now
      const at = await d.p.evaluate(([list, a, b]) => {
        const hit = (/** @type {any} */ e) => { const q = e.getBoundingClientRect(), x = q.x + q.width / 2, y = q.y + q.height / 2, top = document.elementFromPoint(x, y); return q.width && top && (e === top || e.contains(top)) && !e.disabled; };
        const kinds = [...new Set(list)].map((x) => [x, [...document.querySelectorAll(x)].filter(hit)]).filter(([, l]) => l.length); if (!kinds.length) return null;
        const [kind, all] = kinds[Math.floor(a * kinds.length)], e = all[Math.floor(b * all.length)]; e.click(); return `${kind} “${(e.textContent || "").trim().slice(0, 20)}”`;
      }, /** @type {any} */ ([TAPS, rnd(), rnd()])).catch(() => null);
      did = at || "";
    }
    if (!did) continue;
    path.push(did); await sleep(120);
    const bad = (/** @type {string} */ x) => { wrong.push(`${x} (step ${i}, seed ${SEED}: … ${path.slice(-8).join(" → ")})`); };
    if (!there(d)) { bad("left the trip with something open"); break; }
    if (await d.count("[data-loading]")) await d.gone("[data-loading]");
    const now = await look(d); been.add(now.screen);
    if (now.broken) bad("something went wrong");
    if (now.choosing && !["form", "meet"].includes(now.screen)) bad(`still choosing a point, in ${now.screen}`);
    if (was.brief && now.brief !== was.brief && !/types in|#bc|#leaveUnsaved/.test(did)) bad("the trip info that was typed is gone");
    if (was.screen === "form" && was.name && now.screen !== "form" && !/#f-discard2|Save/.test(did) && !await d.toasted("Kept as a draft", 1500) && !await d.count("#toast")) bad("a form went without a word");
    if (now.back !== (now.screen !== "list")) bad(`${now.screen}: ${now.back ? "a" : "no"} Back button`);
    if ((now.back || now.over) && !await d.until(() => history.state?.pt === 1, undefined, 3000) && ((x) => x.back || x.over)(await look(d))) bad(`${now.screen}: the phone's Back would leave the trip`);
  }
  ok(`${size}: ${path.length} random steps, and every screen keeps its word`, !wrong.length, wrong.join(" | ") || [...been].join(", "));
  // And out again, with the phone's Back alone.
  let n = 0; for (; n < 12 && there(d); n++) { if (await d.count("#leaveUnsaved")) await d.click("#leaveUnsaved"); const x = await look(d); if (!x.back && !x.over && !x.pt) break; await phoneBack(d); }
  ok(`${size}: the phone's Back leads to the bare list`, there(d) && n < 12 && await list(d), `${n} times`);
  await d.ctx.close();
}
await done();
