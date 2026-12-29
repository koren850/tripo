// A place's page where it was easy to lose something or to be told something wrong: the links of a stay, a question left
// open, a booking without its tick, opening hours that were changed by hand.   test/local.sh place-edges
import { docs, done, emptyTrip, more, must, ok, open, openMapPanel, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip();
const put = async (id, d) =>
  must(await t.api(t.owner, "PUT", `doc/places/${id}`, { cat: "food", lat: 38.7111, lng: -9.1367, order: 1, ...d }));
await put("e-stay", {
  name: "Edge Flat",
  cat: "stay",
  links: [{ url: "https://flat.example/1", title: "The listing" }],
});
await put("e-one", { name: "Edge One" });
await put("e-two", { name: "Edge Two" });
const always = Object.fromEntries(
  ["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["00:00", "24:00"]]]),
);
const A = await open(t);
const { p } = A;
await A.live();
const save = async () => {
  await A.click('#f button[type="submit"]');
  await A.has(".dtitle");
};
/** Open a place by its link, as from a chat. */
const byLink = async (id, name) => {
  await p.evaluate((x) => (location.hash = `#place/${x}`), id);
  if (!(await A.says(".dtitle", name))) throw new Error(`${name} didn't open: ${await A.text(".dtitle")}`);
};

await byLink("e-stay", "Edge Flat");
ok("the links of a stay are on its page", await A.has('#scroll a[href="https://flat.example/1"]', 3000));

await byLink("e-one", "Edge One");
await A.click("#del");
await A.says("#delYes", "Edge One");
await byLink("e-two", "Edge Two");
ok("“Delete?” asked for one place is not asked for the next", !(await A.count("#delYes")), await A.text("#delYes"));

/* ---------- a booking ---------- */
await A.click("#edit");
await more(A);
await p.fill("#f-bookurl", "table.example/edge");
await save();
ok(
  "a booking link shows without the tick “Book ahead”, and asks for nothing",
  (await A.has('.bookbox a[href="https://table.example/edge"]', 3000)) && !(await A.count("#tBooked")),
);
await A.click("#edit");
await more(A);
await p.check("#f-booked");
await p.fill("#f-bookref", "QX-7");
await save();
ok(
  "“Booked” alone says so on the page, with its reference, once",
  (await A.says(".bookbox.ok", "Booked", 3000)) && (await A.text("#scroll")).split("QX-7").length === 2,
  await A.text("#scroll"),
);

/* ---------- a long text ---------- */
await put("e-long", { name: "Edge Long", about: "word ".repeat(700).trim(), notes: "note ".repeat(1000).trim() });
await A.toList();
await byLink("e-long", "Edge Long");
await A.click("#noteEdit");
await A.has("#noteText");
await p.locator("#noteText").press("End");
await p.keyboard.type(" and more");
const longNote = await p.inputValue("#noteText");
await A.click("#nf .primary");
await A.gone("#nf");
await A.click("#edit");
await A.has("#f-about");
await p.locator("#f-about").press("Control+End");
await p.keyboard.type(" and more");
const longAbout = await p.inputValue("#f-about");
await save();
ok(
  "a long text that an assistant wrote can be corrected",
  longNote.endsWith(" and more") && longAbout.endsWith(" and more"),
  `${longNote.length} ${longAbout.length}`,
);

/* ---------- deleted while a note is being written on it ---------- */
await put("e-gone", { name: "Edge Gone", notes: "From before" });
await A.toList();
await byLink("e-gone", "Edge Gone");
await A.click("#noteEdit");
await A.has("#noteText");
await p.fill("#noteText", "Half a note");
await A.click("#del");
await A.click("#delYes");
ok(
  "a place deleted here with a note begun on it: the list with Undo, and no form for what is gone",
  (await A.says("#undo", "Edge Gone")) && (await A.has("#listTitle")) && !(await A.count("#f")),
  await A.text("#sheethead"),
);
await A.click("#undoBtn");
await A.toasted("is back");
await byLink("e-gone", "Edge Gone");
ok(
  "Undo brings the note back as well",
  await A.until(
    () => /** @type {any} */ (document.querySelector("#noteText"))?.value === "Half a note",
    undefined,
    5000,
  ),
);
await A.click("#noteCancel");
await A.click("#noteDiscard");

/* ---------- the opening hours ---------- */
await put("e-hours", { name: "Edge Hours", hours: "All day", open: always });
await A.toList();
await byLink("e-hours", "Edge Hours");
await A.says("#openNow", "Open now");
await A.click("#edit");
await A.has("#f-hours");
await p.fill("#f-hours", "Only on request");
await save();
ok(
  "hours changed by hand: nothing says “Open now” by the old ones",
  (await A.says("#scroll", "Only on request", 3000)) && !(await A.count("#openNow, .week")),
  await A.text("#scroll"),
);

/* ---------- a photo when the trip is full ---------- */
await p.route("**/api/upload", (r) => r.fulfill({ status: 507, json: { error: "quota" } }));
await A.click("#edit");
await more(A);
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);
await p.setInputFiles('#f input[type="file"]:not([multiple])', { name: "x.png", mimeType: "image/png", buffer: png });
ok(
  "a photo that has no room says so, and who can make some",
  await A.says("#f", "no space left", 5000),
  await A.text("#f"),
);
await p.unroute("**/api/upload");

/* ---------- beyond the date line ---------- */
const world = await emptyTrip({ name: "World", owner: "Me" });
const W = await open(world, "owner", {
  cards: 0,
  viewport: { width: 1600, height: 900 },
  isMobile: false,
  hasTouch: false,
});
await W.until(() => !!(/** @type {any} */ (window).__map));
await W.click("#addBtn");
await W.click("#f-pick");
await W.has("#pinHere");
await W.p.evaluate(() => /** @type {any} */ (window).__map.setView([-17, 190], 4, { animate: false }));
await W.click("#pinHere");
await W.p.fill("#f-name", "Edge Island");
await W.click("#f-cats input");
await W.click('#f button[type="submit"]');
const island = await until(async () => (await docs(world, "places")).find((x) => x.data.name === "Edge Island"), 5000);
ok("a pin put beyond the date line is saved where it stands", island?.data.lng < -160, JSON.stringify(island));

/* ---------- more pasted than a field takes, and the box of the offline map on a wide screen ---------- */
const L = await open(t, "anna", { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
await openMapPanel(L);
await L.p.evaluate(() => (location.hash = "#place/e-two"));
await L.says(".dtitle", "Edge Two");
ok("a place that is opened closes the box of the offline map", await L.gone("#offPanel", 3000));
must(await t.api(t.owner, "PATCH", "doc/places/e-two", { notes: "From before" }));
await L.click("#noteEdit");
await L.has("#noteText");
const paste = (letters) =>
  L.p.evaluate((n) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "a".repeat(n));
    const field = /** @type {any} */ (document.querySelector("#noteText"));
    field.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true }));
  }, letters);
await paste(100);
ok("a text that fits is pasted without a word", !(await L.toasted("too long", 500)));
await paste(9000);
ok("one that doesn't fit is said to be cut", await L.toasted("too long", 3000));

await done();
