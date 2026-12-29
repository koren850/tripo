// The place form where something is slow, wrong or changed under it: numbers and links that can't be saved, a photo chosen twice or
// replaced while it uploads, an upload that never ends, another language chosen while something is typed, a strip at the bottom of
// the phone, and text that runs the other way than the app.   test/local.sh form-edges
import sharp from "sharp";
import {
  done,
  docs,
  emptyTrip,
  get,
  more,
  must,
  ok,
  oldNotes,
  open,
  sampleTrip,
  sleep,
  until,
  waiting,
} from "./helpers.mjs";

const t = await sampleTrip();
await oldNotes(t, "tasca", "sample-5");
const A = await open(t);
const { p } = A;
await A.live();
const place = async (id) => (await get(t, "places", id))?.data;
const val = (sel) => p.evaluate((s) => /** @type {any} */ (document.querySelector(s))?.value ?? "", sel);
const save = () => A.click('#f button[type="submit"]');
const edit = async (id) => {
  await A.toList();
  await A.openPlace(id);
  await A.click("#edit");
  await A.has("#f");
};
/** Out of the form, without what was typed. */
const drop = async () => {
  if (await A.count("#f-discard")) {
    await A.click("#f-discard");
    await A.click("#f-discard2");
  }
  await A.toList();
};

// --- what can't be saved is said, not dropped ---
await A.api("PATCH", "doc/trip/config", {
  fields: [
    { key: "km", label: "Distance", type: "number", unit: "km" },
    {
      key: "level",
      label: "Level",
      type: "choice",
      options: [
        ["easy", "Easy"],
        ["hard", "Hard"],
      ],
    },
  ],
});
await A.api("PATCH", "doc/places/tasca", { extra: { km: 7.5 } });
await edit("tasca");
await A.has("#f-x-km");
await p.fill("#f-x-km", "about 12");
await save();
ok(
  "a number that isn't one is said at the field, and the form stays",
  (await A.says("#f-x-km-msg", "isn’t a number")) &&
    (await A.count("#f")) === 1 &&
    (await place("tasca")).extra.km === 7.5 &&
    (await p.evaluate(() => document.activeElement?.id === "f-x-km")),
  JSON.stringify((await place("tasca")).extra),
);
await p.fill("#f-x-km", "1.250,5");
await save();
await sleep(300);
ok(
  "a number with two kinds of commas is said at the field too",
  (await place("tasca")).extra?.km === 7.5 && (await A.count("#f")) === 1,
  JSON.stringify((await place("tasca")).extra),
);
await p.fill("#f-x-km", "12,5");
await save();
ok(
  "a comma for the decimals is fine",
  await until(async () => (await place("tasca")).extra?.km === 12.5),
  JSON.stringify((await place("tasca")).extra),
);
await edit("tasca");
await more(A);
await p.fill("#f-bookurl", "www.example.com/table");
await save();
ok(
  "a booking link without https:// gets it",
  await until(async () => (await place("tasca")).bookUrl === "https://www.example.com/table", 4000),
  JSON.stringify((await place("tasca")).bookUrl),
);
await edit("tasca");
await more(A);
await p.fill("#f-bookurl", "ask at the bar");
await save();
ok(
  "words in place of the link are said, and the link stays",
  (await A.says("#f-bookurl-msg", "isn’t a link", 4000)) &&
    (await place("tasca")).bookUrl === "https://www.example.com/table",
  JSON.stringify((await place("tasca")).bookUrl),
);
await drop();

// --- photos ---
const jpg = async (r, g, b) =>
  sharp({ create: { width: 900, height: 600, channels: 3, background: { r, g, b } } })
    .jpeg()
    .toBuffer();
const file = (name, buffer, mimeType = "image/jpeg") => ({ name, mimeType, buffer });
const photos = '#f input[type="file"]:not([multiple])';
const red = file("red.jpg", await jpg(200, 20, 20));
const blue = file("blue.jpg", await jpg(20, 20, 200));
await edit("tasca");
/** The address of the main photo that the form shows ("": none). */
const thumb = () => p.evaluate(() => document.querySelector("#f-photo-row img")?.getAttribute("src") || "");
let upload = () => {};
const uploading = new Promise((r) => {
  upload = () => r(null);
});
await p.route("**/api/upload", async (r) => {
  await uploading;
  await r.continue();
});
await p.setInputFiles(photos, red);
ok("a photo just chosen shows while it uploads", await until(async () => (await thumb()).startsWith("blob:"), 5000));
upload();
await A.says("#f-photo", "Photo uploaded");
ok(
  "then the uploaded one shows",
  await until(async () => /\/blob\/[0-9a-f]{32}-s$/.test(await thumb()), 5000),
  await thumb(),
);
await p.unroute("**/api/upload");
ok(
  "the same photo can be chosen again (the browser says nothing when the choice is what it was)",
  (await val(photos)) === "",
  await val(photos),
);
await p.setInputFiles(photos, file("broken.jpg", Buffer.from("not a picture")));
ok(
  "a broken photo is said, and the one before stays",
  await A.says("#f-photo", "can’t be opened here"),
  await A.text("#f-photo"),
);
await p.setInputFiles(photos, file("IMG_1.HEIC", Buffer.from("....ftypheic"), "image/heic"));
ok(
  "a photo this browser can't read is said",
  await A.says("#f-photo", "can’t be opened here"),
  await A.text("#f-photo"),
);
// the first upload is slow, the second quick: the photo is the one that was chosen last
let n = 0;
let letGo = () => {};
const slow = new Promise((r) => {
  letGo = () => r(null);
});
const ids = [];
await p.route("**/api/upload", async (r) => {
  const at = n++;
  const answer = await r.fetch();
  ids[at] = (await answer.json()).id;
  if (!at) await slow;
  await r.fulfill({ response: answer });
});
await p.setInputFiles(photos, red);
await until(() => ids[0]);
await p.setInputFiles(photos, blue);
await until(() => ids[1]);
await sleep(500);
letGo();
await A.until(() => !(/** @type {any} */ (document.querySelector('#f button[type="submit"]')).disabled));
await save();
ok(
  "two photos chosen one after the other: the last one stays, also when the first arrives later",
  await until(async () => (await place("tasca")).img === `asset:${ids[1]}`, 4000),
  `${ids.indexOf((await place("tasca")).img?.slice(6))}`,
);
await p.unroute("**/api/upload");
// removed while it is on its way
await edit("tasca");
let go2 = () => {};
const hold = new Promise((r) => {
  go2 = () => r(null);
});
await p.route("**/api/upload", async (r) => {
  const answer = await r.fetch();
  await hold;
  await r.fulfill({ response: answer });
});
await p.setInputFiles(photos, red);
await A.says("#f-photo", "Uploading");
await A.clickText("#f-photo-row button", /^Remove$/);
go2();
await A.until(() => !(/** @type {any} */ (document.querySelector('#f button[type="submit"]')).disabled));
await sleep(300);
await save();
ok(
  "a photo removed while a new one was on its way stays removed",
  await until(async () => !(await place("tasca")).img, 4000),
  JSON.stringify((await place("tasca")).img),
);
await p.unroute("**/api/upload");
// many at once: six at most
await edit("tasca");
await p.setInputFiles(
  '#f input[type="file"][multiple]',
  Array.from({ length: 9 }, (_, i) => file(`g${i}.jpg`, i % 2 ? red.buffer : blue.buffer)),
);
await A.until(
  () =>
    !(/** @type {any} */ (document.querySelector('#f button[type="submit"]')).disabled) &&
    document.querySelectorAll("#f-gallery .galthumb").length > 0,
);
ok("and it says that three had no room", await A.says("#f", "No room for more than 6 photos here. Not added: 3"));
await save();
ok(
  "of nine photos chosen at once six are kept",
  await until(async () => (await place("tasca")).imgs?.length === 6),
  String((await place("tasca")).imgs?.length),
);

// --- another language while something is typed ---
await A.api("PATCH", "doc/places/pastelaria", {
  tips: "Go early",
  tr: { ru: { name: "Пекарня", about: "Тёплые пирожные", tips: "Приходите рано" } },
});
const lang = async (l) => {
  await A.api("POST", "me", { lang: l });
  await A.toList();
  await p.reload();
  await A.until((x) => document.documentElement.lang === x && document.querySelectorAll("#scroll .card").length > 0, l);
};
await lang("ru");
await A.says('[data-id="pastelaria"]', "Пекарня");
await edit("pastelaria");
ok(
  "the form holds the translation",
  await A.until(() => /** @type {any} */ (document.querySelector("#f-name")).value === "Пекарня"),
);
await p.fill("#f-tips", "Черновик");
await A.back();
await A.gone("#f");
await lang("en");
await edit("pastelaria");
await A.has("#f-draft");
await save();
await A.gone("#f");
await until(async () => (await place("pastelaria")).tr?.ru?.tips === "Черновик");
let d = await place("pastelaria");
ok(
  "a draft written in another language is saved in that language, and the original stays",
  d.name === "Pastelaria Exemplo" &&
    d.about === "Custard tarts warm from the oven." &&
    d.tips === "Go early" &&
    d.tr?.ru?.tips === "Черновик" &&
    d.tr.ru.name === "Пекарня",
  JSON.stringify({ name: d.name, about: d.about, tips: d.tips, tr: d.tr }),
);
// the person chooses another language on another device while the form is open here: the phone hears of it when it connects again
const live = /** @type {any[]} */ ([]);
await A.ctx.routeWebSocket(/\/api\/live/, (ws) => {
  live.push(ws);
  ws.connectToServer();
});
await lang("en");
await A.live();
const switched = async (l) => {
  await A.api("POST", "me", { lang: l });
  await live.at(-1).close();
  if (!(await A.until((x) => document.documentElement.lang === x, l, 60_000)))
    throw new Error(`the app didn't switch to ${l}`);
};
await edit("pastelaria");
await p.fill("#f-hours", "Open from nine");
await switched("ru");
await save();
await A.gone("#f");
await until(async () => (await place("pastelaria")).hours === "Open from nine");
d = await place("pastelaria");
ok(
  "a form that was opened in English saves English, whatever language the app is in by then",
  d.hours === "Open from nine" && !d.tr?.ru?.hours,
  JSON.stringify({ hours: d.hours, tr: d.tr?.ru }),
);
await lang("en");
await A.click("#tripBtn2");
await A.click("#briefEdit");
await A.has("#bt");
await p.fill("#bt", "English plan");
await switched("ru");
await A.click("#bf .primary");
await until(async () => (await get(t, "trip", "brief"))?.data.text === "English plan");
const brief = (await get(t, "trip", "brief")).data;
ok(
  "trip info that was opened in English saves English, whatever language the app is in by then",
  brief.text === "English plan" && !brief.tr?.ru,
  JSON.stringify(brief).slice(0, 200),
);
// a note that nobody has written yet, by someone who reads Russian in a trip that began in English
// (alone on the trip: a group writes comments)
const solo = await emptyTrip({ name: "Alone", owner: "Sole" });
const first = { name: "First note", cat: "food", lat: 38.7111, lng: -9.1367, order: 1 };
must(await solo.api(solo.owner, "PUT", "doc/places/t-first", first));
const S = await open(solo, "owner", { cards: 1 });
const speak = async (l) => {
  await S.api("POST", "me", { lang: l });
  await S.toList();
  await S.p.reload();
  await S.until((x) => document.documentElement.lang === x && !!document.querySelector("#scroll .card"), l);
};
await speak("ru");
await S.openPlace("t-first");
await S.click("#noteEdit");
await S.p.fill("#noteText", "Вход со двора");
await S.click("#nf .primary");
const noted = await S.says("#notes", "Вход со двора", 5000);
await speak("en");
await S.openPlace("t-first");
ok(
  "the first note on a place shows to everyone, whatever language it is written in",
  noted && (await S.says("#notes", "Вход со двора", 5000)),
  JSON.stringify(await place("t-first")),
);
await lang("en");

// --- double taps ---
const count = async (name) =>
  (await docs(t)).filter((x) => x.col === "places" && !x.deleted && x.data.name === name).length;
await A.toList();
await A.click("#addBtn");
await A.has("#f-name");
await p.fill("#f-name", "Twice 🍕 مرحبا");
await A.click("#f-cat");
await p.locator('#f button[type="submit"]').dblclick();
ok(
  "Save pressed twice makes one place",
  (await until(async () => (await count("Twice 🍕 مرحبا")) >= 1)) &&
    (await sleep(1500), await count("Twice 🍕 مرحبا")) === 1,
  String(await count("Twice 🍕 مرحبا")),
);

// --- a filter that is on also counts for a search ---
await A.toList();
await A.click("#fOpen");
await A.clickText("#fpanel .chip", /Free/);
await A.click("#sOpen");
await p.fill("#tq", "tasca exemplo");
ok(
  "a search that finds nothing because of a filter offers to clear it",
  (await A.has("#emptyList")) &&
    (await A.until(
      () => [...document.querySelectorAll("#emptyList button")].some((b) => b.textContent === "Clear filters"),
      undefined,
      4000,
    )),
  await A.text("#emptyList"),
);
await A.clickText("#emptyList button", /Clear filters/);
ok("after the filter was cleared, the search finds it", await A.has('[data-id="tasca"]'));
await A.click("#tqx");

// --- the history says in words what was changed ---
await A.api("PATCH", "doc/places/tasca", {
  day: "2027-04-13",
  time: "20:30",
  bookRef: "EX-1",
  crowd: "busy",
  veg: "ok",
});
await A.openPlace("tasca");
await A.click("#hist");
await A.says(".arow", "EX-1");
const said = await A.texts(".arow:first-of-type li b");
ok(
  "the history has a name for every field of the form",
  said.length >= 4 && !said.some((x) => /^(day|time|bookRef|crowd|veg)$/.test(x)),
  said.join(" | "),
);

// --- the place is deleted on another phone while its form is open ---
await edit("sample-5");
await p.fill("#f-notes", "Typed for nothing?");
await t.api(t.owner, "DELETE", "doc/places/sample-5");
await A.until(() => !document.querySelector('[data-id="sample-5"]'));
ok(
  "a place that was deleted meanwhile: the form says so, keeps what was typed, and offers to add it again",
  (await A.has("#f-gone")) &&
    (await A.says('#f button[type="submit"]', "Add it again")) &&
    (await val("#f-notes")) === "Typed for nothing?",
  await A.text("#f"),
);
await drop();

// --- a new place that the server refuses while it is open for a change ---
const make = async (name) => {
  await A.toList();
  await A.click("#addBtn");
  await A.has("#f-name");
  await p.fill("#f-name", name);
  await A.click("#f-cat");
};
const box = async () => (await waiting(A)).filter(([k]) => k.startsWith("no:")).map(([, v]) => v);
let answer = () => {};
const asked = new Promise((r) => {
  answer = () => r(null);
});
await p.route("**/api/doc/places/u-*", async (r) => {
  if (r.request().method() !== "PUT") return r.fallback();
  await asked;
  await r.fulfill({ status: 507, contentType: "application/json", body: '{"error":"quota"}' });
});
await make("No room");
await save();
await A.click("#edit");
await A.has("#f");
await p.locator("#f-tips").fill("Typed later", { force: true });
answer();
await until(async () => (await box()).length === 1);
await A.has("#notSaved");
await A.toasts();
await p.evaluate(() => {
  /** @type {any} */ (window).__toasts.length = 0;
});
await save();
ok(
  "a change of a new place that was refused goes along with it to “Not saved”",
  (await until(async () => (await box())[0]?.body.tips === "Typed later", 5000)) &&
    !(await A.toasts()).some((x) => x === "Saved" || x.includes("deleted")),
  JSON.stringify([await A.toasts(), (await box()).map((x) => x.body)]),
);
await p.unroute("**/api/doc/places/u-*");
await A.click("#notSaved");
await A.clickText("#notSavedList button", /^Discard$/);
await A.gone("#notSaved");
await A.toList();

// --- the settings change while a new place is typed, or waits to be sent ---
const own = {
  food: { name: "Food", icon: "food" },
  boats: { name: "Boats", icon: "star" },
  caves: { name: "Caves", icon: "star" },
};
const setCats = async (body) => {
  const r = must(await t.api(t.owner, "PATCH", "doc/trip/config", body));
  await A.heard("trip", "config", r.version);
};
await setCats({ base: "none", categories: own });
await make("Typed meanwhile");
await A.click('#f-cats input[value="boats"]');
await setCats({ categories: { food: own.food, caves: own.caves } });
ok(
  "the category of a new place is gone: the form shows the first one, where such places are",
  await A.until(
    () => /** @type {any} */ (document.querySelector("#f-cats input:checked"))?.value === "food",
    undefined,
    5000,
  ),
);
await save();
const named = async (name) =>
  (await docs(t)).find((x) => x.col === "places" && !x.deleted && x.data.name === name)?.data;
ok(
  "the new place is saved in the category that the form shows",
  (await until(async () => await named("Typed meanwhile"), 6000))?.cat === "food",
  JSON.stringify((await box()).map((x) => x.message)),
);
let send = () => {};
const wait = new Promise((r) => {
  send = () => r(null);
});
await p.route("**/api/doc/places/u-*", async (r) => {
  await wait;
  await r.continue();
});
await make("Sent too late");
await A.click('#f-cats input[value="caves"]');
await save();
await A.gone("#f");
await setCats({ categories: { food: own.food }, fields: null });
send();
await A.click("#notSaved");
await A.clickText("#notSavedList button", /Try again/);
ok(
  "a place that waited longer than its category was there can be sent again",
  (await until(async () => await named("Sent too late"), 6000))?.cat === "food" && (await box()).length === 0,
  JSON.stringify((await box()).map((x) => x.message)),
);
// --- a phone that keeps a strip at the bottom for its own swipe: the bar with Save stands right above it ---
const F = await open(t, "ben", { viewport: { width: 393, height: 793 } });
const phone = await F.ctx.newCDPSession(F.p);
for (const strip of [34, 0]) {
  await phone.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: strip } });
  await F.toList();
  await F.openPlace("tasca");
  await F.click("#edit");
  await F.has("#f .formbar");
  const ends = () =>
    F.p.evaluate(() => ({
      bar: Math.round(document.querySelector(".formbar").getBoundingClientRect().bottom),
      list: Math.round(document.querySelector("#scroll").getBoundingClientRect().bottom),
    }));
  const isRight = ({ bar, list }) => bar === 793 - strip && list === 793 - strip;
  await until(async () => isRight(await ends()), 5000); // the drawer slides up, on a slow computer for longer
  await sleep(300); // and there it stays
  const now = await ends();
  ok(`a strip of ${strip}px: nothing of the form shows under the bar with Save`, isRight(now), JSON.stringify(now));
}
await phone.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: 34 } });
await F.toList();
await F.p.focus("#handle");
await F.p.keyboard.press("Home");
await sleep(600);
const listEnd = await F.p.evaluate(() => {
  const list = document.querySelector("#scroll");
  list.scrollTop = list.scrollHeight;
  return {
    list: Math.round(list.getBoundingClientRect().bottom),
    last: Math.round([...document.querySelectorAll("#scroll .card, #doneFold")].at(-1).getBoundingClientRect().bottom),
  };
});
ok(
  "a list scrolls through the strip, and its end stays above it",
  listEnd.list === 793 && listEnd.last <= 793 - 34,
  JSON.stringify(listEnd),
);

// --- English text in an app that goes from right to left is written from left to right, and an empty field starts at the right ---
await F.p.evaluate(() => {
  document.documentElement.dir = "rtl"; // (as Hebrew does)
});
await F.openPlace("tasca");
await F.click("#edit");
await F.has("#f-about");
await more(F);
const directions = () =>
  F.p.evaluate(() =>
    Object.fromEntries(
      ["name", "about", "hours", "tips", "notes", "addr", "tags", "bookhow", "bookref"].map((id) => {
        const field = /** @type {any} */ (document.querySelector(`#f-${id}`));
        return [id, getComputedStyle(field).direction];
      }),
    ),
  );
const fields = ["name", "about", "hours", "tips", "notes", "addr", "tags", "bookhow", "bookref"];
for (const id of fields) await F.p.fill(`#f-${id}`, "Flat enough.");
const english = await directions();
ok(
  "right to left: a field with English text goes from left to right",
  fields.every((id) => english[id] === "ltr"),
  JSON.stringify(english),
);
for (const id of fields) await F.p.fill(`#f-${id}`, "");
const empty = await directions();
ok(
  "right to left: an empty field starts at the right",
  fields.every((id) => empty[id] === "rtl"),
  JSON.stringify(empty),
);
await done();
