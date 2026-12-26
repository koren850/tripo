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
  const anna = new Phone(w, "anna");
  const tab = anna.open();
  await w.run(20_000);
  assert.deepEqual([tab.state.live, tab.state.loaded, tab.state.pending], [true, true, 0]);
  return { w, anna, tab, notes: () => w.docs()["places/cafe"].notes };
}
const waiting = (phone) => [...phone.disk(EDITS)].filter(([k]) => k.startsWith("op:")).map(([, v]) => v);
const refused = (phone) => [...phone.disk(EDITS)].filter(([k]) => k.startsWith("no:")).map(([, v]) => v);

test("the phone's storage refuses an edit, and the app is closed: the edit is sent at the next start", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  anna.full = true;
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(2000);
  assert.equal(tab.state.pending, 1, "the screen says that it waits");
  tab.close();
  anna.full = false;
  anna.line(true);
  const again = anna.open();
  await w.run(10_000);
  assert.equal(notes(), "typed");
  assert.deepEqual(
    [again.state.pending, waiting(anna), [...anna.shelf.keys()].filter((k) => k.startsWith("tm-edits-"))],
    [0, [], []],
  );
});

test("the connection is back and the browser doesn't say so: within a minute the app is live, and what waited is sent", async () => {
  const { w, anna, tab, notes } = await setup();
  tab.close();
  anna.line(false);
  const again = anna.open(); // started without a connection
  await w.run(5000);
  again.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(5000);
  anna.reach = anna.onLine = true; // no "online" event
  await w.run(65_000);
  assert.equal(notes(), "typed");
  assert.deepEqual([again.state.live, again.state.pending], [true, 0]);
});

test('signed out meanwhile: the next start says so at once, not after some seconds of "Offline"', async () => {
  const { w, anna, tab } = await setup();
  tab.close();
  anna.who = "";
  const again = anna.open();
  await w.run(3000);
  assert.equal(again.state.signedOut, true);
});

test("a language chosen without a connection is kept, also after the next start, and reaches the server", async () => {
  const { w, anna, tab } = await setup();
  anna.langs.anna = "en";
  anna.line(false);
  tab.app.chooseLang("ru");
  await w.run(2000);
  assert.equal(tab.app.lang(), "ru");
  tab.close();
  anna.line(true);
  anna.open();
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
  for (let seed = 1; seed <= 4; seed++) {
    // in some of them the browser says nothing about the socket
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
  for (const [writer, other] of [
    [tab, second],
    [second, tab],
  ]) {
    const text = `typed in ${writer === tab ? "one" : "two"}`;
    writer.app.db.patchPlace("cafe", { notes: text });
    let there = false;
    await w.run(20_000, () => {
      assert.equal(writer.place("cafe").notes, text);
      if (other.place("cafe").notes === text) there = true;
      else assert.equal(there, false, "it was there and went away again");
    });
    assert.deepEqual([there, writer.state.pending, other.state.pending], [true, 0, 0]);
  }
});

test("an edit saved while the whole trip is being fetched again stays on the screen", async () => {
  for (let seed = 1; seed <= 8; seed++) {
    // the answers cross each other in some of them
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
  anna.line(false);
  anna.full = true;
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  const second = anna.open();
  await w.run(1000);
  assert.deepEqual([tab.state.pending, second.state.pending], [1, 0]);
  tab.close();
  await w.run(1000);
  assert.equal(second.state.pending, 1);
  anna.full = false;
  anna.line(true);
  await w.run(40_000);
  assert.deepEqual(
    [notes(), second.state.pending, anna.sent.filter((r) => r.method === "PATCH").length],
    ["typed", 0, 1],
  );
});

test("an owner who still has to use the passkey: edits wait, and go out after it; a role taken away refuses them", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  anna.role = "viewer";
  anna.passkey = "confirm";
  anna.line(true);
  await w.run(60_000);
  assert.deepEqual([tab.state.passkey, tab.state.pending, refused(anna), notes()], ["confirm", 1, [], "first"]);
  anna.role = "owner";
  anna.passkey = "";
  tab.app.refresh();
  await w.run(20_000);
  assert.deepEqual([tab.state.pending, notes()], [0, "typed"]);
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "too late" });
  anna.role = "viewer";
  await w.run(1000);
  anna.line(true);
  await w.run(20_000);
  assert.deepEqual(
    [tab.state.pending, refused(anna).map((r) => r.error), tab.place("cafe").notes],
    [0, ["read_only"], "typed"],
  );
});

test("the trip is deleted while an edit waits: the copy goes, the edit stays, and is sent when the trip is brought back", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  w.status("deleted");
  anna.line(true);
  await w.run(10_000);
  assert.deepEqual(
    [tab.state.deleted, tab.state.pending, waiting(anna).length, anna.disk("tm-sample").size],
    [true, 1, 1, 0],
  );
  w.status("active");
  tab.close();
  anna.open();
  await w.run(10_000);
  assert.deepEqual([notes(), waiting(anna)], ["typed", []]);
});

test("signed out with an edit on its way: nothing of the trip is written after that, and the next person's name is not under it", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  tab.app.signedOut();
  anna.who = "";
  anna.line(true);
  await w.run(10_000);
  assert.deepEqual([tab.state.signedOut, anna.disk("tm-sample").size, waiting(anna).length], [true, 0, 1]);
  tab.close();
  anna.who = "ben";
  const second = anna.open();
  await w.run(10_000);
  assert.deepEqual(
    [notes(), second.state.rejected.map((r) => [r.error, r.who])],
    ["first", [["other_person", "anna"]]],
  );
});

test("no room at all on the phone for a moment: afterwards no edit is noted for good, and none is sent again at the next start", async () => {
  const { w, anna, tab } = await setup();
  anna.full = anna.shelfFull = true;
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  anna.full = anna.shelfFull = false;
  tab.app.db.patchPlace("cafe", { address: "one" });
  while (!waiting(anna).some((o) => o.sent)) await w.run(1);
  tab.app.db.patchPlace("cafe", { address: "two" });
  tab.app.db.patchPlace("cafe", { hours: "9-17" }); // joins the one before it
  await w.run(20_000);
  assert.deepEqual(
    [...anna.shelf.keys()].filter((k) => k.startsWith("tm-edits-")),
    [],
  );
  w.write("cem", "patch", "places", "cafe", { hours: "10-18" });
  await w.run(1000);
  tab.close();
  anna.open();
  await w.run(20_000);
  assert.deepEqual(
    [w.docs()["places/cafe"].notes, w.docs()["places/cafe"].address, w.docs()["places/cafe"].hours],
    ["typed", "two", "10-18"],
  );
});

test("a language chosen reaches the server also when the phone can't note it, and of two chosen quickly the last one counts", async () => {
  for (let seed = 1; seed <= 20; seed++) {
    const { w, anna, tab } = await setup(seed);
    anna.shelfFull = seed % 2 === 0;
    tab.app.chooseLang("ru");
    await w.run(20);
    tab.app.chooseLang("en");
    await w.run(20_000);
    assert.equal(anna.langs.anna, "en", `seed ${seed}`);
  }
});

test("an owner who still has to use the passkey: the edit waits, whichever answer comes first", async () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { w, anna, tab } = await setup(seed);
    anna.line(false);
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(1000);
    anna.role = "viewer";
    anna.passkey = "confirm";
    anna.line(true);
    await w.run(60_000);
    assert.deepEqual([refused(anna).length, tab.state.pending], [0, 1], `seed ${seed}`);
  }
});

test("an edit that meets an import waits until it has ended", async () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { w, anna, tab, notes } = await setup(seed);
    anna.line(false);
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(1000);
    w.importing(true);
    anna.line(true);
    await w.run(60_000);
    assert.deepEqual([refused(anna).length, tab.state.pending, tab.state.importing], [0, 1, true], `seed ${seed}`);
    w.importing(false);
    await w.run(60_000);
    assert.deepEqual([tab.state.pending, notes()], [0, "typed"], `seed ${seed}`);
  }
});

test("an edit that meets an archived trip: Not saved, because it is archived", async () => {
  const { w, anna, tab } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  w.status("archived");
  anna.line(true);
  await w.run(20_000);
  assert.deepEqual([tab.state.pending, refused(anna).map((r) => r.error)], [0, ["archived"]]);
});

test("an edit leaves the outbox only when the saved copy has it, also while the whole trip is on its way again", async () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { w, anna, tab } = await setup(seed);
    let was = false;
    w.replace();
    await w.run(w.some(0, 200));
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(20_000, () => {
      if (waiting(anna).length) was = true;
      else if (was) assert.equal(anna.kept().find((d) => d.id === "cafe").data.notes, "typed", `seed ${seed}`);
    });
    assert.ok(was);
  }
});

test("a copy of the trip that could not be saved is saved later, without another change", async () => {
  const { w, anna, tab } = await setup();
  anna.full = true;
  w.write("cem", "patch", "places", "cafe", { notes: "news" });
  await w.run(5000);
  anna.full = false;
  await w.run(65_000);
  tab.close();
  anna.line(false);
  const again = anna.open();
  await w.run(1000);
  assert.equal(again.place("cafe").notes, "news");
});

test("the first trip info of a new trip, written twice before the first is saved: no clash with one's own; with someone else's there is", async () => {
  for (const other of [false, true]) {
    const { w, anna, tab } = await setup();
    anna.line(false);
    tab.app.db.setBrief("one", null, "");
    tab.app.db.patchPlace("cafe", { address: "between" }); // so the two are not joined
    tab.app.db.setBrief("two", null, "one");
    await w.run(1000);
    if (other) w.write("cem", "patch", "trip", "brief", { text: "cem" });
    anna.line(true);
    await w.run(20_000);
    assert.deepEqual(
      [w.docs()["trip/brief"].text, refused(anna).map((r) => r.error)],
      other ? ["cem", ["conflict", "conflict"]] : ["two", []],
    );
  }
});

test("the first trip info is the original, in whatever language it is written, and so is a change of it", async () => {
  const { w, anna, tab } = await setup();
  anna.langs.anna = "ru";
  await tab.app.chooseLang("ru");
  await w.run(3000);
  const written = () => {
    const { text, tr } = w.docs()["trip/brief"];
    return [text, tr?.ru?.text];
  };
  tab.app.db.setBrief("В девять", "ru", "");
  await w.run(5000);
  assert.deepEqual(written(), ["В девять", "В девять"]);
  tab.app.db.setBrief("В десять", "ru", "В девять");
  await w.run(5000);
  assert.deepEqual(written(), ["В десять", "В десять"]);
  // once someone has written it in English, Russian is a translation of that
  w.write("cem", "patch", "trip", "brief", { text: "At ten" });
  await w.run(5000);
  tab.app.db.setBrief("В одиннадцать", "ru", "At ten");
  await w.run(5000);
  assert.deepEqual(written(), ["At ten", "В одиннадцать"]);
});

test("the database refuses an edit and there is no room for all that waits: the edit's own note stays, and is queued at the next start", async () => {
  const { w, anna, tab, notes } = await setup();
  anna.line(false);
  anna.full = true;
  tab.app.db.patchPlace("cafe", { notes: "typed" }); // noted at once
  anna.shelfFull = true;
  await w.run(1000);
  tab.close();
  anna.full = anna.shelfFull = false;
  anna.line(true);
  anna.open();
  await w.run(20_000);
  assert.deepEqual([notes(), [...anna.shelf.keys()].filter((k) => k.startsWith("tm-edits-"))], ["typed", []]);
});

test("a tab opened later closes with an edit it could not store: the one that was open before takes it over", async () => {
  const { w, anna, tab } = await setup();
  const second = anna.open();
  await w.run(10_000);
  anna.line(false);
  anna.full = true;
  second.app.db.patchPlace("cafe", { notes: "typed" });
  await w.run(1000);
  second.close();
  await w.run(1000);
  assert.deepEqual([tab.state.pending, tab.place("cafe").notes], [1, "typed"]);
});

test("a tab that opens while another one sends an edit shows it from the start", async () => {
  for (let seed = 1; seed <= 150; seed++) {
    const { w, anna, tab } = await setup(seed);
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(w.some(20, 700));
    const second = anna.open();
    await w.run(3000, () => {
      if (second.state.loaded) assert.equal(second.place("cafe").notes, "typed", `seed ${seed}`);
    });
  }
});

test("a tab that opens while the sender still waits for the whole trip shows the edit, before and after it leaves the outbox", async () => {
  const { w, anna, tab } = await setup();
  tab.app.db.patchPlace("cafe", { notes: "typed" });
  while (w.docs()["places/cafe"].notes !== "typed") await w.run(1);
  w.replace(); // the sender may keep the edit only once it has everything again
  await w.run(400);
  assert.equal(waiting(anna).length, 1);
  const second = anna.open(); // its copy is from before the edit
  for (const s of w.sockets) s.cut = true;
  anna.noLive = true; // so only the tabs themselves can tell each other
  await w.run(5000, () => {
    if (second.state.loaded) assert.equal(second.place("cafe").notes, "typed");
  });
  assert.equal(waiting(anna).length, 0);
});

test("a tab that hasn't heard that the trip was replaced doesn't put its older copy over the newer one", async () => {
  const { w, anna, tab } = await setup();
  const behind = anna.open();
  await w.run(20_000);
  behind.show(false);
  for (const s of w.sockets) if (s.tab === behind) s.cut = true;
  w.replace();
  await w.run(3000);
  tab.app.db.patchPlace("cafe", { notes: "one" }); // the other tab is told of it, and saves
  await w.run(3000);
  tab.app.db.patchPlace("cafe", { notes: "two" });
  await w.run(700);
  assert.equal(w.docs()["places/cafe"].notes, "two");
  assert.equal(waiting(anna).length, 0);
  tab.close();
  behind.close();
  anna.line(false);
  const again = anna.open();
  await w.run(1000);
  assert.equal(again.place("cafe").notes, "two");
});

test("the trip was replaced and another tab has saved it: an edit of a tab that hasn't heard is in the saved copy too when it leaves the outbox", async () => {
  const { w, anna, tab } = await setup();
  const behind = anna.open();
  await w.run(20_000);
  for (const s of w.sockets) if (s.tab === behind) s.cut = true;
  w.replace();
  await w.run(3000); // the first tab has saved all of it anew
  behind.app.db.patchPlace("cafe", { notes: "typed" });
  while (!waiting(anna).length) await w.run(1);
  tab.close();
  while (waiting(anna).length) await w.run(1);
  behind.close();
  anna.line(false);
  const again = anna.open();
  await w.run(1000);
  assert.equal(again.place("cafe").notes, "typed");
});

test("two tabs: a place is brought back, but the answer is lost: it stays on both screens, and a note doesn't clash with it", async () => {
  for (let seed = 1; seed <= 6; seed++) {
    const { w, anna, tab } = await setup(seed);
    const place = tab.place("cafe");
    tab.app.db.deletePlace("cafe");
    await w.run(20_000);
    const second = anna.open();
    await w.run(20_000);
    for (const s of w.sockets) s.cut = true; // so only the tabs themselves can tell each other
    anna.loseNext = 1; // the server does it, and is asked again after that
    tab.app.db.undoDelete("cafe", place);
    await w.run(100);
    while (waiting(anna).length) await w.run(1);
    await w.run(50);
    assert.ok(tab.place("cafe") && second.place("cafe"), `seed ${seed}`);
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(10_000);
    assert.deepEqual([w.docs()["places/cafe"].notes, refused(anna)], ["typed", []]);
  }
});

test("a new place whose answer was lost: notes that someone else wrote on it since are not overwritten unseen", async () => {
  const { w, anna, tab } = await setup();
  anna.noLive = true; // no other way to hear of it
  for (const s of [...w.sockets]) s.end();
  anna.loseNext = 1;
  tab.app.db.createPlace("bar", { name: "Bar", cat: "food", notes: "mine" });
  while (!w.docs()["places/bar"]) await w.run(1);
  tab.app.db.patchPlace("bar", { notes: "mine, and more" });
  w.write("cem", "patch", "places", "bar", { notes: "theirs" });
  await w.run(90_000);
  assert.equal(w.docs()["places/bar"].notes, "theirs");
  assert.deepEqual(
    refused(anna).map((x) => [x.error, x.body, x.theirs.notes]),
    [["conflict", { notes: "mine, and more" }, "theirs"]],
  );
});

test("a delete is refused that was taken back: the note written after that doesn't go over someone else's", async () => {
  for (const theirs of [true, false]) {
    const { w, anna, tab, notes } = await setup();
    anna.role = "editor"; // who deletes only what they added
    w.broadcast({ type: "people" });
    await w.run(5000);
    const place = tab.place("cafe");
    anna.broken = true; // so the delete is on its way for a while
    tab.app.db.deletePlace("cafe");
    await w.run(500);
    tab.app.db.undoDelete("cafe", place);
    await w.run(500);
    tab.app.db.patchPlace("cafe", { notes: "mine" });
    if (theirs) w.write("cem", "patch", "places", "cafe", { notes: "theirs" });
    await w.run(500);
    anna.broken = false;
    await w.run(90_000);
    assert.deepEqual([notes(), waiting(anna)], [theirs ? "theirs" : "mine", []]);
    assert.deepEqual(
      refused(anna).map((x) => [x.error, x.body.notes]),
      theirs ? [["conflict", "mine"]] : [],
    );
  }
});

test("a trip archived, or a role taken away, for a moment only: an edit is refused only while the phone itself knows of it", async () => {
  const off = {
    archive: ({ w }) => w.status("archived"),
    role: ({ w, anna }) => {
      anna.role = "viewer";
      w.broadcast({ type: "people" });
    },
  };
  const on = {
    archive: ({ w }) => w.status("active"),
    role: ({ w, anna }) => {
      anna.role = "owner";
      w.broadcast({ type: "people" });
    },
  };
  for (const what of ["archive", "role"])
    for (let seed = 1; seed <= 60; seed++) {
      const all = await setup(seed);
      const { w, anna, tab, notes } = all;
      let knew = true;
      let before = false;
      const watch = () => {
        const now = refused(anna).length > 0;
        const may = tab.state.role !== "viewer" && tab.state.status === "active";
        if (now && !before && may) knew = false;
        before = now;
      };
      off[what](all);
      tab.app.db.patchPlace("cafe", { notes: "typed" });
      await w.run(w.some(0, 600), watch);
      on[what](all);
      await w.run(60_000, watch);
      const no = refused(anna).map((r) => r.error);
      assert.deepEqual([tab.state.pending, notes()], [0, no.length ? "first" : "typed"], `${what}, seed ${seed}`);
      assert.ok(knew, `${what}, seed ${seed}: refused as ${no}, though the phone thinks it may`);
    }
});

test("a language chosen offline, then a start whose first answer is from before the server heard of it: the choice stays", async () => {
  for (let seed = 1; seed <= 30; seed++) {
    const { w, anna, tab } = await setup(seed);
    anna.langs.anna = "en";
    anna.line(false);
    tab.app.chooseLang("ru");
    await w.run(2000);
    tab.close();
    anna.line(true);
    const again = anna.open();
    let was = "";
    let back = false;
    const watch = () => {
      const l = again.app.lang();
      if (was === "ru" && l !== "ru") back = true;
      was = l;
    };
    for (let i = 0; i < 40; i++) {
      await w.run(w.some(0, 100), watch);
      again.app.refresh();
    }
    await w.run(30_000, watch);
    assert.ok(!back, `seed ${seed}: back to the older language`);
    assert.deepEqual(
      [again.app.lang(), anna.langs.anna, anna.shelf.get("tm.sample.langOwed") || ""],
      ["ru", "ru", ""],
      `seed ${seed}`,
    );
  }
});

test("a language chosen by one person on this phone is not told as the choice of the next one", async () => {
  const { w, anna, tab } = await setup();
  anna.langs.dora = "en";
  anna.line(false);
  tab.app.chooseLang("ru");
  await w.run(2000);
  tab.close();
  anna.who = "dora";
  anna.line(true);
  const again = anna.open();
  await w.run(30_000);
  assert.deepEqual([anna.langs.dora, again.app.lang()], ["en", "en"]);
});

test("signed out while an edit is on its way: nothing of the trip stays on the phone, and no edit is lost or sent twice", async () => {
  for (let seed = 1; seed <= 60; seed++) {
    const { w, anna, tab, notes } = await setup(seed);
    tab.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(w.some(0, 900));
    anna.who = "";
    for (const s of [...w.sockets]) if (w.random() < 0.5) s.fromServer({ type: "signedout" }); // else its next request tells it
    tab.app.db.patchPlace("cafe", { address: "Harbour 1" });
    await w.run(100_000);
    assert.ok(tab.state.signedOut, `seed ${seed}`);
    assert.deepEqual([...anna.disk("tm-sample").keys()], [], `seed ${seed}: the trip is still on the phone`);
    tab.close();
    anna.who = "anna";
    const again = anna.open();
    await w.run(30_000);
    assert.deepEqual(
      [again.state.pending, refused(anna).length, notes(), w.docs()["places/cafe"].address],
      [0, 0, "typed", "Harbour 1"],
      `seed ${seed}`,
    );
  }
});

test('an edit of a place that was deleted before it was sent: "Not saved" says which place it was', async () => {
  const { w, anna, tab } = await setup();
  anna.line(false);
  tab.app.db.patchPlace("cafe", { notes: "typed on the plane" });
  await w.run(1000);
  w.write("cem", "delete", "places", "cafe");
  tab.close();
  anna.line(true);
  const again = anna.open(); // the deletion comes first, and then the edit is refused
  await w.run(20_000);
  assert.deepEqual(
    again.state.rejected.map((r) => [r.error, r.name, r.body.notes]),
    [["not_found", "Cafe", "typed on the plane"]],
  );
});

test("a tab that sleeps holds the lock of the edits, or the database: another one opens all the same, and the edits made in it are sent after that", async () => {
  for (const online of [true, false]) {
    const { w, anna, notes } = await setup();
    const line = anna.locks.get(`${EDITS}.edit`);
    line.push({ tab: null, run: () => {} }); // it never lets go of it
    anna.line(online);
    const second = anna.open();
    await w.run(8000);
    assert.deepEqual([second.state.loaded, second.state.live, second.place("cafe")?.notes], [true, online, "first"]);
    second.app.db.patchPlace("cafe", { notes: "typed" });
    await w.run(5000);
    assert.equal(second.place("cafe").notes, "typed");
    line.shift();
    line[0]?.run(); // it wakes up
    anna.line(true);
    await w.run(60_000);
    assert.deepEqual([notes(), second.place("cafe").notes, second.state.pending], ["typed", "typed", 0]);
  }
  const { w, anna } = await setup();
  const wake = w.now + 60_000; // now the database
  anna.busy.set("tm-sample", wake);
  const second = anna.open();
  await w.run(8000);
  assert.deepEqual([second.state.loaded, second.state.live], [true, true]);
  w.write("cem", "patch", "places", "cafe", { notes: "news" });
  await w.run(100_000);
  assert.equal(second.place("cafe").notes, "news", "an older copy that comes late changes nothing");
});

test("a first visit, closed as soon as the trip is on the screen: it opens without a connection", async () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { w } = await setup(seed);
    const ben = new Phone(w, "ben", "editor");
    const tab = ben.open();
    while (!tab.state.loaded) await w.run(5);
    await w.run(150); // the storage needs a moment
    tab.close();
    ben.line(false);
    const again = ben.open();
    await w.run(5000);
    assert.deepEqual([again.state.loaded, again.place("cafe")?.notes], [true, "first"], `seed ${seed}`);
  }
});
