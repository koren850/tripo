// Editing safety on two phones (Anna, the owner, and Ben, an editor): a save sends only what was changed in the form,
// so it never undoes what the other phone changed while the form was open. Runs on the sample trip:
//   test/local.sh edit    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/edit.mjs)
// Makes its own place and trip fields, and puts everything back.
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
const BASE = process.env.BASE || "http://localhost:8788";
const T = Object.fromEntries(Object.entries(JSON.parse(readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const until = async (fn, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn().catch(() => false)) return true; await new Promise((r) => setTimeout(r, 200)); } return false; };
const b = await chromium.launch();
const open = async (name) => {
  const ctx = await b.newContext({ serviceWorkers: "block", ...devices["Pixel 7"] });
  const p = await ctx.newPage(), sent = []; // the edits this phone's app sends
  p.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); fails++; });
  p.on("request", (r) => { const m = r.method(); if ((m === "PATCH" || m === "PUT") && r.url().includes("/api/doc/") && !r.headers()["x-test"]) sent.push({ path: new URL(r.url()).pathname, body: r.postDataJSON() }); });
  await p.goto(`${BASE}/join/${T[name]}`);
  if (!(await until(() => p.evaluate(() => document.querySelectorAll("#scroll .card").length > 100), 30000))) throw new Error(`${name}: the trip didn't load`);
  return { p, sent };
};
// A change made "on the other phone", or a read, straight through the API.
const api = (p, method, path, body) => p.evaluate(async ([method, path, body]) => {
  const r = await fetch(path, { method, headers: { "content-type": "application/json", "x-test": "1" }, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status}`);
  return r.json();
}, [method, path, body]);
const doc = async (p, col, id) => (await api(p, "GET", "/api/docs?since=0")).docs.find((d) => d.col === col && d.id === id)?.data;
const click = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);
const has = (p, sel) => until(() => p.evaluate((s) => !!document.querySelector(s), sel));
const toastSays = (p, text) => until(() => p.evaluate((x) => (document.querySelector("#toast")?.textContent || "").includes(x), text));

const A = await open("Anna"), B = await open("Ben");
const id = "t-edit-" + Date.now().toString(36), path = `/api/doc/places/${id}`, name = "Edit Test " + id.slice(-4);
const cfgBefore = await doc(A.p, "trip", "config"), briefBefore = (await doc(A.p, "trip", "brief"))?.text || "";
const openForm = async (ph) => {
  await click(ph.p, "#back").catch(() => {});
  await has(ph.p, `[data-id="${id}"]`);
  await click(ph.p, `[data-id="${id}"]`);
  await has(ph.p, "#edit"); await click(ph.p, "#edit");
  await has(ph.p, "#f-name");
  ph.sent.length = 0;
};
const save = (p) => click(p, '#f button[type="submit"]');
// Ben's change, then wait until Anna's phone has heard of it (her form stays open).
const benChanges = async (body) => { await api(B.p, "PATCH", path, body); await toastSays(A.p, "Ben"); };

try {
  await api(A.p, "PATCH", "/api/doc/trip/config", { fields: [{ key: "dogs", label: "Dogs welcome", type: "yesno" }, { key: "seats", label: "Seats", type: "number" }] });
  // no notes, keywords, booking or ticks at all: the form shows them as empty, which must not count as a change
  await api(A.p, "PUT", path, { name, cat: "food", lat: 38.7111, lng: -9.1367, hours: "9-17", order: Date.now() });
  await openForm(A);

  // --- another phone writes notes while the form is open ---
  await benChanges({ notes: "Ben's note", must: true, tags: ["terrace"], extra: { seats: 12 } });
  await A.p.fill("#f-hours", "10-18");
  await A.p.selectOption("#f-x-dogs", "no");
  await save(A.p);
  await until(async () => (await doc(A.p, "places", id)).hours === "10-18");
  let d = await doc(A.p, "places", id);
  ok("only the changed fields are sent", A.sent.length === 1 && Object.keys(A.sent[0].body).sort().join() === "extra,hours", JSON.stringify(A.sent.map((s) => s.body)));
  ok("the other phone's notes, keywords and wishlist survive the save", d.notes === "Ben's note" && d.must === true && d.tags?.[0] === "terrace", JSON.stringify({ notes: d.notes, must: d.must, tags: d.tags }));
  ok("one custom field changed here, another changed there: both kept (“No” is kept too)", d.extra?.dogs === false && d.extra?.seats === 12, JSON.stringify(d.extra));

  // --- nothing changed in the form ---
  await openForm(A);
  await benChanges({ notes: "Ben again", hours: "11-19" });
  await save(A.p);
  ok("an untouched form says so", await toastSays(A.p, "No changes"));
  d = await doc(A.p, "places", id);
  ok("an untouched form sends nothing", A.sent.length === 0 && d.notes === "Ben again" && d.hours === "11-19", JSON.stringify(A.sent));

  // --- unticking and clearing are changes ---
  await openForm(A);
  await A.p.uncheck("#f-must"); await A.p.fill("#f-notes", "");
  await save(A.p);
  ok("unticking and clearing are sent", await until(async () => { const x = await doc(A.p, "places", id); return !x.must && !x.notes; }) && Object.keys(A.sent[0]?.body || {}).sort().join() === "must,notes", JSON.stringify(A.sent.map((s) => s.body)));

  // --- stored values the form can't save back (a link without http, a check-out with no check-in) can be cleared ---
  await api(A.p, "PATCH", path, { bookUrl: "www.example.com" });
  await openForm(A);
  await A.p.fill("#f-bookurl", "");
  await save(A.p);
  ok("clearing a stored link without http is saved", await until(async () => !(await doc(A.p, "places", id)).bookUrl), JSON.stringify(A.sent.map((s) => s.body)));
  // a stay has no card in the list, so this goes on from the detail view the save left open
  await benChanges({ cat: "stay", to: "2030-01-05" });
  await has(A.p, ".staybox"); // the change is on screen, not only announced
  await click(A.p, "#edit"); await has(A.p, "#f-to"); A.sent.length = 0;
  await A.p.fill("#f-to", "");
  await save(A.p);
  ok("clearing a check-out with no check-in is saved", await until(async () => !(await doc(A.p, "places", id)).to), JSON.stringify(A.sent.map((s) => s.body)));
  await api(A.p, "PATCH", path, { cat: "food" });

  // --- pasted links ---
  await openForm(A);
  await A.p.fill("#f-gm", "https://maps.app.goo.gl/AbCdEf123456");
  ok("a link without a pin says so", await has(A.p, "#f-gm-msg"));
  await A.p.fill("#f-gm", "https://www.google.com/maps/place/x/@38.7000,-9.1000,17z/data=!8m2!3d38.7123!4d-9.1345");
  ok("a place link sets the place's own pin", (await A.p.textContent("#f-ll")).includes("38.71230, -9.13450") && !(await A.p.locator("#f-gm-msg").count()), await A.p.textContent("#f-ll"));

  await A.p.fill("#f-gm", "https://maps.google.com/?q=38.7222,-9.1367"); // the same longitude as the stored pin
  await save(A.p);
  ok("a moved pin is sent whole, even if one half is the same", await until(async () => A.sent[0]?.body.lat === 38.7222 && A.sent[0].body.lng === -9.1367), JSON.stringify(A.sent.map((s) => s.body)));

  // --- delete is the owner's ---
  await openForm(A);
  ok("the owner has Delete", (await A.p.locator("#f-del").count()) === 1);
  await openForm(B);
  ok("an editor has no Delete", (await B.p.locator("#f-del").count()) === 0 && (await B.p.locator('#f button[type="submit"]').count()) === 1);

  // --- trip info ---
  const editBrief = async () => { await click(A.p, "#back").catch(() => {}); await has(A.p, "#tripBtn2"); await click(A.p, "#tripBtn2"); await has(A.p, "#briefEdit"); await click(A.p, "#briefEdit"); await has(A.p, "#bt"); A.sent.length = 0; };
  await click(A.p, "#back"); // leave the place form
  await editBrief();
  await api(B.p, "PATCH", "/api/doc/trip/brief", { text: "Ben's plan" });
  await A.p.waitForTimeout(1500); // let it arrive on Anna's phone, under the open editor
  await click(A.p, "#bf .primary");
  ok("an untouched trip info is not saved over the other phone's", (await toastSays(A.p, "No changes")) && A.sent.length === 0 && (await doc(A.p, "trip", "brief")).text === "Ben's plan", JSON.stringify(A.sent));
  await editBrief();
  await A.p.fill("#bt", "Anna's plan");
  await click(A.p, "#bf .primary");
  ok("a changed trip info is saved", await until(async () => (await doc(A.p, "trip", "brief")).text === "Anna's plan"));
} finally {
  await api(A.p, "DELETE", path).catch(() => {});
  await api(A.p, "PATCH", "/api/doc/trip/brief", { text: briefBefore }).catch(() => {});
  await api(A.p, "PATCH", "/api/doc/trip/config", { fields: cfgBefore?.fields ?? null }).catch(() => {});
  await b.close();
}
console.log(fails ? `edit: ${fails} FAILED` : "edit: all passed");
process.exit(fails ? 1 : 0);
