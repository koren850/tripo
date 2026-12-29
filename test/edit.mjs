// Editing on two phones (Anna, the owner, and Ben, an editor): a save sends only what was changed in the form, so it never
// undoes what the other phone changed while the form was open.   test/local.sh edit
import { docs, done, get, more, ok, open, sampleTrip, until } from "./helpers.mjs";

const t = await sampleTrip();
const A = await open(t);
const B = await open(t, "ben");
const id = "t-edit";
const path = `doc/places/${id}`;
/** What this phone's app sends (its own edits; the api() calls here are not seen). */
for (const d of [A, B]) {
  d.sent = [];
  d.p.on("request", (r) => {
    if (/^(PATCH|PUT)$/.test(r.method()) && r.url().includes("/api/doc/")) d.sent.push(r.postDataJSON());
  });
}
const place = async () => (await get(t, "places", id)).data;
const becomes = (fits) => until(async () => fits(await place()));
const openForm = async (d) => {
  await d.toList();
  await d.openPlace(id);
  await d.click("#edit");
  await d.has("#f-name");
  d.sent.length = 0;
};
const save = (d) => d.click('#f button[type="submit"]');
/** Ben's change, then wait until Anna's phone has it, under her open form. */
const benChanges = async (body, to = ["places", id]) => {
  const { body: r } = await B.api("PATCH", `doc/${to.join("/")}`, body);
  if (!(await A.heard(to[0], to[1], r.version)))
    throw new Error(`Ben's change didn't reach Anna's phone: ${JSON.stringify(r)}`);
};

await A.live();
await B.live();
await A.api("PATCH", "doc/trip/config", {
  fields: [
    { key: "dogs", label: "Dogs welcome", type: "yesno" },
    { key: "seats", label: "Seats", type: "number" },
  ],
});
// no notes, keywords, booking or ticks at all: the form shows them as empty, which must not count as a change
await A.api("PUT", path, { name: "Edit Test", cat: "food", lat: 38.7111, lng: -9.1367, hours: "9-17", order: 1 });

// --- another phone writes notes while the form is open ---
await openForm(A);
await benChanges({ notes: "Ben's note", must: true, tags: ["terrace"], extra: { seats: 12 } });
await A.p.fill("#f-hours", "10-18");
await A.p.selectOption("#f-x-dogs", "no");
await save(A);
await becomes((d) => d.hours === "10-18");
let d = await place();
ok(
  "only the changed fields are sent",
  A.sent.length === 1 && Object.keys(A.sent[0]).sort().join() === "extra,hours",
  JSON.stringify(A.sent),
);
ok(
  "the other phone's notes, keywords and wishlist survive the save",
  d.notes === "Ben's note" && d.must === true && d.tags?.[0] === "terrace",
  JSON.stringify({ notes: d.notes, must: d.must, tags: d.tags }),
);
ok(
  "one own field changed here, another there: both kept (“No” too)",
  d.extra?.dogs === false && d.extra?.seats === 12,
  JSON.stringify(d.extra),
);

// --- keywords added on both phones ---
await openForm(A);
await benChanges({ $add: { tags: ["view"] } });
await more(A);
await A.p.fill("#f-tags", "terrace, wine");
await save(A);
await becomes((x) => x.tags?.includes("wine"));
ok(
  "keywords added on two phones are all kept",
  (await place()).tags.slice().sort().join() === "terrace,view,wine",
  JSON.stringify((await place()).tags),
);

// --- nothing changed in the form ---
await openForm(A);
await benChanges({ notes: "Ben again", hours: "11-19" });
await save(A);
ok("an untouched form says so", await A.toasted("No changes"));
d = await place();
ok(
  "saving an untouched form sends nothing",
  A.sent.length === 0 && d.notes === "Ben again" && d.hours === "11-19",
  JSON.stringify(A.sent),
);

// --- both write the notes: nobody's words disappear unseen ---
await openForm(A);
await A.p.fill("#f-notes", "Anna's words");
await benChanges({ notes: "Ben's newer words" });
await save(A);
ok(
  "notes someone else changed meanwhile are not replaced unseen",
  (await A.has("#notSaved")) && (await place()).notes === "Ben's newer words",
  (await place()).notes,
);
await A.click("#notSaved");
ok(
  "notes that two people changed: both texts are shown",
  (await A.says("#notSavedList", "Anna's words")) && (await A.says("#notSavedList", "Ben's newer words")),
  await A.text("#notSavedList"),
);
await A.clickText("#notSavedList button", /Use mine/);
ok(
  "notes that two people changed: the person decides which stay",
  (await becomes((x) => x.notes === "Anna's words")) && (await A.gone("#notSaved")),
);

// --- the notes, written on the page itself ---
const openNote = async (d) => {
  await d.toList();
  await d.openPlace(id);
  await d.click("#noteEdit");
  await d.has("#noteText");
  d.sent.length = 0;
};
await openNote(A);
await A.p.fill("#noteText", "On the page\nin two lines");
await benChanges({ hours: "8-20" });
await A.click('#nf button[type="submit"]');
ok(
  "a note written on the page sends only the note",
  (await becomes((x) => x.notes === "On the page\nin two lines" && x.hours === "8-20")) &&
    Object.keys(A.sent[0] || {}).join() === "notes",
  JSON.stringify(A.sent),
);
await openNote(A);
await A.p.fill("#noteText", "Anna on the page");
await benChanges({ notes: "Ben at the same time" });
ok("an open note keeps its text when someone else's comes", (await A.p.inputValue("#noteText")) === "Anna on the page");
await A.click('#nf button[type="submit"]');
ok(
  "a note that someone else changed meanwhile is not replaced unseen",
  (await A.has("#notSaved")) && (await place()).notes === "Ben at the same time",
);
await A.click("#notSaved");
await A.clickText("#notSavedList button", /Use mine/);
ok("…and mine can be chosen", (await becomes((x) => x.notes === "Anna on the page")) && (await A.gone("#notSaved")));
await openNote(A);
await A.click("#noteCancel");
ok("nothing typed: Cancel just closes", (await A.gone("#nf")) && (await A.has("#notes")));
await A.click("#noteEdit");
await A.p.fill("#noteText", "Half a thought");
await A.click("#noteCancel");
ok("something typed: Cancel asks", await A.says("#nf [role=alert]", "Throw away what you typed?"));
await A.clickText("#nf button", /^Keep$/);
await A.toList();
ok("left with something typed: kept as a draft", await A.toasted("Kept as a draft"));
await A.openPlace(id);
ok("the draft is there again", (await A.has("#noteText")) && (await A.p.inputValue("#noteText")) === "Half a thought");
await A.click("#noteCancel");
await A.click("#noteDiscard");
ok("thrown away, the note is as it was", await A.says("#notes p", "Anna on the page"));

// --- who may delete ---
await openForm(B);
ok("an editor reads who can delete", (await B.says("#f-nodel", "Only an owner")) && !(await B.count("#f-del")));
await B.toList();
ok("and finds no Delete on the page of someone else's place", await B.openPlace(id).then(() => B.gone("#del")));
await B.toList();
await B.click("#addBtn");
await B.p.fill("#f-name", "Ben's mistake");
await B.click("#f-cat");
await B.click('#f button[type="submit"]');
await B.says(".dtitle", "Ben's mistake");
const bens = await until(async () => (await docs(t)).find((d) => d.data?.name === "Ben's mistake" && !d.deleted));
const isThere = async () => !!(await get(t, "places", bens.id));
await B.click("#del");
await B.click("#delYes");
ok("an editor deletes a place they added", await until(async () => !(await isThere())));
await B.click("#undoBtn");
ok("and takes it back", (await until(isThere)) && !(await B.count("#notSaved")));
await B.openPlace(bens.id);
await B.click("#edit");
await B.click("#f-del");
ok("the form says where it is found again", await B.says("#f-confirm", "⋯ → History"));
await B.click("#f-del2");
await until(async () => !(await isThere()));
await B.click("#menuBtn");
await B.click("#actBtn");
await B.clickText(".arow button", /Bring it back/);
ok("the deleted place comes back from the history", await until(isThere));
await B.toList();

// --- unticking and clearing are changes ---
await openForm(A);
await A.p.uncheck("#f-must");
await A.p.fill("#f-notes", "");
await save(A);
ok(
  "unticking and clearing are sent",
  (await becomes((x) => !x.must && !x.notes)) &&
    Object.keys(A.sent[0] || {})
      .sort()
      .join() === "must,notes",
  JSON.stringify(A.sent),
);

// --- a stored value the form can't save back can be cleared ---
await benChanges({ bookUrl: "www.example.com" });
await openForm(A);
await more(A);
await A.p.fill("#f-bookurl", "");
await save(A);
ok("clearing a stored link without http is saved", await becomes((x) => !x.bookUrl), JSON.stringify(A.sent));
// a stay has no card in the list, so this goes on from the place's page the save left open
await benChanges({ cat: "stay", to: "2030-01-05" });
await A.has(".staybox");
await A.click("#edit");
await A.has("#f-to");
A.sent.length = 0;
await A.p.fill("#f-to", "");
await save(A);
ok("clearing a check-out with no check-in is saved", await becomes((x) => !x.to), JSON.stringify(A.sent));
await benChanges({ cat: "food" });

// --- when a place is planned ---
await openForm(A);
await A.p.fill("#f-day", "2027-04-13");
await A.p.fill("#f-time", "20:30");
await more(A);
await A.p.fill("#f-bookref", " EX-42 ");
await save(A);
ok(
  "day, time and booking reference are saved",
  (await becomes((x) => x.day === "2027-04-13" && x.time === "20:30" && x.bookRef === "EX-42")) &&
    Object.keys(A.sent[0]).sort().join() === "bookRef,day,time",
  JSON.stringify(A.sent),
);
ok(
  "day, time and booking reference are shown on the place's page",
  (await A.has(".planned")) &&
    (await A.texts(".planned")).join(" ").includes("13 April, 20:30") &&
    (await A.texts(".planned")).join(" ").includes("EX-42"),
  (await A.texts(".planned")).join(" | "),
);
await A.toList();
ok(
  "the planned day is shown on the place's card",
  await A.says(`[data-id="${id}"] .facts`, "13 April, 20:30"),
  await A.text(`[data-id="${id}"]`),
);
await openForm(A);
ok(
  "the form shows them again",
  (await A.p.inputValue("#f-day")) === "2027-04-13" && (await A.p.inputValue("#f-time")) === "20:30",
);
await A.p.fill("#f-day", "");
await A.p.fill("#f-time", "");
await save(A);
ok(
  "clearing them takes the place out of the plan",
  await becomes((x) => !x.day && !x.time && x.bookRef === "EX-42"),
  JSON.stringify(A.sent),
);
await openForm(A);
await A.p.focus("#f-day");
await A.p.keyboard.type("13");
await save(A);
ok(
  "a date that is only half typed is not dropped without a word",
  (await A.says("#f-plan-msg", "isn’t complete")) && (await A.count("#f")) === 1,
);
await A.click("#f-discard").catch(() => {});
await A.back();
await A.toList();

// --- pasted links ---
await openForm(A);
await A.p.fill("#f-where", "https://www.google.com/maps/place/x/@38.7000,-9.1000,17z/data=!8m2!3d38.7123!4d-9.1345");
ok("a place link sets the place's own pin", await A.says("#f-ll", "38.71230, -9.13450"), await A.text("#f-ll"));
await A.p.fill("#f-where", "https://maps.google.com/?q=38.7222,-9.1367"); // the same longitude as the stored pin
await save(A);
ok(
  "a moved pin is sent whole, even if one half is the same",
  await until(() => A.sent[0]?.lat === 38.7222 && A.sent[0].lng === -9.1367),
  JSON.stringify(A.sent),
);

// --- delete is the owner's ---
await openForm(A);
await openForm(B);
ok(
  "the owner has Delete, an editor hasn't",
  (await A.count("#f-del")) === 1 &&
    (await B.count("#f-del")) === 0 &&
    (await B.count('#f button[type="submit"]')) === 1,
);

const isAt = (x) => until(() => A.p.evaluate((id) => document.activeElement?.id === id, x), 4000);
await A.click("#f-del");
ok("the question of Delete has the focus on Keep", await isAt("f-keep"));
await A.click("#f-keep");
ok("after Keep the focus is back on Delete", await isAt("f-del"));

// --- trip info ---
const openBrief = async (x) => {
  await x.toList();
  await x.click("#tripBtn2");
  await x.click("#briefEdit");
  await x.has("#bt");
  x.sent.length = 0;
};
const brief = async () => (await get(t, "trip", "brief")).data.text;
await openBrief(A);
ok("Edit puts the focus into the text of the trip info", await isAt("bt"));
ok("the text of the trip info has a name", (await A.p.getAttribute("#bt", "aria-label")) === "Trip info");
await benChanges({ text: "Ben's plan" }, ["trip", "brief"]); // it arrives under the open editor
await A.click("#bf .primary");
ok(
  "untouched trip info is not saved over the other phone's",
  (await A.toasted("No changes")) && A.sent.length === 0 && (await brief()) === "Ben's plan",
  JSON.stringify(A.sent),
);
ok("after Save the focus is back on Edit", await isAt("briefEdit"));
await openBrief(A);
await A.click("#bc");
ok("after Cancel too", await isAt("briefEdit"));
await openBrief(A);
await A.p.fill("#bt", "Anna's plan");
await A.click("#bc");
ok("Cancel asks before it drops what was typed", await A.has("#leaveUnsaved"));
await A.clickText("dialog button", /^Stay here$/);
ok("and the text is still there", (await A.p.inputValue("#bt")) === "Anna's plan");
await A.click("#bf .primary");
ok("changed trip info is saved", await until(async () => (await brief()) === "Anna's plan"));
await done();
