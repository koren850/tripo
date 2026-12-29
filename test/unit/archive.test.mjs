// Export, import and the conversion of old trips (lib/archive.ts, worker/routes/archive.ts, scripts/legacy-export.mjs),
// end to end on node:sqlite. Everything is invented, photos are random bytes: node --test test/unit
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, openAsBlob, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  ArchiveError,
  addTexts,
  cancelImport,
  exportTrip,
  importTrip,
  openArchive,
  pack,
  sha256,
  unpack,
  zipTo,
} from "../../lib/archive.ts";
import { LIMITS, PLACE_FIELDS, parseToken } from "../../lib/schema.ts";
import { purgeArchive, routes } from "../../worker/routes/archive.ts";
import { routes as admin } from "../../worker/routes/admin.ts";
import { addBytes, countBytes, getMeta, setMeta, sqliteDb } from "../../worker/trip/db.ts";
import { createTrip } from "../../worker/trip/migrations.ts";
import { activity, list, read, restore, write } from "../../worker/trip/store.ts";
import { convertLegacy, legacyExport } from "../../scripts/legacy-export.mjs";

const T0 = 1_800_000_000_000;
const noWait = async () => {};
const hash = (b) => createHash("sha256").update(b).digest("hex");
const jpeg = (n) => {
  const b = new Uint8Array(randomBytes(n));
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const blobId = () => randomBytes(16).toString("hex");
const count = (db, what, ...args) => db.all(`SELECT COUNT(*) AS n FROM ${what}`, ...args)[0].n;

/** What worker/auth.ts does with an import token, on this one route. */
function importActor(db, req, { tripId, now }) {
  const token = parseToken(/^Bearer (\S+)$/.exec(req.headers.get("authorization"))?.[1]);
  const saved = JSON.parse(getMeta(db, "import_token") || "null");
  if (
    new URL(req.url).pathname !== `/t/${tripId}/api/import` ||
    token?.tripId !== tripId ||
    saved?.hash !== hash(token.secret) ||
    now >= saved.until
  )
    return null;
  const p = db.all("SELECT id, name, role FROM people WHERE id = ? AND revoked_at IS NULL", saved.person)[0];
  return p?.role === "owner" ? { id: p.id, name: p.name, role: "owner", passkeyAt: null } : null;
}

/** A trip on this computer: its database, its owner's session, and request() as the app has it. */
function trip(tripId = "trip01", owner = { id: "o-" + tripId, name: "Olga" }) {
  const db = sqliteDb(new DatabaseSync(":memory:"));
  createTrip(db);
  db.run("INSERT INTO people (id, name, role, created_at) VALUES (?, ?, 'owner', ?)", owner.id, owner.name, T0);
  db.run(
    "INSERT INTO sessions (id, token_hash, person_id, created_at, passkey_at) VALUES ('s1', 'h1', ?, ?, ?)",
    owner.id,
    T0,
    T0,
  );
  db.run(
    "INSERT INTO activity (at, who_id, who, action, col, doc_id, name) VALUES (?, ?, ?, 'signin', 'people', ?, ?)",
    T0,
    owner.id,
    owner.name,
    owner.id,
    owner.name,
  );
  addBytes(db, 2);
  const t = { db, tripId, now: T0 + 1000, sent: [], requests: 0, role: "owner", token: null };
  t.actor = () => {
    const p = db.all(
      "SELECT p.id, p.name, s.passkey_at FROM people p JOIN sessions s ON s.person_id = p.id WHERE s.id = 's1'",
    )[0];
    return { id: p.id, name: p.name, role: t.role, sessionId: "s1", passkeyAt: p.passkey_at };
  };
  t.request = async (path, init) => {
    t.requests++;
    const req = new Request(`https://trips.example/t/${tripId}/api/${path}`, {
      ...init,
      headers: { ...init?.headers, ...(t.token ? { authorization: `Bearer ${t.token}` } : {}) },
    });
    const actor = t.token ? importActor(db, req, { tripId, now: t.now }) : t.actor();
    if (!actor) return Response.json({ error: "unauthorized" }, { status: 401 });
    return routes[`${req.method} ${path.split("?")[0]}`](req, {
      db,
      actor,
      params: { tripId },
      now: t.now,
      broadcast: (m) => t.sent.push(m),
    });
  };
  t.write = (path, body, mode = "create", actor = t.actor()) => {
    const at = path.indexOf("/");
    const r = write(db, { actor, mode, col: path.slice(0, at), id: path.slice(at + 1), body });
    assert.equal(r.ok, true, JSON.stringify(r));
    return r;
  };
  t.photo = (bytes) => {
    const id = blobId();
    for (const [i, b] of [
      [id, bytes],
      [id + "-s", jpeg(900)],
    ]) {
      db.run(
        "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, 'image/jpeg', ?, ?, ?)",
        i,
        b.length,
        T0,
        b,
      );
      addBytes(db, b.length);
    }
    return id;
  };
  t.post = async (body) => {
    const r = await t.request("import", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: r.status, ...(await r.json()) };
  };
  return t;
}

/** An invented trip with photos of up to 1.8 MB, a deleted place, marks, a language, a meet pin and history. */
function sample({ photos = 6, places = 40 } = {}) {
  const t = trip("sample", { id: "olga", name: "Olga" });
  const { db } = t;
  for (const [id, name, role] of [
    ["pavel", "Pavel", "member"],
    ["second", "Sona", "owner"],
    ["bot", "Helper", "assistant"],
  ])
    db.run("INSERT INTO people (id, name, role, lang, created_at) VALUES (?, ?, ?, 'ru', ?)", id, name, role, T0);
  db.run(
    "INSERT INTO people (id, name, role, created_at, revoked_at) VALUES ('gone', 'Rita', 'viewer', ?, ?)",
    T0,
    T0 + 5,
  );
  t.write("trip/config", { title: "Sample trip", city: "Lisbon", start: "2027-04-10", end: "2027-04-15" });
  t.write("trip/brief", { text: "Book the cruise", tr: { ru: { text: "Забронировать круиз" } } }, "set");
  t.write("i18n/ru", { name: "Русский", strings: { Add: "Добавить" } }, "set");
  const ids = Array.from({ length: photos }, (_, i) => t.photo(jpeg(i % 2 ? 1_790_000 : 60_000)));
  for (let i = 0; i < places; i++)
    t.write(`places/p${i}`, {
      name: `Place ${i} – кафе`,
      cat: "food",
      lat: 38.7,
      lng: -9.1,
      for: ["olga", "pavel"],
      ...(ids[i] ? { img: `asset:${ids[i]}`, credits: { [ids[i]]: { author: "A. Author" } } } : {}),
    });
  t.write("places/p1", { notes: "Try the tart", $add: { tags: ["view"] } }, "patch");
  t.write("places/p2", null, "delete");
  t.write("marks/p1.olga", { want: true }, "set");
  t.write("comments/p1.olga.c1", { text: "Is there a lift?\nWith a pram", at: T0 - 60_000 }, "set");
  t.write("comments/p1.olga.c2", { text: "Said and taken back" }, "set");
  t.write("comments/p1.olga.c2", null, "delete");
  t.write("places/p1", { must: true, done: true }, "patch");
  t.write("meet/olga", { name: "Olga", by: "Olga", lat: 38.71234, lng: -9.1, at: T0, until: T0 + 1e7 }, "set");
  return t;
}
const docsOf = (db) =>
  db
    .all("SELECT col, id, version, updated_at, deleted, data FROM docs WHERE col != 'meet' ORDER BY col, id")
    .map((d) => ({ ...d, data: JSON.parse(d.data) }));
const historyOf = (db, last) =>
  db.all("SELECT * FROM activity WHERE col != 'people' AND action != 'import' AND id <= ? ORDER BY id", last);
const blobsOf = (db) =>
  db
    .all("SELECT id, type, size, created_at, data FROM blobs ORDER BY id")
    .map((b) => ({ ...b, data: hash(new Uint8Array(b.data)) }));

test("round trip: documents, versions, history ids and every photo come back the same; private things stay behind", async () => {
  const a = sample();
  const progress = [];
  const zip = await exportTrip(a.request, { onProgress: (p) => progress.push(p) });
  assert.deepEqual(progress.at(-1), { done: 12, total: 12 });
  const archive = await openArchive(zip);
  assert.deepEqual(archive.skipped, []);
  assert.equal(archive.people[0].id, "olga", "the exporting owner comes first");
  const everything = JSON.stringify([archive.docs, archive.history, archive.people, archive.manifest]);
  assert.doesNotMatch(everything, /38\.71234|signin|h1/);
  assert.ok(archive.history.some((r) => r.col === "meet" && r.data === null));

  const b = trip("target");
  b.write("trip/config", { title: "New trip" }, "set"); // what making a trip leaves: history rows with the archive's ids
  b.write("trip/config", { city: "X" }, "patch");
  const oldEpoch = getMeta(b.db, "epoch");
  const seq = Number(getMeta(b.db, "seq"));
  const result = await importTrip(b.request, archive);
  assert.deepEqual(docsOf(b.db), docsOf(a.db));
  assert.deepEqual(historyOf(b.db, archive.last), historyOf(a.db, archive.last));
  assert.deepEqual(blobsOf(b.db), blobsOf(a.db));
  assert.notEqual(getMeta(b.db, "epoch"), oldEpoch);
  assert.equal(Number(getMeta(b.db, "seq")), seq + archive.docs.length, "history never moves seq");
  assert.equal(Number(getMeta(b.db, "bytes")), countBytes(b.db));
  assert.deepEqual(
    b.sent.map((m) => m.type),
    ["status", "epoch", "people"],
  );
  assert.deepEqual(
    { ...result, epoch: 0, bytes: 0 },
    {
      epoch: 0,
      bytes: 0,
      owner: { id: "olga", name: "Olga" },
      places: 39,
      marks: 1,
      languages: 1,
      docs: 46,
      history: archive.history.length,
      media: 12,
      people: 5,
    },
  );
  // what happened in the new trip before is kept, behind the archive's history
  assert.equal(
    count(b.db, "activity WHERE id > ? AND col = 'trip' AND action IN ('create', 'update')", archive.last),
    2,
  );

  // the trip works: every place can be put back from history, and an edit gets the next id
  for (const r of activity(b.db, { doc: "p2" }))
    assert.equal(restore(b.db, { actor: b.actor(), entry: r.id }).ok, true);
  assert.equal(read(b.db, "places", "p2").data.name, "Place 2 – кафе");
  b.write("places/p1", { notes: "New" }, "patch");
  assert.equal(b.db.all("SELECT MAX(id) AS id FROM activity")[0].id, activity(b.db, { limit: 1 })[0].id);
});

test("every field a place can have, every setting and every other document comes back as it was, also a second time", async () => {
  const p = "a".repeat(32);
  const q = "b".repeat(32);
  const text = {
    name: "Café “A”",
    cat: "food",
    sub: "local",
    gmaps: "https://maps.google.com/?q=1",
    bookUrl: "https://a.example/b",
    by: "assistant",
    verified: "2027-01-02",
  };
  const of = {
    string: (k) => text[k] || `${k} – кафе 🎷\n<b>`,
    boolean: () => true,
    number: (_k, r) => r.min + 0.25,
    integer: (_k, r) => r.max,
    enum: (_k, r) => r.values.at(-1),
    date: () => "2028-02-29",
    time: () => "23:59",
    lang: () => "pt-BR",
    asset: () => `asset:${p}`,
    list: (k, r) => (r.of.type === "asset" ? [`asset:${q}`] : k === "reels" ? ["AbC-1"] : ["olga", "gone"]),
    sources: () => [{ title: "S", url: "https://a.example" }],
    links: () => [{ url: "https://a.example/x", title: "L", kind: "video" }],
    credits: () => ({ [p]: { author: "A", license: "CC", source: "https://a.example" } }),
    open: () => ({
      mon: [
        ["09:00", "12:00"],
        ["20:00", "02:00"],
      ],
      tue: [],
      sun: [["00:00", "24:00"]],
      except: { "2027-12-31": [] },
    }),
    extra: () => ({ km: 12.5, level: "hard" }),
    tr: () => ({ ru: { name: "Кафе", notes: "да" }, he: { about: "קפה" } }),
  };
  const place = Object.fromEntries(Object.entries(PLACE_FIELDS).map(([k, r]) => [k, of[r.type](k, r)]));
  const config = {
    title: "T",
    city: "C",
    start: "2027-12-30",
    end: "2028-01-02",
    tz: "Pacific/Kiritimati",
    center: { lat: -16.5, lng: 179.9 },
    bounds: [
      [-17, 179],
      [-16, 180],
    ],
    offline: {
      bounds: [
        [-16.9, 179.1],
        [-16.1, 179.9],
      ],
    },
    local: { ru: { title: "Т", city: "Г" } },
    travel: "hike",
    units: "mi",
    mapStyle: "topo",
    color: "#0c6b74",
    idleDays: 365,
    assistant: { delete: true, settings: false },
    base: "none",
    categories: {
      food: {
        name: "Eat",
        icon: "🍜",
        color: "#112233",
        indoor: false,
        subs: [["local", "Local", "out"]],
        tr: { ru: { name: "Еда", subs: { local: "Мест" } } },
      },
    },
    fields: [
      { key: "km", label: "Km", type: "number" },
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
    filters: [{ key: "sea", emoji: "🌊", label: "Sea", tags: ["sea"] }],
    quick: ["veg"],
    ideas: [["🍕", "Pizza"]],
    preset: "nature",
  };
  const a = trip("a", { id: "olga", name: "Olga" });
  a.write("trip/config", config);
  a.write("trip/brief", { name: "B", text: "Long\ntext", tr: { ru: { text: "Т" } } });
  a.write("i18n/pt-BR", { name: "Português", strings: { Add: "Adicionar" } });
  a.write("places/every.thing:1~x", place);
  a.write("places/away", { name: "Away" });
  a.write("places/away", null, "delete");
  a.write("marks/every.thing:1~x.olga", { want: true });
  a.write("comments/every.thing:1~x.olga.k-1_z", { text: "Yes ✓" });
  const b = trip("b", { id: "me", name: "Me" });
  const c = trip("c", { id: "you", name: "You" });
  const one = await openArchive(await exportTrip(a.request));
  await importTrip(b.request, one);
  b.db.run("UPDATE sessions SET passkey_at = ?", b.now);
  const two = await openArchive(await exportTrip(b.request));
  await importTrip(c.request, two);
  assert.deepEqual([one.skipped, two.skipped], [[], []]);
  for (const t of [b, c]) {
    assert.deepEqual(docsOf(t.db), docsOf(a.db));
    assert.deepEqual(historyOf(t.db, one.last), historyOf(a.db, one.last));
  }
  const stored = read(c.db, "places", "every.thing:1~x").data;
  assert.deepEqual(
    Object.keys(PLACE_FIELDS).filter((k) => JSON.stringify(stored[k]) !== JSON.stringify(place[k])),
    [],
  );
  for (const { id, col, doc_id } of historyOf(c.db, one.last))
    assert.ok(restore(c.db, { actor: c.actor(), entry: id }).ok, `${col}/${doc_id} can be put back`);
});

test("the importing owner becomes the archive's owner; the others come without a way in", async () => {
  const from = sample({ photos: 1, places: 3 });
  from.db.run("UPDATE people SET lang = 'pt', created_at = 5 WHERE id = 'olga'");
  const archive = await openArchive(await exportTrip(from.request));
  const b = trip("target", { id: "random", name: "Me" });
  b.db.run(
    "INSERT INTO passkeys (id, person_id, handle, public_key, alg, created_at) VALUES ('k', 'random', 'target~x', x'00', -7, 1)",
  );
  b.db.run("INSERT INTO invites (id, token_hash, person_id, created_at) VALUES ('i', 'ih', 'random', 1)");
  await importTrip(b.request, archive);
  const people = Object.fromEntries(b.db.all("SELECT * FROM people").map((p) => [p.id, p]));
  assert.deepEqual(Object.keys(people).sort(), ["bot", "gone", "olga", "pavel", "second"]);
  assert.deepEqual(
    [people.olga.name, people.olga.role, people.olga.lang, people.olga.created_at],
    ["Olga", "owner", "pt", 5],
  );
  for (const t of ["sessions", "passkeys", "invites"]) assert.equal(count(b.db, `${t} WHERE person_id = 'olga'`), 1, t);
  assert.deepEqual([people.second.role, people.second.revoked_at], ["editor", null], "being an owner takes a passkey");
  assert.equal(people.pavel.lang, "ru");
  assert.ok(people.bot.revoked_at && people.gone.revoked_at);
  assert.ok(Object.values(people).every((p) => p.token_hash === null));
  assert.equal(count(b.db, "activity WHERE who_id = 'random' OR (col = 'people' AND doc_id = 'random')"), 0);
  assert.deepEqual(activity(b.db, { who: "olga", limit: 1, withAccess: true })[0].action, "signin");
});

test("an import that stops goes on; repeating changes nothing and counts nothing twice; edits wait until it ends", async () => {
  const archive = await openArchive(await exportTrip(sample().request));
  const b = trip("target");
  let left = 4;
  const flaky = async (path, init) => {
    if (left-- <= 0) throw new Error("connection lost");
    return b.request(path, init);
  };
  await assert.rejects(importTrip(flaky, archive, { wait: noWait }), { code: "offline" });
  const { id: who, ...me } = b.actor();
  assert.equal(
    write(b.db, { actor: { id: who, ...me }, col: "places", id: "mine", mode: "create", body: { name: "Mine" } }).error,
    "read_only",
  );
  b.db.run("INSERT INTO activity (at, who, action, col, doc_id) VALUES (1, 'Olga', 'signin', 'people', 'x')"); // a sign-in in the middle
  addBytes(b.db, 2);
  const blobs = count(b.db, "blobs");
  const bytes = countBytes(b.db);
  assert.ok(blobs > 0 && blobs < 12);
  assert.equal(Number(getMeta(b.db, "bytes")), bytes);

  // an answer that gets lost: the request was done, and is sent again
  let n = 0;
  const lossy = async (path, init) => {
    const r = await b.request(path, init);
    if (n++ % 2 === 0) throw new Error("answer lost");
    return r;
  };
  const result = await importTrip(lossy, archive, { wait: noWait });
  assert.equal(result.bytes, countBytes(b.db));
  assert.deepEqual([result.history, result.media, result.docs], [archive.history.length, 12, 46]);
  assert.equal(b.sent.filter((m) => m.type === "epoch").length, 1, "the epoch changes once");

  const state = () =>
    JSON.stringify(["docs", "activity", "people", "meta"].map((t) => b.db.all(`SELECT * FROM ${t} ORDER BY 1, 2`)));
  const before = state();
  b.requests = 0;
  assert.deepEqual(await importTrip(b.request, archive), { ...result, alreadyImported: b.now });
  assert.equal(b.requests, 1);
  assert.equal(state(), before);
  b.write("places/mine", { name: "Mine" });
});

test("an import that will not be finished is given up: the trip is empty, takes edits, and another file can come", async () => {
  const archive = await openArchive(await exportTrip(sample().request));
  const b = trip("target");
  b.write("trip/config", { title: "Mine" });
  const stopAfter = (n) => async (path, init) => {
    if (n-- <= 0) throw new Error("connection lost");
    return b.request(path, init);
  };
  await assert.rejects(importTrip(stopAfter(4), archive, { wait: noWait }), { code: "offline" });
  assert.ok(list(b.db, "places").length && count(b.db, "blobs"), "a part of it is here");
  const epoch = getMeta(b.db, "epoch");
  b.role = "editor";
  assert.equal((await b.post({ step: "cancel" })).error, "owner_only");
  b.role = "owner";
  b.token = (await (await b.request("import/token", { method: "POST" })).json()).token;
  const script = b.token;
  b.token = null;
  assert.equal((await b.post({ step: "cancel" })).ok, true);
  assert.deepEqual(
    [
      list(b.db, "places").length,
      count(b.db, "blobs"),
      count(b.db, "docs"),
      getMeta(b.db, "importing"),
      getMeta(b.db, "import_token"),
    ],
    [0, 0, 1, null, null],
  );
  assert.equal(Number(getMeta(b.db, "bytes")), countBytes(b.db));
  assert.notEqual(getMeta(b.db, "epoch"), epoch, "phones that fetched a part of it start again");
  assert.deepEqual(
    b.db.all("SELECT action, col FROM activity ORDER BY id").map((r) => `${r.action} ${r.col}`),
    ["signin people", "create trip"],
  );
  b.token = script;
  assert.equal((await b.post({ key: archive.key, step: "begin", last: archive.last, bytes: 1 })).error, "unauthorized");
  b.token = null;
  // a repeat changes nothing; then the trip is used, or filled from another file
  const now = getMeta(b.db, "epoch");
  assert.equal((await b.post({ step: "cancel" })).ok, true);
  assert.equal(getMeta(b.db, "epoch"), now);
  b.write("places/mine", { name: "Mine" });
  b.write("places/mine", null, "delete");
  const other = await openArchive(await exportTrip(sample({ photos: 2, places: 5 }).request));
  const r = await importTrip(b.request, other);
  assert.deepEqual([r.places, r.media, count(b.db, "blobs")], [4, 4, 4]);
  assert.equal(Number(getMeta(b.db, "bytes")), countBytes(b.db));

  // given up the second time this file was coming: its history from the first time stays, and is not doubled later
  for (const d of list(b.db, "places")) b.write(`places/${d.id}`, null, "delete");
  const rows = historyOf(b.db, other.last).length;
  await assert.rejects(importTrip(stopAfter(2), other, { wait: noWait }), { code: "offline" });
  assert.equal((await b.post({ step: "cancel" })).ok, true);
  assert.equal(historyOf(b.db, other.last).length, rows);
  assert.equal((await importTrip(b.request, other)).places, 4);
  assert.equal(historyOf(b.db, other.last).length, rows);
});

test("the same file again after its places were deleted: they come back, and history is not doubled", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 2, places: 5 }).request));
  const b = trip("target");
  const first = await importTrip(b.request, archive);
  const docs = docsOf(b.db);
  const history = historyOf(b.db, archive.last);
  const clear = () => {
    for (const d of list(b.db, "places")) b.write(`places/${d.id}`, null, "delete");
  };
  clear();
  b.db.run("DELETE FROM blobs WHERE id = ?", archive.media[0].id);
  b.db.run("DELETE FROM activity WHERE id = ?", archive.history[1].id);
  setMeta(b.db, "bytes", countBytes(b.db));
  const rows = count(b.db, "activity WHERE id > ?", archive.last);
  let left = 3; // it stops in the middle, too
  await assert.rejects(
    importTrip(
      async (path, init) => {
        if (left-- <= 0) throw new Error("lost");
        return b.request(path, init);
      },
      archive,
      { wait: noWait },
    ),
    { code: "offline" },
  );
  const second = await importTrip(b.request, archive);
  assert.equal(second.alreadyImported, undefined);
  assert.deepEqual({ ...second, epoch: 0, bytes: 0 }, { ...first, epoch: 0, bytes: 0 });
  assert.notEqual(second.epoch, first.epoch);
  assert.deepEqual(docsOf(b.db), docs);
  assert.deepEqual(historyOf(b.db, archive.last), history);
  assert.equal(count(b.db, "activity WHERE id > ?", archive.last), rows + 1, "one row for the import, none doubled");
  assert.equal(count(b.db, "activity WHERE id > ? AND col = 'places' AND version IS NOT NULL", archive.last), 0);
  assert.equal(count(b.db, "blobs"), archive.media.length);
  assert.equal(Number(getMeta(b.db, "bytes")), countBytes(b.db));

  // with the script's token: the used one only hears that it was done, a new one imports
  clear();
  const token = async () => (await (await b.request("import/token", { method: "POST" })).json()).token;
  const first2 = await token();
  b.token = first2;
  assert.equal((await importTrip(b.request, archive)).places, first.places);
  b.token = null;
  clear();
  b.token = first2;
  assert.equal((await importTrip(b.request, archive)).alreadyImported, b.now);
  assert.equal(list(b.db, "places").length, 0);
  b.token = null;
  b.token = await token();
  assert.equal((await importTrip(b.request, archive)).alreadyImported, undefined);
  assert.equal(list(b.db, "places").length, first.places);
});

test("a repeated batch is not written or counted twice", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 2, places: 5 }).request));
  const b = trip("target");
  const { key } = archive;
  assert.equal((await b.post({ key, step: "begin", last: archive.last, bytes: 1 })).ok, true);
  const bytes = await archive.photo(archive.media[0].id);
  const photo = { head: { id: archive.media[0].id, sha256: archive.media[0].sha256 }, bytes };
  const send = (item) =>
    b.request(`import?key=${key}`, {
      method: "POST",
      headers: { "content-type": "application/octet-stream" },
      body: pack([item]),
    });
  for (let i = 0; i < 2; i++) {
    assert.equal((await b.post({ key, step: "docs", docs: archive.docs })).ok, true);
    assert.equal((await b.post({ key, step: "history", rows: archive.history })).ok, true);
    assert.equal((await send(photo)).status, 200);
    assert.equal(Number(getMeta(b.db, "bytes")), countBytes(b.db));
    assert.equal(Number(getMeta(b.db, "seq")), archive.docs.length);
  }
  assert.equal(
    (await send({ ...photo, head: { ...photo.head, id: blobId(), sha256: "0".repeat(64) } })).status,
    400,
    "damaged on the way",
  );
  assert.equal(
    (await send({ head: { id: blobId(), sha256: hash("<svg/>") }, bytes: new TextEncoder().encode("<svg/>") })).status,
    400,
    "not a photo",
  );
  const early = await b.post({
    key,
    step: "finish",
    people: archive.people,
    docs: archive.docs.map((d) => `${d.col}/${d.id}`),
    media: archive.media.map((m) => m.id),
    history: archive.history.length,
  });
  assert.match(early.message, /not everything arrived/);
  assert.ok(getMeta(b.db, "importing"), "still closed");
});

test("an import into a trip where more has happened than in the archive", async () => {
  const from = trip("small");
  const rows = 7;
  from.write("trip/config", { title: "Small" });
  const plain = await openArchive(await exportTrip(from.request));
  for (const [last, history] of [
    [0, []],
    [plain.last, plain.history],
    [rows - 1, [{ ...plain.history[0], id: rows - 1 }]],
    [rows, []],
  ]) {
    const b = trip("target");
    for (let i = 1; i < rows; i++)
      b.db.run("INSERT INTO activity (at, who, action, col, doc_id) VALUES (?, 'Olga', 'invite', 'people', 'x')", i);
    setMeta(b.db, "bytes", countBytes(b.db));
    const r = await importTrip(b.request, { ...plain, last, history }, { wait: noWait });
    assert.equal(r.history, history.length, `last id ${last}`);
    assert.equal(count(b.db, "activity WHERE col = 'people'"), rows, "what happened here is still there");
    const [top] = b.db.all("SELECT id, action FROM activity ORDER BY id DESC LIMIT 1");
    assert.equal(top.action, "import", "and before the import");
  }
});

test("a damaged photo or too little space is found before the trip is closed; an import can be cancelled at any point", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 4, places: 5 }).request));
  const first = archive.media[0].id;
  const state = (db) => [
    docsOf(db),
    db.all("SELECT id, type, size FROM blobs ORDER BY id"),
    db.all("SELECT at, who, action, col, doc_id, version, data FROM activity ORDER BY at, id"),
    Number(getMeta(db, "bytes")),
    db.all("SELECT k FROM meta ORDER BY k"),
  ];
  const fresh = () => {
    const b = trip("target");
    b.write("trip/config", { title: "New trip" });
    b.write("i18n/ru", { name: "Mine", strings: {} }, "set");
    b.photo(jpeg(500));
    return b;
  };

  let b = fresh();
  let had = state(b.db);
  await assert.rejects(
    importTrip(
      b.request,
      {
        ...archive,
        photo: async (id) => {
          const x = await archive.photo(id);
          if (id === first) x[50] ^= 1;
          return x;
        },
      },
      { wait: noWait },
    ),
    { code: "bad_archive" },
  );
  assert.deepEqual([state(b.db), b.requests], [had, 0]);

  // the texts count too, not only the photos
  setMeta(b.db, "bytes", LIMITS.tripBytes - archive.media.reduce((s, m) => s + m.size, 0) - 1000);
  await assert.rejects(importTrip(b.request, archive, { wait: noWait }), { code: "quota" });
  assert.equal(getMeta(b.db, "importing"), null);

  // it turns out only later: the trip fills up from elsewhere, or a row is refused
  for (const [code, archived] of [
    ["quota", archive],
    ["invalid_argument", { ...archive, history: [{ ...archive.history[0], who: 5 }] }],
  ]) {
    b = fresh();
    had = state(b.db);
    let n = 0;
    await assert.rejects(
      importTrip(
        async (path, init) => {
          if (code === "quota" && ++n === 3) setMeta(b.db, "bytes", LIMITS.tripBytes);
          return b.request(path, init);
        },
        archived,
        { wait: noWait },
      ),
      { code },
    );
    assert.deepEqual(state(b.db), had, code);
  }

  // given up after any number of requests
  for (let stop = 1; stop < 5; stop++) {
    b = fresh();
    had = state(b.db);
    let left = stop;
    const epoch = getMeta(b.db, "epoch");
    await assert.rejects(
      importTrip(
        async (path, init) => {
          if (left-- <= 0) throw new Error("lost");
          return b.request(path, init);
        },
        archive,
        { wait: noWait },
      ),
      { code: "offline" },
    );
    assert.ok(getMeta(b.db, "importing"));
    assert.equal(await cancelImport(b.request, { key: "f".repeat(64) }), false, "not an import of another file");
    b.role = "editor";
    await assert.rejects(cancelImport(b.request), { code: "owner_only" });
    b.role = "owner";
    assert.equal(await cancelImport(b.request), true);
    assert.deepEqual(state(b.db), had, `after ${stop} requests`);
    assert.notEqual(getMeta(b.db, "epoch"), epoch, "phones drop what they saw of it");
    assert.deepEqual(
      b.sent.map((m) => m.type),
      ["status", "epoch"],
    );
    assert.equal(await cancelImport(b.request), false, "a repeat");
    b.write("places/mine", { name: "Mine" });
    b.write("places/mine", null, "delete");
    assert.equal((await importTrip(b.request, archive)).places, 4, "and the file can come after all");
    assert.equal(count(b.db, "meta WHERE k LIKE 'was:%'"), 0);
  }
});

test("making room, asked for just before an import began, doesn't take the versions that the import brings", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 1, places: 3 }).request));
  const b = trip("target");
  let send;
  const body = new ReadableStream({
    start: (c) => {
      send = () => {
        c.enqueue(new TextEncoder().encode("{}"));
        c.close();
      };
    },
  });
  const asked = admin["POST admin/free-space"](
    new Request("https://trips.example/t/target/api/admin/free-space", { method: "POST", body, duplex: "half" }),
    { db: b.db, actor: b.actor(), params: { tripId: "target" }, now: b.now, broadcast() {} },
  );
  await b.post({ key: archive.key, step: "begin", last: archive.last, bytes: archive.bytes });
  await b.post({ key: archive.key, step: "docs", docs: archive.docs });
  await b.post({ key: archive.key, step: "history", rows: archive.history });
  const versions = () => count(b.db, "activity WHERE data IS NOT NULL");
  const had = versions();
  send();
  assert.deepEqual([(await asked).status, versions()], [403, had]);
  assert.equal((await importTrip(b.request, archive)).places, 2);
});

test("cancelling a second import of the same file keeps the history of the first", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 2, places: 5 }).request));
  const b = trip("target");
  await importTrip(b.request, archive);
  for (const d of list(b.db, "places")) b.write(`places/${d.id}`, null, "delete");
  const history = () => historyOf(b.db, archive.last);
  const had = history();
  let left = 3;
  await assert.rejects(
    importTrip(
      async (path, init) => {
        if (left-- <= 0) throw new Error("lost");
        return b.request(path, init);
      },
      archive,
      { wait: noWait },
    ),
    { code: "offline" },
  );
  assert.equal(await cancelImport(b.request), true);
  assert.deepEqual([history(), list(b.db, "places").length], [had, 0]);
  assert.equal((await importTrip(b.request, archive)).places, 4);
  assert.deepEqual(history(), had);
});

test("another file, begun and given up, moves nothing: the first one still finds its history, and it is not doubled", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 2, places: 5 }).request));
  const other = await openArchive(await exportTrip(sample({ photos: 0, places: 3 }).request));
  const b = trip("target");
  await importTrip(b.request, archive);
  for (const d of list(b.db, "places")) b.write(`places/${d.id}`, null, "delete");
  const rows = () => b.db.all("SELECT id, at, action, col, doc_id, version, data FROM activity ORDER BY id");
  const had = rows();
  assert.equal((await b.post({ key: other.key, step: "begin", last: other.last, bytes: 0 })).ok, true);
  assert.equal(await cancelImport(b.request), true);
  assert.deepEqual(rows(), had);
  assert.equal((await importTrip(b.request, archive)).places, 4);
  assert.equal(rows().length, had.length + 1, "only the row that says it was imported");
});

test("the second import of a file can't be finished with what the first one left", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 0, places: 3 }).request));
  const b = trip("target");
  const { key, last, docs, people, history } = archive;
  await importTrip(b.request, archive);
  for (const d of list(b.db, "places")) b.write(`places/${d.id}`, null, "delete");
  await b.post({ key, step: "begin", last, bytes: 0 });
  const finish = {
    key,
    step: "finish",
    people,
    docs: docs.map((d) => `${d.col}/${d.id}`),
    media: [],
    history: history.length,
  };
  assert.equal((await b.post(finish)).status, 400);
  assert.equal((await importTrip(b.request, archive)).places, 2);
});

test("history rows the app could not show, and numbers that can't be counted on from", async () => {
  const from = sample({ photos: 0, places: 2 });
  const good = await openArchive(await exportTrip(from.request));
  const b = trip("target");
  const p0 = good.docs.find((d) => d.id === "p0");
  const row = good.history.find((r) => r.doc_id === "p0");
  const history = [
    { ...row, changes: { name: 5, about: ["a", "b"], tips: null } },
    { ...row, id: row.id + 1, at: 8e15, version: Number.MAX_SAFE_INTEGER },
  ];
  await importTrip(b.request, {
    ...good,
    docs: [{ ...p0, version: Number.MAX_SAFE_INTEGER }],
    history,
    last: row.id + 1,
  });
  const [late, odd] = activity(b.db, { doc: "p0" });
  assert.deepEqual([odd.changes, late.version], [{ about: ["a", "b"] }, null]);
  assert.ok(late.at <= b.now + 86_400_000);
  assert.equal(b.write("places/p0", { notes: "x" }, "patch").version, 2);
  for (const last of [LIMITS.number + 1, 5e15])
    assert.equal((await trip("other").post({ key: good.key, step: "begin", last, bytes: 1 })).status, 400);
  const file = (rows) => {
    const parts = [];
    const zip = zipTo((c) => parts.push(c));
    addTexts(zip, {
      trip: { docs: [], media: [] },
      people: [{ id: "o", name: "O", role: "owner" }],
      history: rows,
      exportedAt: 1,
    });
    zip.end();
    return openArchive(new Blob(parts));
  };
  await file([row]);
  for (const bad of [
    { ...row, id: 5e15 },
    { ...row, at: 9e15 },
  ])
    await assert.rejects(file([bad]), { code: "bad_archive" });
});

test("only an owner, only into a trip without places, one file at a time, within the budget", async () => {
  const a = sample({ photos: 1, places: 3 });
  const archive = await openArchive(await exportTrip(a.request));
  const begin = { key: archive.key, step: "begin", last: archive.last, bytes: 10 };
  const b = trip("target");
  for (const role of ["editor", "member", "viewer", "assistant"]) {
    b.role = role;
    for (const [path, method] of [
      ["export", "GET"],
      ["import", "POST"],
      ["import/token", "POST"],
    ])
      assert.equal(
        (await b.request(path, { method, ...(method === "POST" ? { body: "{}" } : {}) })).status,
        403,
        `${role} ${path}`,
      );
  }
  b.role = "owner";
  assert.equal((await b.post({ ...begin, bytes: LIMITS.tripBytes + 1 })).error, "quota");
  assert.equal(getMeta(b.db, "importing"), null);
  assert.equal((await b.post({ ...begin, step: "docs", docs: [] })).status, 400, "not begun");
  assert.equal((await b.post(begin)).ok, true);
  assert.equal((await b.post({ ...begin, key: "f".repeat(64) })).error, "exists");
  setMeta(b.db, "bytes", LIMITS.tripBytes);
  const rows = countBytes(b.db);
  assert.equal((await b.post({ key: archive.key, step: "docs", docs: archive.docs })).status, 507);
  assert.equal(countBytes(b.db), rows, "nothing left behind");
  assert.equal((await a.post({ ...begin, key: "f".repeat(64) })).error, "exists", "a trip with places");
});

test("the script's token: made with a fresh passkey for an empty trip, one import, one hour", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 1, places: 3 }).request));
  const b = trip("target", { id: "random", name: "Me" });
  b.now = T0 + LIMITS.freshMs + 1;
  assert.equal((await (await b.request("import/token", { method: "POST" })).json()).error, "passkey_needed");
  b.now = T0 + 1000;
  const { token, until } = await (await b.request("import/token", { method: "POST" })).json();
  assert.equal(until, b.now + LIMITS.importMs);
  assert.ok(!JSON.stringify(b.db.all("SELECT * FROM meta")).includes(token.split("~")[1]), "only its hash is stored");
  b.token = token;
  assert.equal((await b.request("export")).status, 401);
  assert.equal((await b.request("import/token", { method: "POST" })).status, 401);
  let n = 0; // the last answer gets lost
  const lossy = async (path, init) => {
    const r = await b.request(path, init);
    if (/"finish"/.test(init.body) && !n++) throw new Error("lost");
    return r;
  };
  assert.equal((await importTrip(lossy, archive, { wait: noWait })).owner.id, "olga");
  assert.equal(n, 2);
  const again = { key: "f".repeat(64), step: "begin", last: 5, bytes: 0 };
  b.db.run("UPDATE docs SET deleted = 1 WHERE col = 'places'");
  assert.equal((await b.post(again)).error, "unauthorized", "never a second import");
  b.token = `other1~${token.split("~")[1]}`;
  assert.equal((await b.post(again)).status, 401);
  b.token = token;
  b.now = until;
  assert.equal((await b.post(again)).status, 401, "expired");
  purgeArchive(b.db, until);
  assert.equal(getMeta(b.db, "import_token"), null);
});

test("an import request over the limit is refused as soon as it is too long, also without a length", async () => {
  let sent = 0;
  const body = new ReadableStream({
    pull(controller) {
      sent += 1_000_000;
      controller.enqueue(new Uint8Array(1_000_000));
    },
  });
  const init = /** @type {any} */ ({ method: "POST", body, duplex: "half" });
  const refused = await trip("target").request("import", init);
  assert.equal(refused.status, 413);
  assert.equal((await refused.json()).error, "too_large");
  assert.ok(sent < 20_000_000, `${sent} bytes were read`);
});

test("whoever loses the right while a batch is on its way can't finish it", async () => {
  const archive = await openArchive(await exportTrip(sample({ photos: 1, places: 3 }).request));
  const key = archive.key;
  const bytes = jpeg(3000);
  const batches = {
    docs: [`import`, JSON.stringify({ key, step: "docs", docs: archive.docs }), "application/json"],
    photos: [
      `import?key=${key}`,
      pack([{ head: { id: blobId(), sha256: hash(bytes), created_at: T0 }, bytes }]),
      "application/octet-stream",
    ],
  };
  /** @type {Record<string, [number, (db: any) => void, boolean?]>} */
  const cases = {
    "signed out": [401, (db) => db.run("UPDATE sessions SET revoked_at = 1")],
    "no longer an owner": [403, (db) => db.run("UPDATE people SET role = 'editor'")],
    "trip deleted": [410, (db) => setMeta(db, "status", "deleted")],
    "trip archived": [403, (db) => setMeta(db, "status", "archived")],
    "token ended": [401, (db) => setMeta(db, "import_token", null), true],
    "another token made": [
      401,
      (db) =>
        setMeta(
          db,
          "import_token",
          JSON.stringify({ ...JSON.parse(getMeta(db, "import_token")), hash: "0".repeat(64) }),
        ),
      true,
    ],
    nothing: [200, () => {}],
    "nothing, with a token": [200, () => {}, true],
  };
  for (const [what, [status, change, byToken]] of Object.entries(cases))
    for (const [kind, [path, body, type]] of Object.entries(batches)) {
      const b = trip("target");
      if (byToken) b.token = (await (await b.request("import/token", { method: "POST" })).json()).token;
      assert.equal((await b.post({ key, step: "begin", last: archive.last, bytes: 10 })).ok, true);
      const all = () =>
        JSON.stringify([
          b.db.all("SELECT col, id FROM docs"),
          b.db.all("SELECT id FROM blobs"),
          getMeta(b.db, "bytes"),
        ]);
      const had = all();
      const whole = new Uint8Array(await new Response(body).arrayBuffer());
      let part = 0;
      const stream = new ReadableStream(
        {
          pull(c) {
            if (!part++) return c.enqueue(whole.slice(0, 9));
            change(b.db);
            c.enqueue(whole.slice(9));
            c.close();
          },
        },
        { highWaterMark: 0 },
      );
      const r = await b.request(path, {
        method: "POST",
        duplex: "half",
        headers: { "content-type": type },
        body: stream,
      });
      assert.equal(r.status, status, `${what}, ${kind}`);
      assert.equal(all() === had, status !== 200, `${what}, ${kind}: written or not`);
    }
});

test("export asks for a fresh passkey, then lets the same device finish", async () => {
  const a = sample({ photos: 1, places: 3 });
  a.now = T0 + LIMITS.freshMs + 1;
  await assert.rejects(exportTrip(a.request), { code: "passkey_needed", status: 403 });
  assert.equal((await a.request("export?history=0&to=9")).status, 403);
  a.now = T0 + 1000;
  const slow = async (path, init) => {
    const r = await a.request(path, init);
    a.now = T0 + LIMITS.freshMs + 1;
    return r;
  };
  await openArchive(await exportTrip(slow));
  a.now = T0 + 1000 + LIMITS.importMs;
  assert.equal((await a.request("export?history=0&to=9")).status, 403);
});

test("a wrong or damaged file is refused before anything is sent", async () => {
  await assert.rejects(openArchive(new Blob(["hello"])), ArchiveError);
  const make = (change) => {
    const parts = [];
    const zip = zipTo((c) => parts.push(c));
    const photo = jpeg(50);
    const id = blobId();
    const x = {
      trip: {
        docs: [{ col: "places", id: "a", version: 1, data: { name: "A", fav: true } }],
        media: [{ id, type: "image/jpeg", size: 50, sha256: hash(photo) }],
      },
      people: [{ id: "o", name: "O", role: "owner" }],
      history: [],
      exportedAt: 1,
    };
    change(x);
    if (!x.noPhoto) zip.add(`media/${id}`, photo);
    addTexts(zip, x);
    zip.end();
    return openArchive(new Blob(parts));
  };
  assert.equal((await make(() => {})).docs.length, 1);
  for (const change of [
    (x) => {
      x.noPhoto = true;
    },
    (x) => {
      x.trip.media[0].size = 51;
    },
    (x) => {
      x.trip.docs.push(x.trip.docs[0]);
    },
    (x) => {
      x.people[0].id = "a.b";
    },
    (x) => {
      x.history = [{ id: 2 }, { id: 1 }];
    },
  ])
    await assert.rejects(make(change), { code: "bad_archive" }, String(change));
  const partly = await make((x) =>
    x.trip.docs.push(
      { col: "marks", id: "a.o", data: { want: 1 } },
      { col: "meet", id: "o", data: {} },
      { col: "trip", id: "secret", data: {} },
    ),
  );
  assert.equal(partly.skipped.length, 3);
  assert.throws(() => unpack(pack([{ head: { id: "x" }, bytes: jpeg(10) }]).slice(0, -1).buffer), ArchiveError);
});

/* ---------- old trips ---------- */
const row = (id, who, action, col, doc_id, changes = {}, data = null, version = null) => ({
  id,
  at: T0 + id,
  who,
  action,
  col,
  doc_id,
  name: null,
  changes: JSON.stringify(changes),
  version,
  data: data && JSON.stringify(data),
});
function legacy() {
  const photo = blobId();
  const big = jpeg(1_500_000);
  const files = { [photo]: big, [photo + "-s"]: jpeg(700) };
  const cafe = {
    name: "Blue Door",
    cat: "food",
    lat: 38.7,
    lng: -9.1,
    for: ["Anna", "Benny", "Zed"],
    by: "claude",
    reels: ["AbC-1"],
    img: `asset:${photo}`,
    imgs: [],
    rating: null,
    fav: true,
    sugg: false,
    approx: true,
    id: "cafe",
    _check: "x",
    updatedAt: T0,
    updatedBy: "Claude",
    tr: { ru: { about: "Кафе" } },
  };
  const stay = {
    name: "Flat",
    cat: "stay",
    stayType: "airbnb",
    guests: ["anna ", "Ben"],
    updatedAt: T0,
    updatedBy: "Anna",
  };
  const person = (id, name, role, extra) => ({
    id,
    name,
    role,
    token_hash: `secret-hash-${id}`,
    created_at: T0,
    created_by: "Anna",
    revoked_at: null,
    last_seen: T0,
    lang: "en",
    max_devices: 2,
    ...extra,
  });
  return {
    photo,
    files,
    cafe,
    people: [person("anna", "Anna", "owner"), person("ben", "Ben", "editor"), person("bot", "Claude", "claude")],
    docs: [
      ["trip", "config", { title: "Old trip", city: "Lisbon", name: "config", updatedAt: T0, updatedBy: "Anna" }],
      ["trip", "brief", { text: "Hello", tr: { ru: { text: "Привет" } } }],
      ["places", "cafe", cafe],
      ["places", "flat", stay],
      ["i18n", "ru", { name: "Русский", strings: { Add: "Добавить" } }],
      ["meet", "ben", { name: "📍 Ben", by: "Ben", lat: 38.75555, lng: -9, at: 1, until: 2 }],
    ]
      .map(([col, id, data], i) => ({
        col,
        id,
        data: JSON.stringify(data),
        version: 2 + i,
        updated_at: T0 + i,
        deleted: 0,
        seq: 90 + i,
      }))
      .concat({
        col: "places",
        id: "old",
        data: JSON.stringify({ name: "Closed bar", guests: [] }),
        version: 3,
        updated_at: T0,
        deleted: 1,
        seq: 99,
      }),
    activity: [
      row(3, "Anna", "import", "places", "cafe", {}, { ...cafe, for: ["Benny"], name: "Blue" }, 1),
      row(4, "Anna", "rename", "people", "ben", { name: ["Benny", "Ben"] }),
      row(5, "🔒", "blocked", "people", "ben", { device: ["Phone · Lisbon, PT", null] }),
      row(6, "Claude", "upload", "blobs", photo, { source: [null, "https://upload.wikimedia.org/x/Blue_door.jpg"] }),
      row(
        8,
        "Claude",
        "update",
        "places",
        "cafe",
        { for: [["Benny"], ["Anna", "Benny", "Zed"]], by: [null, "claude"], fav: [null, true] },
        cafe,
        2,
      ),
      row(9, "Rita", "set", "meet", "rita", { lat: [null, 38.75555] }, { lat: 38.75555, lng: 1, until: 1 }, 1),
      row(10, "Anna", "delete", "places", "old", {}, { name: "Closed bar" }, 3),
    ],
    blobs: Object.entries(files).map(([id, b]) => ({
      id,
      type: "image/jpeg",
      created_at: T0,
      n: b.length,
      sha256: hash(b),
    })),
  };
}

test("an old trip converts: names to ids everywhere, links, photo sources, nothing private", () => {
  const old = legacy();
  const { trip: t, people, history, report } = convertLegacy(old);
  const doc = (path) => t.docs.find((d) => `${d.col}/${d.id}` === path);
  const zed = people.find((p) => p.name === "Zed");
  const rita = people.find((p) => p.name === "Rita");
  assert.ok(zed.removed && rita.removed && zed.role === "viewer");
  assert.deepEqual(people.map((p) => p.role).slice(0, 3), ["owner", "editor", "assistant"]);
  assert.deepEqual(doc("places/cafe").data, {
    name: "Blue Door",
    cat: "food",
    lat: 38.7,
    lng: -9.1,
    for: ["anna", "ben", zed.id],
    by: "assistant",
    img: `asset:${old.photo}`,
    imgs: [],
    updatedAt: T0,
    updatedBy: "Claude",
    tr: { ru: { about: "Кафе" } },
    links: [{ url: "https://www.instagram.com/p/AbC-1/", kind: "reel" }],
    credits: { [old.photo]: { source: "https://upload.wikimedia.org/x/Blue_door.jpg" } },
  });
  assert.deepEqual(doc("places/flat").data.guests, ["anna", "ben"]);
  assert.deepEqual([doc("places/old").deleted, doc("places/old").version, doc("meet/ben")], [true, 3, undefined]);
  assert.deepEqual(
    history.map((r) => [r.id, r.who, r.who_id]),
    [
      [3, "Anna", "anna"],
      [6, "Claude", "bot"],
      [8, "Claude", "bot"],
      [9, "Rita", rita.id],
      [10, "Anna", "anna"],
    ],
  );
  assert.deepEqual(history[0].data.for, ["ben"], "old versions too, by the name of then");
  assert.deepEqual(history[2].changes, { for: [["ben"], ["anna", "ben", zed.id]], by: [null, "assistant"] });
  assert.deepEqual([history[3].data, history[3].changes], [null, {}]);
  assert.doesNotMatch(JSON.stringify([t, people, history]), /secret-hash|38\.75555|Phone/);
  assert.deepEqual(
    [report.removedPeople, report.signInRowsLeftOut, report.meetPinsLeftOut, report.creditsFound, report.refused],
    [2, 2, 1, 1, []],
  );
  assert.deepEqual(
    convertLegacy(old),
    { trip: t, people, history, report },
    "the same every time, so an import can be resumed with a new zip",
  );
});

test("whatever an old document loses is counted, and listed with its place but not its value", () => {
  const old = legacy();
  const clean = convertLegacy(old).report;
  const hex = "a".repeat(32);
  assert.deepEqual(
    [clean.fieldsDropped, clean.oldFieldsDropped],
    [{ "trip.name": 1 }, {}],
    "what is changed on purpose is not a loss",
  );
  const bad = {
    ...old.cafe,
    imgs: ["https://x.test/a.jpg", `asset:${hex}`, "asset:nothex", ""],
    sources: [{ name: "only" }, { title: "Guide", url: "https://x.test", date: "2020" }, {}],
    links: [
      { url: "ftp://x.test", title: "T" },
      { url: "https://x.test", title: "T", n: 1 },
    ],
    tr: { ru: { about: "Кафе", sub: "secret-sub", vegDish: 5 }, cs: { sub: "x" }, he: {} },
    extra: { long: "x".repeat(300), ok: "fine" },
    open: {
      mon: [["9", "10"]],
      tue: [["09:00", "10:00"]],
      except: { "2027-04-10": [], soon: [], later: [["1", "2"]] },
    },
    credits: { [hex]: { author: "A", license: 3 } },
    for: ["Anna", 7],
    reels: ["AbC-1", { code: "x" }],
    rating: "high",
    mystery: { a: 1 },
    tips: null,
  };
  old.docs.find((d) => d.id === "cafe").data = JSON.stringify(bad);
  old.docs.find((d) => d.id === "ru").data = JSON.stringify({
    name: "Русский",
    strings: { "Add. This": 4, Go: "Идти" },
  });
  old.activity.find((r) => r.id === 8).data = JSON.stringify({
    ...old.cafe,
    imgs: ["x"],
    sources: [{ title: "A", date: "b" }],
  });
  const { report, trip: t } = convertLegacy(old);
  const lost = report.dropped.filter((x) => x.startsWith("places/cafe: ")).map((x) => x.slice(13));
  assert.deepEqual(report.fieldsDropped, {
    "trip.name": 1,
    "i18n.strings[]": 1,
    "imgs[]": 2,
    "sources[]": 1,
    "sources[].date": 1,
    "links[]": 1,
    "links[].n": 1,
    "tr.sub": 2,
    "tr.vegDish": 1,
    "extra.long": 1,
    "open.mon": 1,
    "open.except[]": 1,
    "credits[].license": 1,
    "for[]": 1,
    "reels[]": 1,
    rating: 1,
    mystery: 1,
  });
  assert.deepEqual(
    lost.sort(),
    [
      "imgs[0]",
      "imgs[2]",
      "sources[0]",
      "sources[1].date",
      "links[0]",
      "links[1].n",
      "tr.ru.sub",
      "tr.ru.vegDish",
      "tr.cs.sub",
      "extra.long",
      "open.mon",
      "open.except.later",
      `credits.${hex}.license`,
      "for[1]",
      "reels[1]",
      "rating",
      "mystery",
    ].sort(),
  );
  assert.deepEqual(report.oldFieldsDropped, { "imgs[]": 1, "sources[].date": 1 });
  assert.ok(report.dropped.includes("history row 8 (places/cafe): imgs[0]"));
  assert.doesNotMatch(JSON.stringify(report), /secret-sub|x\.test/);
  assert.deepEqual(t.docs.find((d) => d.id === "cafe").data.imgs, [`asset:${hex}`]);
});

test("photos that were files, the importer's rows and the connector's rights come along", () => {
  const old = legacy();
  const at = (id) => `asset:${id}`;
  const first = { ...old.cafe, img: "photos/blue.jpg?v=1" };
  const other = blobId();
  old.activity.find((r) => r.id === 3).who = "Import";
  old.activity.push(
    row(11, "Import", "import", "places", "cafe", {}, first, 1),
    row(12, "Claude", "update", "places", "cafe", { img: ["photos/blue.jpg?v=2", at(old.photo)] }, old.cafe, 2),
    row(13, "Import", "import", "places", "flat", {}, { name: "Flat", img: "photos/twice.jpg" }, 1),
    ...[old.photo, other].map((id, i) =>
      row(14 + i, "Claude", "update", "places", "flat", { img: ["photos/twice.jpg", at(id)] }, null, 2),
    ),
  );
  const { trip: t, people, history, report } = convertLegacy(old);
  const by = (id) => history.find((r) => r.id === id);
  assert.equal(by(11).data.img, at(old.photo), "an old version finds its photo");
  assert.equal(by(11).data.credits[old.photo].source, "https://upload.wikimedia.org/x/Blue_door.jpg");
  assert.equal(by(13).data.img, undefined, "two answers: not guessed");
  assert.deepEqual([report.namedPhotosFound, report.oldFieldsDropped], [1, { img: 1 }]);
  assert.deepEqual(
    [by(3).who, by(3).who_id, people.some((p) => p.name === "Import")],
    ["Import", null, false],
    "nobody is called Import",
  );
  const allowed = (x) => x.docs.find((d) => d.id === "config").data.assistant;
  assert.deepEqual([allowed(t), report.assistantRightsKept], [{ delete: true, settings: true }, true]);
  old.people.find((p) => p.role === "claude").revoked_at = T0;
  assert.equal(allowed(convertLegacy(old).trip), undefined, "not for a connector that was removed");
});

test("several owners: the one who imports must be named", () => {
  const old = legacy();
  const convert = (owner) => convertLegacy(old, { owner }).people[0].id;
  old.people.find((p) => p.id === "ben").role = "owner";
  assert.throws(() => convertLegacy(old), /2 owners/);
  assert.throws(() => convert("Nobody"), /0 owners/);
  assert.deepEqual([convert("ben "), convert("Anna")], ["ben", "anna"]);
  old.people.find((p) => p.id === "anna").revoked_at = T0;
  assert.equal(convertLegacy(old).people[0].id, "ben", "a removed owner does not count");
});

test("a backup folder becomes a zip that imports, with every place restorable", async () => {
  const dir = mkdtempSync(join(tmpdir(), "tm-legacy-"));
  const old = legacy();
  const zip = join(dir, "out.zip");
  try {
    mkdirSync(join(dir, "blobs"));
    for (const k of ["docs", "activity", "people", "blobs"])
      writeFileSync(join(dir, `${k}.json`), JSON.stringify(old[k]));
    for (const [id, b] of Object.entries(old.files)) writeFileSync(join(dir, "blobs", id), b);
    legacyExport(dir, zip);
    assert.equal(statSync(zip).mode & 0o777, 0o600);
    const archive = await openArchive(await openAsBlob(zip));
    const b = trip("target", { id: "random", name: "Me" });
    assert.deepEqual(archive.skipped, []);
    const result = await importTrip(b.request, archive);
    assert.deepEqual([result.owner.id, result.places, result.history, result.media], ["anna", 2, 5, 2]);
    assert.deepEqual(
      Object.fromEntries(blobsOf(b.db).map((x) => [x.id, x.data])),
      Object.fromEntries(old.blobs.map((x) => [x.id, x.sha256])),
    );
    for (const r of activity(b.db, { kind: "places", withImports: true }).filter(
      (x) => x.restorable && x.action !== "delete",
    ))
      assert.equal(restore(b.db, { actor: b.actor(), entry: r.id }).ok, true);
    assert.equal(list(b.db, "places").length, 2);
    // on the command line: losses end with 2 and a private list; what is printed names fields only
    old.docs.find((d) => d.id === "cafe").data = JSON.stringify({ ...old.cafe, imgs: ["https://x.test/a.jpg"] });
    writeFileSync(join(dir, "docs.json"), JSON.stringify(old.docs));
    const run = spawnSync(
      process.execPath,
      [fileURLToPath(new URL("../../scripts/legacy-export.mjs", import.meta.url)), dir, zip],
      { encoding: "utf8" },
    );
    assert.equal(run.status, 2, run.stderr);
    assert.equal(JSON.parse(run.stdout).fieldsDropped["imgs[]"], 1);
    assert.doesNotMatch(run.stdout + run.stderr, /cafe|x\.test|Blue/);
    assert.match(readFileSync(`${zip}.refused.txt`, "utf8"), /^left out: places\/cafe: imgs\[0\]$/m);
    assert.equal(statSync(`${zip}.refused.txt`).mode & 0o777, 0o600);
    writeFileSync(join(dir, "blobs", old.photo), jpeg(10));
    assert.throws(() => legacyExport(dir, zip), /is not what blobs.json says/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("sha256 as the server and the script make it", async () =>
  assert.equal(await sha256(new TextEncoder().encode("a")), hash("a")));
