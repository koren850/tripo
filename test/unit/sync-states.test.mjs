// The app's data layer in the moments between its states: phones.mjs runs the real code of web/src/data/ in Node, with a
// made-up clock, network and browser storage. The random stories are in sync-model.test.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { Phone, World } from "./phones.mjs";

const EDITS = "tm-edits-sample";
async function setup(seed = 1) {
  const w = new World(seed);
  w.write("cem", "create", "i18n", "ru", { name: "Русский", strings: {} });
  w.write("cem", "create", "places", "cafe", { name: "Cafe", cat: "food", notes: "first" });
  const anna = new Phone(w, "anna"), tab = anna.open();
  await w.run(20_000);
  assert.deepEqual([tab.state.live, tab.state.loaded, tab.state.pending], [true, true, 0]);
  return { w, anna, tab, notes: () => w.docs()["places/cafe"].notes };
}
const waiting = (phone) => [...phone.disk(EDITS)].filter(([k]) => k.startsWith("op:")).map(([, v]) => v);
const refused = (phone) => [...phone.disk(EDITS)].filter(([k]) => k.startsWith("no:")).map(([, v]) => v);

test("the phone's storage refuses an edit, and the app is closed: the edit is sent at the next start", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false); anna.full = true;
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(2000);
  assert.equal(tab.state.pending, 1, "the screen says that it waits");
  tab.close(); anna.full = false; anna.line(true);
  const again = anna.open();
  await w.run(10_000);
  assert.equal(notes(), "typed");
  assert.deepEqual([again.state.pending, waiting(anna), [...anna.shelf.keys()].filter((k) => k.startsWith("tm-edits-"))], [0, [], []]);
});

test("a language chosen without a connection is kept, also after the next start, and reaches the server", async () => {
  const { w, anna, tab } = await setup();
  anna.langs.anna = "en";
  anna.line(false);
  tab.app.chooseLang("ru");
  await w.run(2000);
  assert.equal(tab.app.lang(), "ru");
  tab.close(); anna.line(true);
  const again = anna.open();
  await w.run(20_000);
  assert.deepEqual([anna.shelf.get("tm.sample.lang"), anna.langs.anna], ["ru", "ru"]);
});

test("notes and their translation, written one after the other: a person's own edit doesn't refuse the next", async () => {
  const { w, anna, tab, notes } = await setup();
  tab.app.db.patchPlace("cafe", { tr: { ru: { notes: "r1" } } });
  while (!waiting(anna)[0]?.sent) await w.run(1); // the first is on its way
  tab.app.db.patchPlace("cafe", { notes: "n2" });
  tab.app.db.patchPlace("cafe", { tr: { ru: { notes: "r3" } } });
  await w.run(20_000);
  assert.deepEqual(refused(anna), []);
  assert.deepEqual([notes(), w.docs()["places/cafe"].tr.ru.notes], ["n2", "r3"]);
});

test("a socket over a dead line: within a minute the screen no longer says live, and a new one is asked for", async () => {
  const { w, anna, tab } = await setup();
  anna.line(false, false); // the browser notices nothing
  await w.run(200);
  for (const s of w.sockets) s.cut = true;
  await w.run(45_000);
  assert.equal(tab.state.live, false);
  anna.line(true, false);
  w.write("cem", "patch", "places", "cafe", { notes: "news" });
  await w.run(40_000);
  assert.deepEqual([tab.state.live, tab.place("cafe").notes], [true, "news"]);
});

test("the phone goes offline: the screen says so at once, and is live again soon after the connection is back", async () => {
  for (let seed = 1; seed <= 4; seed++) { // in some of them the browser says nothing about the socket
    const { w, anna, tab } = await setup(seed);
    anna.line(false);
    await w.run(50);
    assert.equal(tab.state.live, false);
    anna.line(true);
    await w.run(20_000);
    assert.equal(tab.state.live, true);
  }
});

test("two tabs: an edit doesn't leave the screen of one while the other sends it", async () => {
  const { w, anna, tab } = await setup();
  const second = anna.open();
  await w.run(20_000);
  for (const s of w.sockets) s.cut = true; // so only the tabs themselves can tell each other
  for (const [writer, other] of [[tab, second], [second, tab]]) {
    const text = `typed in ${writer === tab ? "one" : "two"}`;
    writer.app.db.patchPlace("cafe", { notes: text });
    let there = false;
    await w.run(20_000, () => {
      assert.equal(writer.place("cafe").notes, text);
      if (other.place("cafe").notes === text) there = true; else assert.equal(there, false, "it was there and went away again");
    });
    assert.deepEqual([there, writer.state.pending, other.state.pending], [true, 0, 0]);
  }
});

test("an edit saved while the whole trip is being fetched again stays on the screen", async () => {
  for (let seed = 1; seed <= 8; seed++) { // the answers cross each other in some of them
    const { w, tab, notes } = await setup(seed);
    w.replace();
    await w.run(w.some(0, 300));
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(20_000, () => assert.equal(tab.place("cafe")?.notes, "typed", `seed ${seed}`));
    assert.deepEqual([notes(), tab.state.pending], ["typed", 0]);
  }
});

test("notes of edits belong to the tab that is open: another takes them when it closes, not before, and nothing is queued twice", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false); anna.full = true;
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  const second = anna.open();
  await w.run(1000);
  assert.deepEqual([tab.state.pending, second.state.pending], [1, 0]);
  tab.close();
  await w.run(1000);
  assert.equal(second.state.pending, 1);
  anna.full = false; anna.line(true);
  await w.run(40_000);
  assert.deepEqual([notes(), second.state.pending, anna.sent.filter((r) => r.method === "PATCH").length], ["typed", 0, 1]);
});

test("an owner who still has to use the passkey: edits wait, and go out after it; a role taken away refuses them", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  anna.role = "viewer"; anna.passkey = "confirm"; anna.line(true);
  await w.run(60_000);
  assert.deepEqual([tab.state.passkey, tab.state.pending, refused(anna), notes()], ["confirm", 1, [], "first"]);
  anna.role = "owner"; anna.passkey = "";
  tab.app.refresh();
  await w.run(20_000);
  assert.deepEqual([tab.state.pending, notes()], [0, "typed"]);
  anna.line(false); tab.app.db.patchPlace("cafe", { notes: "too late" }); anna.role = "viewer";
  await w.run(1000);
  anna.line(true);
  await w.run(20_000);
  assert.deepEqual([tab.state.pending, refused(anna).map((r) => r.error), tab.place("cafe").notes], [0, ["read_only"], "typed"]);
});

test("the trip is deleted while an edit waits: the copy goes, the edit stays, and is sent when the trip is brought back", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  w.status("deleted"); anna.line(true);
  await w.run(10_000);
  assert.deepEqual([tab.state.deleted, tab.state.pending, waiting(anna).length, anna.disk("tm-sample").size], [true, 1, 1, 0]);
  w.status("active"); tab.close(); anna.open();
  await w.run(10_000);
  assert.deepEqual([notes(), waiting(anna)], ["typed", []]);
});

test("signed out with an edit on its way: nothing of the trip is written after that, and the next person's name is not under it", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  tab.app.signedOut(); anna.who = ""; anna.line(true);
  await w.run(10_000);
  assert.deepEqual([tab.state.signedOut, anna.disk("tm-sample").size, waiting(anna).length], [true, 0, 1]);
  tab.close(); anna.who = "ben";
  const second = anna.open();
  await w.run(10_000);
  assert.deepEqual([notes(), second.state.rejected.map((r) => [r.error, r.who])], ["first", [["other_person", "anna"]]]);
});
