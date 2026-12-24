// Owners at work: two of them change the settings at once, a new version of the app waits for a draft, a full trip gets
// room, an import that can't finish is cancelled, and odd history rows are shown.   test/local.sh owners
import { readFileSync } from "node:fs";
import { importTrip } from "../lib/archive.js";
import { BASE, docs, done, emptyTrip, get, must, ok, open, sampleTrip, sleep, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t, "anna", { worker: true });
const B = await open(t, "anna", { model: "iPhone 15" });
await A.live();
await B.live();
const config = async () => (await get(t, "trip", "config")).data;
const names = async () => Object.values((await config()).categories || {}).map((c) => c.name);
const admin = async (d, tab) => {
  await d.toList();
  await d.click("#adminBtn");
  await d.has(".admin");
  if (!(await d.count("#at-trip"))) await d.click("#back");
  await d.click(`#at-${tab}`);
};
const decide = (d, how) => d.clickText(".clash button", how);
const addCategory = async (d, name) => {
  await d.click("#catAdd");
  await d.has(".catbody label input");
  await d.p.fill(".catbody label input", name);
};

// 1. Categories: the second one to save hears of the first, and nothing is lost unseen.
await admin(A, "cats");
await admin(B, "cats");
await addCategory(B, "Bakeries B");
await addCategory(A, "Viewpoints A");
await A.click("#catSave");
await until(async () => (await names()).includes("Viewpoints A"));
await B.click("#catSave");
ok("the second owner to save categories is told of the first one's change", await B.has(".clash"));
ok(
  "the first owner's change of the categories was not overwritten",
  (await names()).includes("Viewpoints A") && !(await names()).includes("Bakeries B"),
  (await names()).join(),
);
ok("the second owner's draft of the categories is still there", (await B.texts(".catrow b")).includes("Bakeries B"));
await decide(B, /Take theirs/);
ok(
  "“Take theirs”: their categories, without the draft",
  (await B.until(() => {
    const l = [...document.querySelectorAll(".catrow b")].map((x) => x.textContent);
    return l.includes("Viewpoints A") && !l.includes("Bakeries B");
  })) && !(await B.count(".clash")),
);
await addCategory(B, "Bakeries B");
await B.click("#catSave");
ok(
  "after “Take theirs” and adding it again, both owners' categories are saved",
  await until(async () => (await names()).includes("Viewpoints A") && (await names()).includes("Bakeries B")),
  (await names()).join(),
);
await admin(A, "cats");
ok(
  "the first owner's editor shows both categories when it is opened again",
  await A.until(() => [...document.querySelectorAll(".catrow b")].some((x) => x.textContent === "Bakeries B")),
);

// 2. The settings: the form sends what was changed in it, so two different fields both land; the raw settings are whole.
await admin(A, "trip");
await admin(B, "trip");
await A.has("#tripSettings");
await B.has("#tripSettings");
await B.p.locator("#tripSettings input").nth(1).fill("Porto");
await A.p.fill("#tripSettings input", "Named by A");
await A.click("#tripSettings button.primary");
await until(async () => (await config()).title === "Named by A");
await B.click("#tripSettings button.primary");
ok(
  "two fields of the form by two owners: both are saved",
  (await until(async () => (await config()).city === "Porto")) && (await config()).title === "Named by A",
  JSON.stringify([(await config()).title, (await config()).city]),
);
await admin(B, "raw");
await B.has("#cfgJson");
await B.p.fill("#cfgJson", JSON.stringify({ ...(await config()), units: "mi" }));
must(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Named again" }));
await sleep(500);
await B.clickText(".admin button", /Save all settings/);
ok(
  "all settings as text: not over a later change",
  (await B.has(".clash")) && (await config()).title === "Named again" && !(await config()).units,
);
await decide(B, /Save mine/);
ok(
  "all settings as text: saved over a later change when the owner says so",
  await until(async () => (await config()).units === "mi" && (await config()).title === "Named by A"),
);

// 3. A new version of the app takes over: the page is loaded again in the background, but not over a draft.
await A.toList();
await A.p.evaluate(() => navigator.serviceWorker.ready.then(() => 0));
await A.p.reload();
await A.loaded();
await A.live();
await admin(A, "cats");
await addCategory(A, "Half written");
await A.p.evaluate(() => {
  /** @type {any} */ (window).same = true;
  Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
  navigator.serviceWorker.dispatchEvent(new Event("controllerchange"));
});
await sleep(1500);
ok(
  "a new version of the app waits while categories are being edited",
  (await A.p.evaluate(() => /** @type {any} */ (window).same === true)) &&
    (await A.texts(".catrow b")).includes("Half written"),
);
await A.clickText(".savebar button", /Undo/);
ok(
  "the new version comes when the draft of the categories is gone",
  (await A.until(() => !(/** @type {any} */ (window).same))) && (await A.loaded()),
);

// 4. Making room: deleted places and old versions go for good.
must(await t.api(t.owner, "PATCH", "doc/places/sample-1", { notes: "changed" }));
must(await t.api(t.owner, "DELETE", "doc/places/sample-2"));
const before = must(await t.api(t.owner, "GET", "stats")).bytes;
const rows = must(await t.api(t.owner, "GET", "activity?limit=500")).length;
const places = (await docs(t)).filter((d) => d.col === "places" && !d.deleted).length;
await admin(A, "stats");
await A.click("#room");
await A.click("#roomYes");
ok(
  "the owner makes room",
  (await A.says("#toast", "free again")) && must(await t.api(t.owner, "GET", "stats")).bytes < before,
);
const history = must(await t.api(t.owner, "GET", "activity?limit=500"));
ok(
  "making room: what is on the map and the list of changes stay, deleted places can't come back",
  (await docs(t)).filter((d) => d.col === "places" && !d.deleted).length === places &&
    history.length === Math.min(500, rows + 1) &&
    !history.find((e) => e.action === "delete" && e.doc_id === "sample-2").restorable,
);
ok(
  "nobody but an owner can make room",
  (await (await open(t, "ben")).api("POST", "admin/free-space", {})).status === 403,
);

// 5. An import that stopped: the owner sees why nothing can be changed, and cancels it.
const e = await emptyTrip({ name: "Half imported", owner: "Olga" });
const E = await open(e, "owner", { cards: 0 });
const row = {
  id: 9,
  at: 1,
  who_id: null,
  who: "X",
  action: "create",
  col: "places",
  doc_id: "a",
  name: "A",
  changes: {},
  version: 1,
  data: { name: "A" },
};
let left = 2;
await importTrip(
  (p, init = {}) =>
    left-- > 0
      ? fetch(`${BASE}/t/${e.id}/api/${p}`, {
          ...init,
          headers: { ...init.headers, Cookie: e.owner.cookie(), Origin: BASE },
        })
      : Promise.reject(new Error("lost")),
  /** @type {any} */ ({
    key: "a".repeat(64),
    docs: [{ col: "places", id: "a", version: 1, updated_at: 1, data: { name: "A" } }],
    history: [row],
    media: [],
    people: [],
    last: 9,
    bytes: 100,
  }),
  { wait: async () => {} },
).catch(() => {});
ok("an unfinished import closes the trip", (await e.api(e.owner, "PUT", "doc/places/b", { name: "B" })).status === 403);
ok("the list says to the owner that the import is unfinished", await E.has("#unfinished"));
await E.clickText("#unfinished button", /empty trip/);
ok(
  "the owner cancels it in the app, and the trip works again",
  (await E.gone("#unfinished")) &&
    (await docs(e)).every((d) => d.col !== "places") &&
    (await e.api(e.owner, "PUT", "doc/places/b", { name: "B" })).status === 200,
);

// 6. History rows with a time or a change that is none, and names that a spreadsheet would run.
const odd = [
  {
    id: 3,
    at: 9e15,
    action: "update",
    name: '=HYPERLINK("https://x.example")',
    changes: { name: 5, constructor: ["a", "b"] },
  },
  { id: 2, at: 5, action: "constructor", name: "+1", changes: {} },
].map((r) => ({ who_id: null, who: "@Olga", col: "places", doc_id: "x", version: 1, restorable: false, ...r }));
await A.ctx.route(/\/api\/activity/, (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(odd) }));
await admin(A, "history");
ok(
  "odd history rows are shown",
  await A.until(() => document.querySelectorAll(".arow").length === 2),
  (await A.text("#scroll")).slice(0, 200),
);
const [file] = await Promise.all([A.p.waitForEvent("download"), A.clickText(".afilters button", /Export/)]);
const csv = readFileSync(await file.path(), "utf8");
ok(
  "the exported history holds no formulas",
  csv.includes(`"'=HYPERLINK(`) && csv.includes(`"'@Olga"`) && csv.includes(`"'+1"`) && !/(^|,)"[=+@-]/m.test(csv),
  csv,
);
await done();
