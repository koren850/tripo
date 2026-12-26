// Moving an old trip into this site, and a trip out and into another, on a running Worker (test/api.sh import): the same
// scripts as for a real one. The old trip is invented, its photos are random bytes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, openAsBlob, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import test, { after, before } from "node:test";
import { exportTrip, importTrip, openArchive, unpack } from "../../lib/archive.js";
import {
  BASE,
  addPerson,
  ageChecks,
  closeSockets,
  confirm,
  newHost,
  newTrip,
  ok,
  phone,
  signIn,
  socket,
} from "./helpers.mjs";

const PLACES = 150;
const PHOTOS = 40;
const T0 = 1_780_000_000_000;
const dir = mkdtempSync(path(tmpdir(), "tm-import-"));
const zip = path(dir, "trip.zip");
const tokenFile = path(dir, "token");
const hash = (b) => createHash("sha256").update(b).digest("hex");
const says = (r, status, error) => assert.deepEqual([r.status, r.body?.error], [status, error], r.text.slice(0, 300));
const run = (...args) =>
  new Promise((r) => {
    const child = spawn(process.execPath, args);
    let out = "";
    for (const s of [child.stdout, child.stderr])
      s.on("data", (d) => {
        out += d;
      });
    child.on("close", (code) => r({ code, out }));
  });
/** request() for lib/archive.js, as the app has it: with the owner's cookie. */
const asOwner =
  (t) =>
  (p, init = {}) =>
    fetch(`${BASE}/t/${t.id}/api/${p}`, {
      ...init,
      headers: { ...init.headers, Cookie: t.owner.cookie(), Origin: BASE },
    });
const photosOf = async (t) => {
  const { media } = ok(await t.api(t.owner, "GET", "media"));
  const todo = new Set(media.map((m) => m.id));
  const found = new Map();
  while (todo.size) {
    const r = await asOwner(t)("pack", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: [...todo].slice(0, 200) }),
    });
    assert.equal(r.status, 200);
    for (const { head, bytes } of unpack(await r.arrayBuffer())) {
      assert.ok(!head.missing);
      todo.delete(head.id);
      found.set(head.id, hash(bytes));
    }
  }
  return found;
};
const docsOf = async (t) => ok(await t.api(t.owner, "GET", "docs")).docs.filter((d) => !d.deleted);

/* ---------- the invented old trip: raw rows of the old tables, and photos ---------- */
const files = new Map();
const blobs = [];
for (let i = 0; i < PHOTOS; i++) {
  const id = randomBytes(16).toString("hex");
  for (const [name, size] of [
    [id, i % 4 ? 200_000 : 1_700_000],
    [`${id}-s`, 20_000],
  ]) {
    const b = randomBytes(size);
    b.set([0xff, 0xd8, 0xff, 0xe0]);
    files.set(name, b);
    blobs.push({ id: name, type: "image/jpeg", created_at: T0, n: size, sha256: hash(b) });
  }
}
const photo = (i) => blobs[(i % PHOTOS) * 2].id;
const place = (i) => ({
  name: `Place ${i} – кафе`,
  cat: i % 5 ? "food" : "stay",
  lat: 38.7,
  lng: -9.1,
  by: i % 2 ? "claude" : "Anna",
  about: "a ".repeat(300),
  img: `asset:${photo(i)}`,
  for: ["Anna", ...(i % 3 ? [] : ["Ben"])],
  ...(i % 5 ? {} : { guests: ["Ben"] }),
  ...(i % 7 ? {} : { reels: ["AbC-1"] }),
  tr: { ru: { about: "б ".repeat(200) } },
});
const docs = [
  ["trip", "config", { title: "Old trip", city: "Lisbon", start: "2027-04-10", end: "2027-04-15" }],
  ["trip", "brief", { text: "Book the cruise" }],
  ["i18n", "ru", { name: "Русский", strings: { Add: "Добавить" } }],
  ["meet", "ben", { name: "Ben", by: "Ben", lat: 38.75555, lng: -9, at: 1, until: 2 }],
  ...Array.from({ length: PLACES }, (_, i) => ["places", `place-${i}`, place(i)]),
].map(([col, id, data], i) => ({
  col,
  id,
  data: JSON.stringify(data),
  version: 2,
  updated_at: T0 + i,
  deleted: id === "place-149" ? 1 : 0,
  seq: i + 1,
}));
let n = 0;
const row = (who, action, col, doc_id, changes, data, version = null) => ({
  id: ++n,
  at: T0 + n,
  who,
  action,
  col,
  doc_id,
  name: doc_id,
  changes: JSON.stringify(changes),
  data: data && JSON.stringify(data),
  version,
});
const activity = [row("Anna", "signin", "people", "anna", { device: ["Phone · Lisbon", null] }, null)];
for (const v of [1, 2])
  for (let i = 0; i < PLACES; i++)
    activity.push(
      row(
        i % 2 ? "Claude" : "Anna",
        v === 1 ? "create" : "update",
        "places",
        `place-${i}`,
        v === 1 ? {} : { about: [null, "a"] },
        { ...place(i), ...(v === 1 ? { about: "first" } : {}) },
        v,
      ),
    );
activity.push(row("Anna", "delete", "places", "place-149", {}, place(149), 2));
const person = (id, name, role) => ({
  id,
  name,
  role,
  token_hash: `secret-${id}`,
  max_devices: 2,
  lang: "en",
  created_at: 1,
  revoked_at: null,
});

let host, T;
after(() => {
  closeSockets();
  rmSync(dir, { recursive: true, force: true });
});
before(async () => {
  mkdirSync(path(dir, "blobs"));
  for (const [k, v] of Object.entries({
    docs,
    activity,
    blobs,
    people: [person("anna", "Anna", "owner"), person("ben", "Ben", "editor"), person("bot", "Claude", "claude")],
  }))
    writeFileSync(path(dir, `${k}.json`), JSON.stringify(v));
  for (const [id, b] of files) writeFileSync(path(dir, "blobs", id), b);
  host = await newHost();
  T = await newTrip(host, { name: "New home", owner: "Me" });
});

test("an old trip moves in with the two scripts: converted, sent, counted", async () => {
  const converted = await run("scripts/legacy-export.mjs", dir, zip);
  assert.equal(converted.code, 0, converted.out);
  const { token } = ok(await T.api(T.owner, "POST", "import/token"));
  const epoch = ok(await T.api(T.owner, "GET", "docs")).epoch;
  writeFileSync(tokenFile, token, { mode: 0o600 });

  // the token opens this trip's import and nothing else
  const bearer = { Authorization: `Bearer ${token}` };
  const other = await newTrip(host, { name: "Other" });
  const begin = { key: "a".repeat(64), step: "begin", last: 1, bytes: 1 };
  for (const [m, r] of [
    ["GET", "docs"],
    ["GET", "export"],
    ["POST", "import/token"],
    ["PUT", "doc/places/x"],
    ["GET", "people"],
  ])
    says(await phone().call(m, `/t/${T.id}/api/${r}`, m === "GET" ? undefined : {}, bearer), 401, "unauthorized");
  says(await phone().post(`/t/${other.id}/api/import`, begin, bearer), 401, "unauthorized");
  says(
    await phone().post(`/t/${other.id}/api/import`, begin, {
      Authorization: `Bearer ${other.id}~${token.split("~")[1]}`,
    }),
    401,
    "unauthorized",
  );

  // half of it, as if the script was stopped: the trip takes no edits until the import is finished
  const live = await socket(T.owner, T.id);
  const archive = await openArchive(await openAsBlob(zip));
  let sent = 0;
  const cut = (p, init) => {
    if (++sent > 5) throw Object.assign(new Error("stopped"), { stop: true });
    return fetch(`${BASE}/t/${T.id}/api/${p}`, { ...init, headers: { ...init?.headers, ...bearer } });
  };
  await assert.rejects(importTrip(cut, archive, { wait: async () => {} }));
  says(await T.api(T.owner, "PUT", "doc/places/early", { name: "Early", cat: "food" }), 403, "read_only");
  assert.equal(ok(await T.api(T.owner, "GET", "docs")).epoch, epoch, "the epoch changes last");

  const imported = await run("scripts/import-trip.mjs", BASE, zip, tokenFile);
  assert.equal(imported.code, 0, imported.out);
  assert.doesNotMatch(imported.out, /^NOT/m);
  assert.ok(!imported.out.includes(token));
  for (const word of ["Bearer", "bearer"])
    says(
      await phone().post(`/t/${T.id}/api/import`, begin, { Authorization: `${word} ${token}` }),
      401,
      "unauthorized",
    );
  assert.match(imported.out, new RegExp(`^ok  places: ${PLACES - 1} in the file, ${PLACES - 1} in the trip$`, "m"));
  await live.until((m) => m.type === "epoch");

  const all = ok(await T.api(T.owner, "GET", "docs"));
  const get = (id) => all.docs.find((d) => d.col === "places" && d.id === id)?.data;
  assert.notEqual(all.epoch, epoch);
  assert.deepEqual(
    [all.me.id, all.me.name, all.me.role],
    ["anna", "Anna", "owner"],
    "the importing owner is the old one now, still signed in",
  );
  assert.equal(all.docs.filter((d) => d.col === "places" && !d.deleted).length, PLACES - 1);
  assert.deepEqual(
    [get("place-0").guests, get("place-0").for, get("place-1").by, get("place-0").links[0].kind],
    [["ben"], ["anna", "ben"], "assistant", "reel"],
  );
  assert.ok(!all.docs.some((d) => d.col === "meet" && !d.deleted));
  const found = await photosOf(T);
  const want = new Map(blobs.map((b) => [b.id, b.sha256]));
  assert.equal(found.size, blobs.length);
  for (const [id, h] of found) assert.equal(h, want.get(id), "every photo, byte for byte");
  const { bytes } = ok(await T.api(T.owner, "GET", "stats"));
  assert.ok(bytes > blobs.reduce((s, b) => s + b.n, 0));

  assert.equal(
    ok(await T.api(await reSignedIn(), "GET", "docs")).me.name,
    "Anna",
    "the passkey works under the new id",
  );
});
async function reSignedIn() {
  const p = phone();
  ok(await signIn(p, T.owner.key));
  return p;
}

test("the old trip's database becomes the folder the export reads, and a later change is noticed", async () => {
  const at = (f) => path(dir, "old", f);
  const toml = at("trip.toml");
  const copy = at("backup");
  const text = (v) =>
    v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`;
  mkdirSync(at("state"), { recursive: true });
  writeFileSync(
    toml,
    'name = "old"\ncompatibility_date = "2026-11-01"\n[[d1_databases]]\nbinding = "DB"\ndatabase_name = "old"\ndatabase_id = "00000000-0000-0000-0000-000000000000"\n',
  );
  const small = docs.slice(0, 20);
  const log = activity.slice(0, 200);
  const two = blobs.filter((b) => b.n === 20_000).slice(0, 3);
  const people = [person("anna", "Anna", "owner")];
  const table = (name, list) => [
    `CREATE TABLE ${name} (${Object.keys(list[0]).join(", ")});`,
    ...list.map((r) => `INSERT INTO ${name} VALUES (${Object.values(r).map(text).join(", ")});`),
  ];
  writeFileSync(
    at("seed.sql"),
    [
      ...table("docs", small),
      ...table("activity", log),
      ...table("people", people),
      "CREATE TABLE blobs (id, type, created_at, data);",
      ...two.map(
        (b) =>
          `INSERT INTO blobs VALUES ('${b.id}', '${b.type}', ${b.created_at}, X'${files.get(b.id).toString("hex")}');`,
      ),
    ].join("\n"),
  );
  const d1 = async (...args) => {
    const r = await run(
      "node_modules/wrangler/bin/wrangler.js",
      "d1",
      "execute",
      "old",
      "--local",
      "--persist-to",
      at("state"),
      "-c",
      toml,
      "--yes",
      ...args,
    );
    assert.equal(r.code, 0, r.out);
  };
  await d1("--file", at("seed.sql"));
  process.env.LOCAL = at("state");
  try {
    const made = await run("scripts/legacy-backup.mjs", toml, "old", copy);
    assert.equal(made.code, 0, made.out);
    assert.match(made.out, /The backup is complete/);
    const rows = (f) => JSON.parse(readFileSync(path(copy, `${f}.json`), "utf8"));
    assert.deepEqual([rows("docs"), rows("activity"), rows("people")], [small, log, people]);
    assert.deepEqual(
      rows("blobs"),
      [...two].sort((a, b) => (a.id < b.id ? -1 : 1)),
    );
    for (const b of two) assert.equal(hash(readFileSync(path(copy, "blobs", b.id))), b.sha256);
    assert.equal((await run("scripts/legacy-backup.mjs", toml, "old", copy)).code, 1, "never over a backup");
    // a sign-in is no change; an edit is
    await d1(
      "--command",
      "INSERT INTO activity (id, at, who, action, col, doc_id, changes) VALUES (9000, 1, 'Anna', 'signin', 'people', 'anna', '{}')",
    );
    assert.equal((await run("scripts/legacy-backup.mjs", toml, "old", copy, "--check")).code, 0);
    await d1("--command", "UPDATE docs SET version = version + 1, seq = 9001 WHERE id = 'place-1'");
    const later = await run("scripts/legacy-backup.mjs", toml, "old", copy, "--check");
    assert.equal(later.code, 2);
    assert.match(later.out, /^NOT versions/m);
  } finally {
    delete process.env.LOCAL;
  }
});

test("every version of every place can be put back", async () => {
  const people = ok(await T.api(T.owner, "GET", "people"));
  const ben = people.find((p) => p.name === "Ben");
  assert.deepEqual(
    [ben.id, ben.role, ben.devices, ben.invite],
    ["ben", "editor", [], null],
    "the others need an invitation",
  );
  let before;
  const rows = [];
  for (;;) {
    const page = ok(await T.api(T.owner, "GET", `activity?imports=1&limit=200${before ? `&before=${before}` : ""}`));
    if (!page.length) break;
    rows.push(...page);
    before = page.at(-1).id;
  }
  const old = rows.filter((r) => r.col === "places" && r.restorable && r.id <= activity.length);
  assert.ok(old.length >= PLACES * 2, `${old.length} versions`);
  // the first version of each: 150 writes, below the limit of a device for a minute
  for (const r of old.filter((x) => x.action === "create"))
    ok(await T.api(T.owner, "POST", "restore", { entry: r.id }));
  const now = (await docsOf(T)).filter((d) => d.col === "places");
  assert.equal(now.length, PLACES, "the deleted one too");
  assert.ok(now.every((d) => d.data.about === "first"));
});

test("an import refuses a trip that has places, whoever asks", async () => {
  const archive = await openArchive(await openAsBlob(zip));
  const state = async () => JSON.stringify([await docsOf(T), ok(await T.api(T.owner, "GET", "stats")).bytes]);
  const before = await state();
  says(await T.api(T.owner, "POST", "import/token"), 409, "exists");
  says(
    await T.api(T.owner, "POST", "import", { key: "b".repeat(64), step: "begin", last: 1, bytes: 1 }),
    409,
    "exists",
  );
  for (const step of ["docs", "history", "finish"])
    says(
      await T.api(T.owner, "POST", "import", {
        key: archive.key,
        step,
        docs: archive.docs.slice(0, 1),
        rows: [],
        people: [],
        media: [],
        history: 0,
      }),
      step === "finish" ? 200 : 400,
      step === "finish" ? undefined : "invalid_argument",
    ); // a finished one only repeats its answer
  const again = await run("scripts/import-trip.mjs", BASE, zip, tokenFile);
  assert.match(again.out, /already imported into this trip.*Nothing was sent/);
  assert.equal(again.code, 0, again.out);
  assert.equal(await state(), before);

  const full = await newTrip(host, { name: "Has a place" });
  ok(await full.api(full.owner, "PUT", "doc/places/mine", { name: "Mine", cat: "food" }));
  await assert.rejects(importTrip(asOwner(full), archive, { wait: async () => {} }), (e) => e.code === "exists");
  assert.deepEqual(
    (await docsOf(full)).filter((d) => d.col === "places").map((d) => d.id),
    ["mine"],
  );
});

test("a trip exported here comes back the same in another one", async () => {
  ageChecks(6 * 60_000);
  await assert.rejects(exportTrip(asOwner(T)), (e) => e.code === "passkey_needed");
  ok(await confirm(T.owner, `/t/${T.id}/api`, T.owner.key));
  ok(await confirm(host, "/api/host", host.key));
  const archive = await openArchive(await exportTrip(asOwner(T)));
  const copy = await newTrip(host, { name: "Copy" });
  // nobody comes in as "host", which is how the site's own host acts in a trip; nor does a line of the history say it was them
  const step = (body) => copy.api(copy.owner, "POST", "import", { key: "f".repeat(64), ...body });
  ok(await step({ step: "begin", last: 1, bytes: 0 }));
  const row = {
    id: 1,
    at: T0,
    who_id: "host",
    who: "host",
    action: "delete",
    col: "places",
    doc_id: "x",
    changes: {},
    data: null,
  };
  ok(await step({ step: "history", rows: [row] }));
  const people = [{ id: "host", name: "Anna", role: "owner" }];
  says(await step({ step: "finish", people, docs: [], media: [], history: 1 }), 400, "invalid_argument");
  const rows = ok(await copy.api(copy.owner, "GET", "activity"));
  assert.ok(rows.some((e) => e.id === 1) && !rows.some((e) => e.id === 1 && e.who_id));
  ok(await step({ step: "cancel" }));
  await importTrip(asOwner(copy), archive);
  const plain = (list) =>
    list
      .map(({ col, id, version, data }) => ({ col, id, version, data }))
      .sort((a, b) => (a.col + a.id < b.col + b.id ? -1 : 1));
  assert.deepEqual(plain(await docsOf(copy)), plain(await docsOf(T)));
  assert.deepEqual([...(await photosOf(copy))].sort(), [...(await photosOf(T))].sort());
});

test("a place that an import brought is not that of the editor who once had one with its id", async () => {
  const archive = await openArchive(await openAsBlob(zip));
  const { id } = archive.docs.find((d) => d.col === "places" && d.data && !d.deleted);
  const t = await newTrip(host, { name: "Emptied" });
  const editor = await addPerson(t, "Eda", "editor");
  ok(await t.api(editor, "PUT", `doc/places/${id}`, { name: "Eda's", cat: "food" }));
  ok(await t.api(editor, "DELETE", `doc/places/${id}`));
  await importTrip(asOwner(t), archive);
  says(await t.api(editor, "DELETE", `doc/places/${id}`), 403, "owner_only");
  assert.ok((await docsOf(t)).some((d) => d.col === "places" && d.id === id));
});
