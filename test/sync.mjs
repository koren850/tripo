// Sync reliability on the sample trip: a failed catch-up is retried, refused edits are listed, unsent edits survive a
// sign-out and two tabs, the old one-array outbox moves over, and a burst of changes becomes one counting message.
//   BASE=… TOKENS_FILE=.tokens-sample.json node test/sync.mjs
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
const BASE = process.env.BASE || "http://localhost:8788";
const byName = Object.fromEntries(Object.entries(JSON.parse(readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
const until = async (page, fn, arg, timeout = 15000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await page.waitForTimeout(200); } return false; };
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const loaded = () => document.querySelectorAll("#scroll .card").length > 100;
const mk = async (name, opts = {}) => {
  const ctx = await b.newContext({ ...devices["Pixel 7"], serviceWorkers: "block", ...opts });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); fails++; });
  return { ctx, p };
};
const join = async (d, name) => { await d.p.goto(`${BASE}/join/${byName[name]}`); await until(d.p, loaded, undefined, 30000); };
// the outbox database, read from the page
const records = (p) => p.evaluate(() => new Promise((res) => { const r = indexedDB.open("trip-map-outbox"); r.onsuccess = () => { const st = r.result.transaction("ops").objectStore("ops"), k = st.getAllKeys(), v = st.getAll(); st.transaction.oncomplete = () => { res(k.result.map((x, i) => [x, v.result[i]])); r.result.close(); }; }; }));
const serverDoc = async (d, id) => (await (await d.ctx.request.get(`${BASE}/api/docs?since=0`)).json()).docs.find((x) => x.id === id);
const patch = (d, id, data) => d.ctx.request.patch(`${BASE}/api/doc/places/${id}`, { headers: { Origin: BASE, "content-type": "application/json" }, data });
const open = (p, id) => p.evaluate((id) => document.querySelector(`[data-id="${id}"]`)?.click(), id);

const A = await mk(), B = await mk();
await join(B, "Ben");

// 1. A failed first catch-up is retried without the person doing anything.
let failing = true, tries = 0;
await A.ctx.route("**/api/docs?*", (r) => { tries++; return failing ? r.fulfill({ status: 503, body: "no" }) : r.continue(); });
await A.ctx.routeWebSocket("**/api/live", (ws) => { if (failing) ws.close(); else ws.connectToServer(); });
await A.p.goto(`${BASE}/join/${byName.Anna}`);
await A.p.waitForTimeout(3500);
ok("failed catch-up is repeated", tries >= 2, `${tries} tries`);
failing = false;
ok("…and the places arrive once the server answers", await until(A.p, loaded, undefined, 20000), `${tries} tries`);
await A.ctx.unroute("**/api/docs?*");
ok("live again", await until(A.p, () => !!document.querySelector(".livedot.on"), undefined, 30000));

// 2. A refused edit goes to "Not saved", with the typed text, and survives a reload.
await A.ctx.setOffline(true);
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust");
await A.p.waitForTimeout(500);
ok("offline edit: one record", (await records(A.p)).filter(([k]) => k.startsWith("op:")).length === 1);
await A.p.click("#tMust"); await A.p.waitForTimeout(500);
ok("a second edit of the same place merges into it", (await records(A.p)).length === 1);
let refuse = true;
await A.ctx.route("**/api/doc/places/tasca", (r) => refuse ? r.fulfill({ status: 400, contentType: "application/json", body: '{"error":"invalid_field","message":"test refusal"}' }) : r.continue());
await A.ctx.setOffline(false);
ok("refused edit: a 'not saved' button appears", await until(A.p, () => /1 change not saved/.test(document.querySelector("#notSaved")?.textContent || "")));
ok("nothing left waiting", await until(A.p, () => !document.querySelector(".syncdot.warn")));
await A.p.reload(); await until(A.p, loaded, undefined, 30000);
ok("the list survives a reload", await until(A.p, () => !!document.querySelector("#notSaved")));
await A.p.click("#notSaved");
const text = await A.p.textContent("#notSavedList");
ok("it says why", /test refusal/.test(text), text);
refuse = false;
await A.p.getByRole("button", { name: "Try again" }).click();
ok("try again sends it", await until(A.p, () => !document.querySelector("#notSaved") && !document.querySelector("#notSavedList") && !document.querySelector(".syncdot.warn")) && (await records(A.p)).length === 0);

// 3. Typed text of a refused edit is shown, and Discard removes it (the place was deleted elsewhere: 404).
await A.ctx.route("**/api/doc/places/pastelaria", (r) => r.fulfill({ status: 404, contentType: "application/json", body: '{"error":"not_found"}' }));
await A.p.evaluate(() => document.querySelector("#back")?.click());
await open(A.p, "pastelaria"); await A.p.waitForSelector("#edit"); await A.p.evaluate(() => document.querySelector("#edit").click());
await A.p.waitForSelector("textarea");
const box = A.p.locator("label", { hasText: "Notes" }).locator("textarea");
await box.fill("typed words to keep");
await A.p.evaluate(() => document.querySelector("#app form").requestSubmit());
ok("404 edit is listed", await until(A.p, () => !!document.querySelector("#notSaved")));
await A.p.click("#notSaved");
const t404 = await A.p.textContent("#notSavedList");
ok("…with what was typed, and no 'Try again'", /typed words to keep/.test(t404) && !/Try again/.test(t404), t404);
await A.p.getByRole("button", { name: "Discard" }).click();
const gone = await until(A.p, () => !document.querySelector("#notSaved") && !document.querySelector("#notSavedList")); ok("discard removes it", gone && (await records(A.p)).length === 0, gone + " " + JSON.stringify(await records(A.p)));
await A.ctx.unroute("**/api/doc/places/pastelaria");

// 4. Two tabs, both offline: both edits are kept and both reach the server, once each.
const p2 = await A.ctx.newPage();
await p2.goto(BASE + "/"); await until(p2, loaded, undefined, 30000);
await A.p.evaluate(() => document.querySelector("#back")?.click());
let sentCount = 0;
A.ctx.on("request", (r) => { if (r.method() === "PATCH" && r.url().includes("/api/doc/")) sentCount++; });
await A.ctx.setOffline(true);
const wishA = (await serverDoc(B, "tasca")).data.must, wishB = (await serverDoc(B, "pastelaria")).data.must;
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust");
await open(p2, "pastelaria"); await p2.waitForSelector("#tMust"); await p2.click("#tMust");
await A.p.waitForTimeout(800);
ok("two tabs: two records, neither overwritten", (await records(A.p)).length === 2);
ok("each tab counts both", await until(A.p, () => !!document.querySelector(".syncdot.warn")));
await A.ctx.setOffline(false);
ok("queue empties", await until(A.p, () => !document.querySelector(".syncdot.warn")) && (await records(A.p)).length === 0);
await A.p.waitForTimeout(1500);
ok("both edits reached the server", (await serverDoc(B, "tasca")).data.must !== wishA && (await serverDoc(B, "pastelaria")).data.must !== wishB);
ok("each sent once", sentCount === 2, `${sentCount} requests`);
await patch(B, "tasca", { must: !!wishA }); await patch(B, "pastelaria", { must: !!wishB });
await p2.close();

// 5. Sign out with an unsent edit: the trip leaves the phone, the edit stays, and goes out after signing in again.
await A.p.reload(); await until(A.p, loaded, undefined, 30000);
await until(A.p, () => !!document.querySelector(".livedot.on")); await A.p.waitForTimeout(2000); // level with the server before toggling
let block = true;
await A.ctx.route("**/api/doc/places/tasca", (r) => block ? r.abort() : r.continue());
const before = (await serverDoc(B, "tasca")).data.must;
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust");
await A.p.waitForTimeout(500);
await A.p.evaluate(() => fetch("/api/me", { method: "DELETE" }));
ok("signed out", await until(A.p, () => !!document.querySelector(".signedout")));
ok("the overlay says unsent changes are kept", /not sent yet/.test(await A.p.textContent(".signedout")));
ok("the unsent edit is still stored", (await records(A.p)).filter(([k]) => k.startsWith("op:")).length === 1);
block = false;
await join(A, "Anna");
ok("after signing in again it is sent", await until(A.p, () => !document.querySelector(".syncdot.warn")));
await A.p.waitForTimeout(1000);
ok("…and on the server", (await serverDoc(B, "tasca")).data.must !== before, JSON.stringify([before, (await serverDoc(B, "tasca")).data.must, await records(A.p), await A.p.evaluate(() => document.querySelector("#tMust")?.textContent)]));
await patch(B, "tasca", { must: !!before });

// 6. Another person on the same phone: the edit is not sent under their name.
block = true;
await A.p.waitForTimeout(500);
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust");
await A.p.waitForTimeout(500);
await A.p.evaluate(() => fetch("/api/me", { method: "DELETE" }));
await until(A.p, () => !!document.querySelector(".signedout"));
block = false;
const at = (await serverDoc(B, "tasca")).version;
await join(A, "Ben");
ok("another person signs in: listed, not sent", await until(A.p, () => !!document.querySelector("#notSaved")) && (await serverDoc(B, "tasca")).version === at);
await A.p.click("#notSaved");
ok("…and says whose it was", /Anna was signed in/.test(await A.p.textContent("#notSavedList")));
await A.p.getByRole("button", { name: "Discard" }).click();

// 6b. Signed out while an answer is on its way: it must not bring the trip back onto the phone.
await A.p.evaluate(() => document.querySelector("#back")?.click());
await until(A.p, () => !!document.querySelector(".livedot.on") && !document.querySelector(".syncdot.warn"));
let release, held; const go = new Promise((r) => { release = r; }), waiting = new Promise((r) => { held = r; });
const answer = async (r) => { const res = await r.fetch(); held(); await go; await r.fulfill({ response: res }); };
await A.ctx.route("**/api/doc/places/tasca", answer);
const wish = (await serverDoc(B, "tasca")).data.must;
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust");
await waiting;
await A.p.evaluate(() => fetch("/api/me", { method: "DELETE" }));
ok("signed out with an answer on its way", await until(A.p, () => !!document.querySelector(".signedout")));
release();
await A.p.waitForTimeout(2500); // the copy is written a second after a change
const left = await A.p.evaluate(() => new Promise((res) => { const r = indexedDB.open("trip-map"); r.onsuccess = () => { const q = r.result.transaction("kv").objectStore("kv").getAllKeys(); q.onsuccess = () => { r.result.close(); res(q.result); }; }; }));
ok("…leaves nothing of the trip on the phone", !left.includes("docs.v2") && !left.includes("me.v2"), left.join());
await A.ctx.unroute("**/api/doc/places/tasca", answer);
await patch(B, "tasca", { must: !!wish });
await join(A, "Ben");

// 7. The old one-array outbox is moved over and sent.
await A.p.evaluate(() => fetch("/api/me", { method: "DELETE" }));
await until(A.p, () => !!document.querySelector(".signedout"));
await A.p.evaluate(() => new Promise((res) => { const r = indexedDB.open("trip-map"); r.onsuccess = () => { const tx = r.result.transaction("kv", "readwrite"); tx.objectStore("kv").put([{ key: "old1", kind: "patch", col: "places", id: "tasca", body: { notes: "from the old queue" }, at: Date.now() }], "outbox.v2"); tx.oncomplete = () => { r.result.close(); res(); }; }; }));
await join(A, "Anna");
let moved = "";
for (const end = Date.now() + 20000; ; await A.p.waitForTimeout(500)) {
  moved = (await serverDoc(B, "tasca")).data.notes;
  if (moved === "from the old queue" || Date.now() > end) break;
}
ok("old queue is sent", moved === "from the old queue", moved);
await patch(B, "tasca", { notes: null });

// 8. Many changes by one person in a row: one counting message.
await until(A.p, () => !!document.querySelector(".livedot.on"));
await A.p.waitForTimeout(9000);
await patch(B, "tasca", { notes: "one" });
ok("first change is named", await until(A.p, () => /Ben updated/.test(document.querySelector("#toast")?.textContent || "")), await A.p.textContent("#toast").catch(() => ""));
for (const n of ["two", "three", "four"]) await patch(B, "tasca", { notes: n });
ok("the next ones are counted", await until(A.p, () => /Ben made 4 changes/.test(document.querySelector("#toast")?.textContent || "")), await A.p.textContent("#toast").catch(() => ""));
await patch(B, "tasca", { notes: null });

// 9. Storage fails once: later edits are still stored, and sent ones leave the storage.
await until(A.p, () => !!document.querySelector(".livedot.on") && !document.querySelector(".syncdot.warn"));
await A.p.waitForTimeout(1500);
await A.p.evaluate(() => document.querySelector("#back")?.click());
await A.ctx.setOffline(true);
await A.p.evaluate(() => { const put = IDBObjectStore.prototype.put; let once = true; IDBObjectStore.prototype.put = function (...a) { if (this.name === "ops" && once) { once = false; throw new DOMException("test", "UnknownError"); } return put.apply(this, a); }; });
const was = [(await serverDoc(B, "tasca")).data.must, (await serverDoc(B, "pastelaria")).data.must];
for (const id of ["tasca", "pastelaria"]) { await open(A.p, id); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust"); await A.p.waitForTimeout(600); await A.p.evaluate(() => document.querySelector("#back")?.click()); }
const stored = (await records(A.p)).filter(([k]) => k.startsWith("op:")).map(([, v]) => v.id);
ok("one failed write: both edits end up stored", stored.length === 2, JSON.stringify(stored));
await A.ctx.setOffline(false);
ok("…both sent, none left in storage", await until(A.p, () => !document.querySelector(".syncdot.warn")) && (await records(A.p)).length === 0, JSON.stringify(await records(A.p)));
await A.p.waitForTimeout(1000);
ok("…and on the server", (await serverDoc(B, "tasca")).data.must !== was[0] && (await serverDoc(B, "pastelaria")).data.must !== was[1]);
await patch(B, "tasca", { must: !!was[0] }); await patch(B, "pastelaria", { must: !!was[1] });

// 10. Another person's link opened without signing out: the previous person's edit is not sent under the new name.
await A.p.reload(); await until(A.p, loaded, undefined, 30000);
await until(A.p, () => !!document.querySelector(".livedot.on")); await A.p.waitForTimeout(2000);
await A.ctx.route("**/api/doc/places/tasca", (r) => r.abort());
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust");
await A.p.waitForTimeout(800);
await A.p.goto("about:blank");
await A.ctx.unroute("**/api/doc/places/tasca");
const v0 = (await serverDoc(B, "tasca")).version;
await join(A, "Ben");
ok("Ben's link, no sign-out: Anna's edit is listed", await until(A.p, () => !!document.querySelector("#notSaved")));
await A.p.waitForTimeout(1500);
ok("…and was not sent", (await serverDoc(B, "tasca")).version === v0);
await A.p.click("#notSaved").catch(() => {});
await A.p.getByRole("button", { name: "Discard" }).click({ timeout: 3000 }).catch(() => {});

// 11. Another tab signed in as someone else: the older tab asks who is signed in before sending under its old name.
await A.p.evaluate(() => document.querySelector("#back")?.click());
await until(A.p, () => !!document.querySelector(".livedot.on") && !document.querySelector(".syncdot.warn"));
await A.p.route("**/api/docs?*", (r) => r.abort()); // it misses the news of the new sign-in
const p3 = await A.ctx.newPage();
await p3.goto(`${BASE}/join/${byName.Anna}`); await until(p3, loaded, undefined, 30000);
await until(p3, () => !!document.querySelector(".livedot.on")); await p3.waitForTimeout(1500);
const v3 = (await serverDoc(B, "tasca")).version;
await open(A.p, "tasca"); await A.p.waitForSelector("#tMust"); await A.p.click("#tMust"); // this tab still shows Ben
await until(A.p, () => !!document.querySelector(".syncdot.warn"));
await A.p.unroute("**/api/docs?*"); // only now (a retry before the click would tell it about Anna, and the edit would be hers)
await A.p.evaluate(() => dispatchEvent(new Event("focus")));
ok("older tab: the edit is listed", await until(A.p, () => !!document.querySelector("#notSaved")));
await A.p.waitForTimeout(1000);
ok("…not sent under the other name", (await serverDoc(B, "tasca")).version === v3);
await A.p.click("#notSaved").catch(() => {});
await A.p.getByRole("button", { name: "Discard" }).click({ timeout: 3000 }).catch(() => {});
await p3.close();

await b.close();
console.log(fails ? `${fails} FAILED` : "sync: all good");
process.exit(fails ? 1 : 0);
