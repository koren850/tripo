// Random stories of phones (phones.mjs) with one trip: people edit, delete, take back, close and open the app, lose the
// connection or an answer, use two tabs, change the language, while others change the same places. After every single step:
// what a person did is still on their screen, unless someone else changed it later or the server refused it (then it is on
// the "Not saved" list). At the end, with a connection: everything is on the server, once and in order, all phones show
// what the server has, and nothing waits any more.
//   node --test test/unit/sync-model.test.mjs
//   SEED=17 STORIES=1 TELL=1 node --test test/unit/sync-model.test.mjs     one story, told
import test from "node:test";
import assert from "node:assert/strict";
import { Phone, World } from "./phones.mjs";

const FIRST = Number(process.env.SEED) || 1;
const STORIES = Number(process.env.STORIES) || 40;
const STEPS = 60;
const PLACES = ["cafe", "park", "tower"];
const valueOf = (d, f) => (f === "$there" ? !!d : !d ? undefined : f === "tr.ru.notes" ? d.tr?.ru?.notes : d[f]);
const seen = (tab, id) => (id === "brief" ? tab.state.brief : tab.place(id)); // the trip info, or a place

async function story(seed) {
  const w = new World(seed);
  const told = [];
  const tell = (...a) => {
    told.push(`${((w.now - start) / 1000).toFixed(3)} ${a.join(" ")}`);
    if (process.env.TELL) console.log(told.at(-1));
  };
  const start = w.now;
  const log = []; // log: every change on the server
  const send = w.broadcast;
  w.broadcast = (m) => {
    if (m.type === "doc") {
      log.push({ ...m, at: w.now });
      tell(
        "  server:",
        m.byId,
        m.action,
        m.id,
        m.data ? JSON.stringify({ n: m.data.notes, a: m.data.address, ru: m.data.tr?.ru?.notes }) : "-",
      );
    }
    send(m);
  };
  w.write("cem", "create", "i18n", "ru", { name: "Русский", strings: {} });
  for (const id of PLACES)
    w.write("cem", "create", "places", id, { name: id, cat: "food", notes: `first ${id}`, address: `first ${id}` });
  const anna = new Phone(w, "anna");
  const ben = new Phone(w, "ben", "editor");
  const phones = [anna, ben];
  for (const p of phones) {
    p.wants = new Map();
    p.imports = new Map();
  }
  /** @type {any[]} */ const did = [];
  let n = 0;
  const wrong = (what) => {
    throw new Error(`seed ${seed}: ${what}\n${told.slice(-60).join("\n")}`);
  };

  /** Whether something else may have changed this since: then the screen may show that. */
  const settled = (e) => {
    const { phone, id, field } = e;
    if (
      did.some(
        (x) =>
          x.phone === phone &&
          x.n > e.n &&
          x.id === id &&
          (x.field === field || x.field === "$there" || (field === "tr.ru.notes" && x.field === "notes")),
      )
    )
      return true;
    // Of one place in two tabs in the same moment: no person does that, and the two have no order.
    if (did.some((x) => x.phone === phone && x.tab !== e.tab && Math.abs(x.at - e.at) < 300 && x.id === id))
      return true;
    if (e.gone) return true;
    if (phone.deletesAgain?.has(id)) return true; // a refused delete that was sent again: written before the screen showed it
    if (field === "tr.ru.notes" && phone.two) return true; // two tabs may be in two languages, and the saved copy has the texts of one
    if (
      did.some(
        (x) => x.phone === phone && x.n < e.n && x.id === id && x.field === "$there" && !x.value && x.tab !== e.tab,
      )
    )
      return true; // deleted in the other tab a moment before
    if (log.some((m) => m.id === id && m.byId !== phone.who && m.deleted)) return true; // perhaps before this was written, unseen
    return log.some(
      (m) =>
        m.id === id &&
        m.byId !== phone.who &&
        m.at >= e.at &&
        (m.action !== "update" || !Object.is(valueOf(m.data, field), e.value)) &&
        (!m.data || m.was?.[field] !== valueOf(m.data, field) || m.action !== "update"),
    );
  };
  const refused = (phone, e) =>
    [...phone.disk("tm-edits-sample")].some(
      ([k, v]) =>
        k.startsWith("no:") &&
        v.id === e.id &&
        (e.field === "$there" || JSON.stringify(v.body || {}).includes(JSON.stringify(e.value)) || v.kind === "create"),
    );
  const listed = (tab, e) => tab.state.rejected.some((v) => v.id === e.id);
  const watch = () => {
    if (w.errors.length) throw w.errors[0];
    for (const m of log.slice(watch.at)) {
      const before = log.slice(0, log.indexOf(m)).findLast((x) => x.id === m.id);
      m.was = Object.fromEntries(
        ["notes", "address", "tr.ru.notes", "text", "$there"].map((f) => [f, valueOf(before?.data, f)]),
      );
    }
    watch.at = log.length;
    for (const phone of phones)
      for (const tab of phone.tabs) {
        if (!tab.state.loaded || !tab.visible) continue; // (a hidden one draws when it comes back)
        tab.seen ||= new Set();
        if (tab.spoke !== tab.app.lang()) [tab.spoke, tab.spokeFrom] = [tab.app.lang(), w.now];
        for (const e of did) {
          if (
            e.phone !== phone ||
            (e.field === "tr.ru.notes") !== (tab.app.lang() === "ru" && e.field === "tr.ru.notes") ||
            settled(e)
          )
            continue;
          if (phone.wasFull && tab !== e.tab) continue; // then the saved copy is an old one
          if (tab !== e.tab && w.now - e.at < 300) continue; // it is only being told
          if (phone.two && w.now - tab.from < 300) continue; // the other tab may be the one that takes over what a closed one left, and both wait for the lock
          if (e.field === "tr.ru.notes" && tab.spokeFrom > e.at) continue; // the texts of a language come when it is chosen (at the end all are compared)
          // Someone else's new place, which is not in the saved copy yet (that is a second behind): it comes with the first catch-up.
          const caughtUp = tab.state.lastSync && w.now - tab.from > 10_000;
          if (!caughtUp && !seen(tab, e.id) && log.some((m) => m.id === e.id && m.byId !== phone.who)) continue;
          if (e.tab !== tab && !e.tab.alive && w.now - e.tab.closed < 300) continue; // half of an import: the rest is being taken over
          const shows = Object.is(valueOf(seen(tab, e.id), e.field), e.value);
          if (shows) tab.seen.add(e.n);
          else if (
            (tab.seen.has(e.n) || tab === e.tab || tab.from > e.at) &&
            !listed(tab, e) &&
            !refused(phone, e) &&
            !tab.dirty
          )
            wrong(
              `${phone.who} no longer sees "${e.value}" (${e.field} of ${e.id}), but ${JSON.stringify(valueOf(seen(tab, e.id), e.field))}`,
            );
        }
      }
  };
  watch.at = 0;
  const open = (phone) => {
    const t = phone.open();
    phone.two ||= phone.tabs.length > 1;
    t.from = w.now;
    t.name = `${phone.who}${++n}`;
    tell("open", t.name);
    return t;
  };
  const note = (tab, id, field, value) => did.push({ n: ++n, phone: tab.phone, tab, id, field, value, at: w.now });
  open(anna);
  open(ben);
  await w.run(3000, watch);

  for (let step = 0; step < STEPS; step++) {
    const phone = w.random() < 0.7 ? anna : ben;
    const tab = w.pick(phone.tabs);
    const r = w.random();
    if (!tab) open(phone);
    else if (r < 0.4) {
      // an edit
      const s = tab.state;
      if (s.loaded) {
        const there = [...s.places.keys()];
        const id = w.pick(there);
        const what = w.random();
        const v = `${phone.who}-${++n}`;
        const may = s.role !== "viewer" && !s.importing && s.status === "active";
        if (what > 0.95) {
          tell(tab.name, "writes the trip info", v);
          // What was written in the other tab is not on this screen yet, or it is behind: then nobody has read what this replaces.
          const mine = did.findLast((e) => e.phone === phone && e.id === "brief");
          const unread = !!mine && (mine.unread || (mine.tab !== tab && s.brief?.text !== mine.value)); // (or what this goes on from was such a one)
          tab.app.db.setBrief(v, null, s.brief?.text ?? "");
          if (may) {
            note(tab, "brief", "text", v);
            did.at(-1).unread = unread;
          }
        } else if (what < 0.04 && id) {
          const on = !(s.marks.get(id) || []).includes(phone.who);
          tell(tab.name, on ? "wants" : "no longer wants", id);
          tab.app.db.want(id, on);
          if (may && s.meId) phone.wants.set(id, on);
        } else if (what < 0.06) {
          // an import, and perhaps all of it taken back
          const list = [1, 2, 3].map(
            (k) => /** @type {[string, object]} */ ([`imp-${n}-${k}-3`, { name: v, cat: "food" }]),
          );
          const ids = list.map(([x]) => x);
          tell(tab.name, "imports", ids[0]);
          const began = tab.app.db.createPlaces(list);
          if (began) phone.imports.set(ids, true);
          if (began && w.random() < 0.7)
            tab.later(w.pick([0, 30, 600, 4000]), () => {
              tell(tab.name, "takes the import back", ids[0]);
              const left = ids.filter((x) => tab.place(x)); // (as the screens do it)
              if (left.length && tab.app.db.deletePlaces(left)) {
                phone.imports.set(ids, false);
                for (const x of left) {
                  note(tab, x, "$there", false);
                  did.at(-1).whole = true;
                }
              }
            });
        } else if (what < 0.1 || !id) {
          const fresh = `new-${n}`;
          tell(tab.name, "creates", fresh);
          if (tab.app.db.createPlace(fresh, { name: fresh, cat: "food", notes: v })) {
            note(tab, fresh, "$there", true);
            note(tab, fresh, "notes", v);
          }
        } else if (what < 0.2) {
          const was = tab.place(id);
          tell(tab.name, "deletes", id);
          if (tab.app.db.deletePlace(id)) {
            note(tab, id, "$there", false);
            if (w.random() < 0.6) {
              const t = tab;
              const wait = w.pick([0, 30, 600, 4000]);
              t.later(wait, () => {
                tell(t.name, "takes back", id);
                note(t, id, "$there", true);
                const e = did.at(-1);
                e.gone = e.unsure = true;
                t.app.db.undoDelete(id, was).then((back) => {
                  e.unsure = !back;
                });
              });
            } // (the app says "is back" only then)
          }
        } else {
          const ru = tab.app.lang() === "ru";
          const both = what > 0.85;
          const notes = what < 0.6 || both;
          const body = {};
          if (notes) ru && w.random() < 0.7 ? (body.tr = { ru: { notes: v } }) : (body.notes = v);
          if (!notes || both) body.address = v;
          tell(tab.name, "writes", id, JSON.stringify(body));
          if (tab.app.db.patchPlace(id, body))
            for (const [f, x] of Object.entries(body))
              note(tab, id, f === "tr" ? "tr.ru.notes" : f, f === "tr" ? x.ru.notes : x);
        }
      }
    } else if (r < 0.5) {
      tell("close", tab.name);
      tab.closed = w.now;
      tab.close();
      if (w.random() < 0.8) open(phone);
    } else if (r < 0.54) {
      if (phone.tabs.length < 2 && !phone.wasFull) open(phone);
    } else if (r < 0.62) {
      tell(phone.who, "offline");
      phone.line(false, w.random() < 0.7);
    } else if (r < 0.74) {
      tell(phone.who, "online");
      phone.line(true);
    } else if (r < 0.8) {
      tell(phone.who, "loses an answer");
      phone.loseNext++;
    } else if (r < 0.86) {
      tell(tab.name, tab.visible ? "behind" : "in front");
      tab.show(!tab.visible);
    } else if (r < 0.863) {
      w.archived = !w.archived;
      tell(w.archived ? "the trip is archived" : "the trip is active again");
      w.status(w.archived ? "archived" : "active");
    } else if (r < 0.866) {
      ben.role = ben.role === "viewer" ? "editor" : "viewer";
      tell("ben is now", ben.role);
      if (w.random() < 0.7) w.broadcast({ type: "people" });
    } else if (r < 0.87) {
      w.write("cem", "patch", "trip", "brief", { text: `cem-${++n}` });
    } else if (r < 0.88) {
      const on = !w.imports;
      w.imports = on;
      tell(on ? "an import begins" : "the import ends");
      w.importing(on);
    } else if (r < 0.89) {
      const on = !anna.passkey;
      anna.passkey = on ? "confirm" : "";
      anna.role = on ? "viewer" : "owner";
      tell(on ? "anna needs the passkey" : "anna used the passkey");
      if (w.random() < 0.7) w.broadcast({ type: "people" });
    } else if (r < 0.93) {
      const id = w.pick(PLACES);
      const v = `cem-${++n}`;
      w.write("cem", "patch", "places", id, w.random() < 0.5 ? { notes: v } : { address: v });
    } else if (r < 0.95) {
      const l = w.pick(["ru", "en"]);
      tell(tab.name, "language", l);
      tab.app.chooseLang(l);
    } else if (r < 0.96) {
      tell("a new epoch");
      w.replace();
    } else if (r < 0.97) {
      if (phone.two) continue; // two tabs, each with edits that only it knows, have no order between them
      phone.full = !phone.full;
      phone.wasFull = true;
      tell(phone.who, "storage", phone.full ? "refuses" : "works");
    } else if (r < 0.98) {
      phone.broken = !phone.broken;
      tell(phone.who, "server", phone.broken ? "answers 503" : "works");
    } else if (r < 0.985) {
      phone.noLive = !phone.noLive;
      tell(phone.who, phone.noLive ? "gets no live connection" : "gets a live connection again");
      if (phone.noLive) for (const s of [...w.sockets]) if (s.tab.phone === phone) s.end();
    } else if (tab.state.rejected.length && w.random() < 0.3) {
      const x = tab.state.rejected[0];
      tell(tab.name, "discards", x.id);
      for (const e of did) if (e.id === x.id && e.phone === phone) e.gone = e.again = true;
      for (const ids of phone.imports.keys()) if (ids.includes(x.id)) phone.imports.delete(ids);
      tab.app.db.discard(x.key);
    } else if (tab.state.rejected.length) {
      const x = tab.state.rejected[0];
      tell(tab.name, "sends again", x.id, x.error);
      for (const e of did)
        if (e.id === x.id && e.phone === phone) {
          e.gone = true;
          e.again = true;
        }
      if (x.kind === "delete") (phone.deletesAgain ??= new Set()).add(x.id);
      tab.app.db.retry(x.key);
    }
    watch();
    await w.run(w.pick([0, 1, 5, 20, 100, 400, 2000, 2000, 20_000]), watch);
  }
  tell("the end: everyone is online");
  if (w.imports) w.importing(false);
  if (w.archived) w.status("active");
  ben.role = "editor";
  if (anna.passkey) {
    anna.passkey = "";
    anna.role = "owner";
  }
  w.broadcast({ type: "people" });
  for (const p of phones) {
    p.line(true);
    p.loseNext = 0;
    p.full = p.broken = p.noLive = false;
    if (!p.tabs.length) open(p);
    for (const t of p.tabs) t.show(true);
  }
  await w.run(200_000, watch);
  // What the storage refused at the time is put right at the next start.
  for (const p of phones)
    if (p.wasFull) {
      for (const t of [...p.tabs]) t.close();
      open(p);
    }
  await w.run(100_000, watch);

  const docs = w.docs();
  const trim = (d, l) => {
    const { tr, ...rest } = d;
    return tr?.[l] ? { ...rest, tr: { [l]: tr[l] } } : rest;
  };
  for (const p of phones) {
    const waits = [...p.disk("tm-edits-sample").keys()].filter((k) => k.startsWith("op:"));
    if (waits.length || (p.shelf.size && [...p.shelf.keys()].some((k) => k.startsWith("tm-edits-"))))
      wrong(`${p.who} still has edits that wait: ${waits} ${[...p.shelf.keys()]}`);
    for (const t of p.tabs) {
      if (t.state.pending || !t.state.live || !t.state.loaded)
        wrong(`${t.name}: pending ${t.state.pending}, live ${t.state.live}`);
      const is = Object.fromEntries([...t.state.places].map(([id, d]) => [id, d]).sort());
      const should = Object.fromEntries(
        Object.entries(docs)
          .filter(([k]) => k.startsWith("places/"))
          .map(([k, d]) => [k.slice(7), trim(d, t.app.lang())])
          .sort(),
      );
      try {
        assert.deepEqual(is, should);
      } catch (e) {
        wrong(`${t.name} shows something else than the server has\n${e.message}`);
      }
    }
    for (const t of p.tabs)
      if (t.state.brief?.text !== docs["trip/brief"]?.text)
        wrong(`${t.name} shows another trip info than the server has`);
    for (const d of p.kept())
      if (d.col === "places" && d.data)
        try {
          assert.deepEqual({ ...d.data, tr: 0 }, { ...docs[`places/${d.id}`], tr: 0 });
        } catch (e) {
          wrong(`${p.who}'s saved copy is behind\n${e.message}`);
        }
  }
  for (const e of did) {
    if (e.field === "$there") continue;
    const at = log.filter(
      (m) =>
        m.id === e.id &&
        Object.is(valueOf(m.data, e.field), e.value) &&
        !Object.is(m.was[e.field], e.value) &&
        m.action !== "restore",
    );
    if (at.length > 1 && !e.again) wrong(`"${e.value}" was written ${at.length} times`);
    e.row = at[0] ? log.indexOf(at[0]) : -1;
    if (!at.length && !settled(e) && !refused(e.phone, e))
      wrong(`"${e.value}" (${e.field} of ${e.id}) of ${e.phone.who} is lost`);
  }
  const refusedOf = (p, id) =>
    [...p.disk("tm-edits-sample")].some(([k, v]) => k.startsWith("no:") && v.id.startsWith(id));
  for (const p of phones) {
    // Deleted, and taken back: the last word of the only one who had something to say about it.
    for (const id of new Set(did.filter((e) => e.phone === p && e.field === "$there").map((e) => e.id))) {
      const last = did.findLast((e) => e.id === id && e.field === "$there");
      if (
        log.some((m) => m.id === id && m.byId !== p.who && ["delete", "restore"].includes(m.action)) ||
        last.phone !== p ||
        last.again ||
        last.unsure ||
        (p.wasFull && log.some((m) => m.id === id && m.deleted)) || // (its old copy still showed a place that is gone)
        refusedOf(p, id)
      )
        continue;
      if (!!docs[`places/${id}`] !== last.value && !p.two)
        wrong(`${id} is ${last.value ? "gone" : "still there"}, and ${p.who} wanted it otherwise`);
    }
    if (!p.two)
      for (const [id, on] of p.wants)
        if (!!docs[`marks/${id}.${p.who}`] !== on && !refusedOf(p, id))
          wrong(`${p.who}'s wish for ${id} should be ${on}`);
    if (!p.two)
      for (const [ids, on] of p.imports)
        for (const id of ids)
          if (
            !!docs[`places/${id}`] !== on &&
            !refusedOf(p, id) &&
            !log.some((m) => m.id === id && m.action === "delete" && m.byId !== p.who) &&
            !did.some((e) => e.id === id && e.field === "$there" && !e.whole)
          )
            wrong(`${id} of an import should be ${on ? "there" : "gone"}`);
  }
  // Each tab's edits in the order they were made.
  for (const tab of new Set(did.map((e) => e.tab))) {
    let last = -1;
    for (const e of did)
      if (e.tab === tab && e.row >= 0 && !e.again) {
        if (e.row < last) wrong(`"${e.value}" came before an earlier edit`);
        last = e.row;
      }
  }
  // A text that someone else wrote after the person had written theirs is not overwritten unseen: that is a conflict.
  for (const e of did) {
    if (!["notes", "text", "tr.ru.notes"].includes(e.field) || e.row < 0 || e.again) continue;
    const before = log
      .slice(0, e.row)
      .findLast((m) => m.id === e.id && !Object.is(m.was[e.field], valueOf(m.data, e.field)));
    if (before && before.byId !== e.phone.who && before.at > e.at && before.action === "update")
      wrong(
        `"${e.value}" of ${e.phone.who} went over "${valueOf(before.data, e.field)}" of ${before.byId}, written later`,
      );
  }
  // Nobody's edit clashes with their own.
  for (const p of phones)
    if (!p.wasFull)
      for (const [k, v] of p.disk("tm-edits-sample"))
        if (
          k.startsWith("no:") &&
          v.error === "conflict" &&
          JSON.stringify(v.theirs).includes(`${p.who}-`) &&
          !did.some((e) => e.again || (e.unread && e.value === v.body?.text))
        )
          wrong(`${p.who}'s edit was refused because of their own: ${JSON.stringify(v)}`);
  return did.length;
}

test(`random stories, from seed ${FIRST}`, async (t) => {
  const bad = [];
  let edits = 0;
  for (let seed = FIRST; seed < FIRST + STORIES; seed++)
    try {
      edits += await story(seed);
    } catch (e) {
      if (!process.env.ALL) throw e;
      bad.push(e.message.split("\n")[0]);
    }
  t.diagnostic(`seeds ${FIRST} to ${FIRST + STORIES - 1}: ${edits} edits`);
  assert.deepEqual(bad, []);
});
