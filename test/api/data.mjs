// The data routes (docs, doc, activity, restore, media, meet, admin) on the real store. Invented trip and people.
//   node test/api/data.mjs                 here, on node:sqlite
//   PORT=8824 node test/api/data.mjs       the same tests in a real Durable Object (wrangler dev, on this computer)
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { unpack } from "../../lib/archive.ts";
import { LIMITS } from "../../lib/schema.ts";

const DAY = 86_400_000;
const PORT = process.env.PORT;
/** @type {(req: Request) => Promise<Response>} */ let ask;
if (PORT) {
  const dir = mkdtempSync(join(tmpdir(), "tm-data-"));
  const root = join(import.meta.dirname, "../..");
  writeFileSync(
    join(dir, "wrangler.json"),
    JSON.stringify({
      name: "tripopotamus-data-test",
      main: join(import.meta.dirname, "data-harness.mjs"),
      compatibility_date: "2026-02-24",
      durable_objects: { bindings: [{ name: "TRIP", class_name: "Trip" }] },
      migrations: [{ tag: "v1", new_sqlite_classes: ["Trip"] }],
    }),
  );
  const child = spawn(
    process.execPath,
    [
      join(root, "node_modules/wrangler/bin/wrangler.js"),
      "dev",
      "--local",
      "--port",
      PORT,
      "--inspector-port",
      "0",
      "--persist-to",
      join(dir, "state"),
      "-c",
      join(dir, "wrangler.json"),
    ],
    {
      cwd: dir,
      env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let log = "";
  for (const s of [child.stdout, child.stderr])
    s.on("data", (d) => {
      log += d;
    });
  after(async () => {
    child.kill("SIGTERM");
    await new Promise((r) => (child.exitCode === null ? child.once("exit", r) : r(null)));
    rmSync(dir, { recursive: true, force: true });
  });
  ask = (req) => fetch(req);
  for (let i = 0; ; i++) {
    if (child.exitCode !== null || i > 120) throw new Error(`wrangler dev did not start:\n${log}`);
    if (log.includes("Ready on") && (await fetch(`http://127.0.0.1:${PORT}/test/seen`).catch(() => null))?.ok) break;
    await new Promise((r) => setTimeout(r, 500));
  }
} else {
  const { open } = await import("./data-harness.mjs");
  const { sqliteDb } = await import("../../worker/trip/db.ts");
  ask = open(sqliteDb(new DatabaseSync(":memory:")));
}

/* ---------- helpers ---------- */
const BASE = `http://127.0.0.1:${PORT || 1}`;
const inner = async (path, body) =>
  (await ask(new Request(`${BASE}/test/${path}`, { method: "POST", body: JSON.stringify(body || {}) }))).json();
const sql = (text, ...args) => inner("sql", { sql: text, args });
const purge = (what, now) => inner("purge", { what, now });
/** What was broadcast, and which outside addresses were asked, since the last look. */
const seen = () => inner("seen");
const T0 = Date.now();
const actor = (id, name, role, more = {}) => ({ id, name, role, ...more });
const anna = actor("p-anna", "Anna", "owner", { sessionId: "s-anna", passkeyAt: T0 });
const ben = actor("p-ben", "Ben", "editor", { sessionId: "s-ben" });
const cem = actor("p-cem", "Cem", "member", { sessionId: "s-cem" });
const vic = actor("p-vic", "Vic", "viewer", { sessionId: "s-vic" });
const bot = actor("p-bot", "Claude", "assistant");
for (const [i, p] of [anna, ben, cem, vic, bot].entries()) {
  await sql(
    "INSERT INTO people (id, name, role, lang, created_at) VALUES (?, ?, ?, ?, ?)",
    p.id,
    p.name,
    p.role,
    p === cem ? "ru" : "en",
    i + 1,
  );
  if (p.sessionId)
    await sql(
      "INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen, passkey_at) VALUES (?, ?, ?, 'Phone', 1, ?, ?)",
      p.sessionId,
      `hash-${p.id}`,
      p.id,
      T0,
      p.passkeyAt ?? null,
    );
}
await sql("INSERT INTO people (id, name, role, created_at, revoked_at) VALUES ('p-old', 'Dora', 'member', 9, 10)");

/** call(who, "PATCH doc/places/cafe", body, {headers, now}) → the Response */
const call = (who, what, body, { headers = {}, now } = {}) => {
  const [method, path] = what.split(" ");
  const raw = body instanceof FormData || typeof body === "string" || body instanceof ReadableStream;
  return ask(
    new Request(
      `${BASE}/api/${path}`,
      /** @type {any} */ ({
        method,
        body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
        duplex: "half",
        headers: {
          "x-test-actor": JSON.stringify(who),
          ...(now ? { "x-test-now": String(now) } : {}),
          ...headers,
        },
      }),
    ),
  );
};
const good = async (...a) => {
  const r = await call(...a);
  const b = await r.json();
  assert.equal(r.status, 200, JSON.stringify(b));
  return b;
};
const refused = async (status, error, ...a) => {
  const r = await call(...a);
  const b = await r.json();
  assert.deepEqual([r.status, b.error], [status, error], JSON.stringify(b));
  return b;
};
const docsOf = async (who, query = "", more) => {
  const r = await good(who, `GET docs${query}`, undefined, more);
  return { ...r, get: (path) => r.docs.find((d) => `${d.col}/${d.id}` === path) };
};
const COUNTED = `(SELECT COALESCE(SUM(LENGTH(CAST(data AS BLOB))), 0) FROM docs)
  + (SELECT COALESCE(SUM(LENGTH(CAST(changes AS BLOB)) + COALESCE(LENGTH(CAST(data AS BLOB)), 0)), 0) FROM activity) + (SELECT COALESCE(SUM(size), 0) FROM blobs)`;
const bytesAreRight = async () => {
  const [{ v }] = await sql("SELECT v FROM meta WHERE k = 'bytes'");
  const [{ n }] = await sql(`SELECT ${COUNTED} AS n`);
  assert.equal(Number(v), n, "the byte count is right");
};
/** After a test changed tables by hand. */
const recount = () => sql(`UPDATE meta SET v = CAST(${COUNTED} AS TEXT) WHERE k = 'bytes'`);
const JPEG = (n, fill = 7) => {
  const b = new Uint8Array(n).fill(fill);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return b;
};
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 1, 2, 3]);
const form = (full, small, type = "image/jpeg") => {
  const f = new FormData();
  if (full) f.set("full", new File([full], "a", { type }));
  if (small) f.set("small", new File([small], "b", { type }));
  return f;
};
const upload = async (who = anna, full = JPEG(3000), small = JPEG(300), more = {}) =>
  (await good(who, "POST upload", form(full, small), more)).id;
const cafe = { name: "Cafe Exemplo", cat: "food", lat: 38.71, lng: -9.13 };

/* ---------- documents ---------- */
test("a place is created, changed and deleted, each told once to the open apps", async () => {
  await seen();
  const c = await good(
    ben,
    "PUT doc/places/cafe",
    { ...cafe, notes: "Try the tart" },
    { headers: { "if-none-match": "*" } },
  );
  assert.deepEqual([c.action, c.version], ["create", 1]);
  const { current } = await refused(409, "exists", ben, "PUT doc/places/cafe", cafe, {
    headers: { "if-none-match": "*" },
  });
  assert.equal(current.data.notes, "Try the tart");
  const op = { headers: { "x-op-id": "op-12345678" } };
  assert.equal((await good(cem, "PATCH doc/places/cafe", { done: true }, op)).version, 2);
  const again = await good(cem, "PATCH doc/places/cafe", { done: true }, op);
  assert.deepEqual([again.version, again.replayed], [2, true]);
  assert.equal((await good(cem, "PATCH doc/places/cafe", { done: true })).action, "none");
  await good(anna, "DELETE doc/places/cafe");
  const { sent } = await seen();
  assert.deepEqual(
    sent.map((m) => [m.type, m.action, m.version, m.deleted, m.byId]),
    [
      ["doc", "create", 1, false, "p-ben"],
      ["doc", "update", 2, false, "p-cem"],
      ["doc", "delete", 3, true, "p-anna"],
    ],
  );
  await refused(404, "not_found", ben, "PATCH doc/places/cafe", { done: false });
  await bytesAreRight();
});

test("roles, wrong paths, headers and bodies are refused", async () => {
  await refused(403, "read_only", vic, "PUT doc/places/x", cafe);
  await refused(403, "read_only", cem, "PATCH doc/places/x", { name: "X" });
  await refused(403, "owner_only", ben, "PATCH doc/trip/config", { title: "Mine" });
  await refused(403, "owner_only", ben, "PUT doc/places/cafe", cafe); // Anna deleted it
  await refused(400, "bad_path", anna, "PUT doc/meet/p-anna", { lat: 1, lng: 1, until: 9 });
  await refused(400, "bad_path", anna, "PUT doc/i18n/ru", { name: "Русский" });
  await refused(400, "bad_path", anna, "PUT doc/people/x", {});
  await refused(400, "invalid_argument", anna, "PATCH doc/places/x", {}, { headers: { "x-op-id": "short" } });
  await refused(400, "invalid_argument", anna, "PATCH doc/places/x", {}, { headers: { "x-base-version": "-1" } });
  for (const body of ["", "[1]", "{", "null"]) await refused(400, "invalid_argument", anna, "PUT doc/places/x", body);
  await refused(400, "invalid_field", anna, "PUT doc/places/x", { ...cafe, fav: true });
  await refused(413, "too_large", anna, "PUT doc/places/x", `{"name":"${"x".repeat(LIMITS.requestBytes)}"}`);
  const endless = new ReadableStream({
    pull(c) {
      c.enqueue(new Uint8Array(65_536).fill(120));
    },
    cancel() {},
  });
  if (!PORT) await refused(413, "too_large", anna, "PUT doc/places/x", endless); // no length header: read only as far as allowed
  assert.equal((await sql("SELECT COUNT(*) n FROM docs WHERE id = 'x'"))[0].n, 0);
});

test("two people changing the same notes: the second hears of it; another field never blocks", async () => {
  await good(anna, "PUT doc/places/bar", { ...cafe, name: "Bar", notes: "one" });
  await good(ben, "PATCH doc/places/bar", { done: true });
  assert.equal(
    (await good(ben, "PATCH doc/places/bar", { notes: "two" }, { headers: { "x-base-version": "1" } })).version,
    3,
  );
  const { current } = await refused(
    409,
    "conflict",
    cem,
    "PATCH doc/places/bar",
    { notes: "three" },
    { headers: { "x-base-version": "2" } },
  );
  assert.deepEqual([current.version, current.data.notes], [3, "two"]);
});

test("comments: whose, when, and what may be in them", async () => {
  const at = Date.now() - 60_000;
  const first = await good(ben, "PUT doc/comments/bar.p-ben.a1", { text: "Is there a lift?", at });
  assert.deepEqual(first.data, { text: "Is there a lift?", at }, "written offline: the time it was written stays");
  const late = await good(ben, "PUT doc/comments/bar.p-ben.a2", {
    text: "Later",
    at: Date.now() + 9e9,
  });
  assert.ok(late.data.at <= Date.now(), "nobody writes in the future");
  const again = await good(ben, "PUT doc/comments/bar.p-ben.a1", {
    text: "Is there a ramp?",
    at: 5,
  });
  assert.equal(again.data.at, at, "a change of the words doesn't change when it was said");
  for (const text of ["", "  ", "x".repeat(1001)])
    await refused(400, "invalid_field", ben, "PUT doc/comments/bar.p-ben.a3", { text });
  await refused(400, "bad_path", ben, "PUT doc/comments/bar.p-ben", { text: "no key" });
  const seen = (await docsOf(cem)).docs.filter((d) => d.col === "comments" && !d.deleted);
  assert.deepEqual(seen.map((d) => d.id).sort(), ["bar.p-ben.a1", "bar.p-ben.a2"]);
  for (const key of ["a1", "a2"]) await good(ben, `DELETE doc/comments/bar.p-ben.${key}`);
});

test("who set the star and the tick is noted, and nobody can say it was another", async () => {
  await good(ben, "PATCH doc/places/bar", { done: true, doneBy: "p-cem" });
  const bar = async () => (await docsOf(ben)).docs.find((d) => d.col === "places" && d.id === "bar").data;
  assert.equal((await bar()).doneBy, "p-ben");
  await good(anna, "PATCH doc/places/bar", { about: "Changed by another" });
  assert.equal((await bar()).doneBy, "p-ben", "it stays theirs");
  await good(ben, "PATCH doc/places/bar", { done: null });
  assert.equal((await bar()).doneBy, undefined);
});

test("docs: everything, then only what changed; another epoch starts over", async () => {
  await good(ben, "PUT doc/marks/bar.p-ben", { want: true });
  await refused(403, "read_only", ben, "PUT doc/marks/bar.p-cem", { want: true });
  const all = await docsOf(vic);
  assert.deepEqual(all.me, { id: "p-vic", name: "Vic", role: "viewer" });
  assert.deepEqual(
    all.roster.map((p) => p.name),
    ["Anna", "Ben", "Cem", "Vic"],
    "no assistants, nobody who left",
  );
  assert.deepEqual(
    [all.status, all.lang, all.get("places/cafe").deleted, all.get("places/cafe").data],
    ["active", "en", true, null],
  );
  assert.equal(all.seq, Math.max(...all.docs.map((d) => d.seq)));
  await good(ben, "PATCH doc/places/bar", { must: true });
  const next = await docsOf(vic, `?since=${all.seq}&epoch=${all.epoch}`);
  assert.deepEqual(
    next.docs.map((d) => [d.id, d.seq]),
    [["bar", all.seq + 1]],
  );
  assert.equal((await docsOf(vic, `?since=${next.seq}&epoch=${all.epoch}`)).docs.length, 0);
  for (const q of [
    `?since=${next.seq}`,
    `?since=${next.seq}&epoch=other`,
    `?since=1e999&epoch=${all.epoch}`,
    `?since=-5&epoch=${all.epoch}`,
  ])
    assert.equal((await docsOf(vic, q)).docs.length, all.docs.length, q);
  const waiting = await docsOf({ ...anna, role: "viewer", sessionId: "s-anna2" });
  assert.equal(waiting.me.role, "viewer");
});

test("languages: a phone gets its own whole, the others by name", async () => {
  await refused(400, "invalid_argument", anna, "POST admin/strings", {
    lang: "ru",
    strings: { Save: "Сохранить" },
  });
  await refused(400, "invalid_argument", anna, "POST admin/strings", {
    lang: "en",
    name: "English",
  });
  await refused(403, "owner_only", ben, "POST admin/strings", { lang: "ru", name: "Русский" });
  await refused(403, "owner_only", ben, "GET admin/strings?lang=ru");
  await good(anna, "POST admin/strings", {
    lang: "ru",
    name: "Русский",
    strings: { Save: "Сохранить", Cancel: "Отмена" },
  });
  await good(anna, "POST admin/strings", {
    lang: "sk",
    name: "Slovenčina",
    strings: { Save: "Uložiť" },
  });
  await good(anna, "POST admin/strings", { lang: "ru", strings: { Cancel: "", Add: "Добавить" } });
  assert.deepEqual(await good(anna, "GET admin/strings?lang=ru"), {
    lang: "ru",
    name: "Русский",
    strings: { Save: "Сохранить", Add: "Добавить" },
  });
  assert.deepEqual(await good(anna, "GET admin/strings?lang=de"), {
    lang: "de",
    name: null,
    strings: {},
  });
  await good(ben, "PATCH doc/places/bar", { tr: { ru: { name: "Бар" }, sk: { name: "Bar SK" } } });
  const sk = await docsOf(cem, "?lang=sk"); // Cem's own language is Russian
  assert.equal(sk.lang, "ru");
  assert.ok(sk.get("i18n/ru").data.strings && sk.get("i18n/sk").data.strings);
  assert.deepEqual(sk.get("places/bar").data.tr, { sk: { name: "Bar SK" } });
  const en = await docsOf(vic, "?lang=en");
  assert.deepEqual(en.get("i18n/ru").data, { name: "Русский" });
  assert.equal(en.get("places/bar").data.tr, undefined);
});

/* ---------- history ---------- */
test("history: pages, filters, and access rows for the owner only", async () => {
  await sql(
    "INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (?, 'p-cem', 'Cem', 'signin', 'people', 'p-cem', 'Cem', '{\"device\":[null,\"Phone\"]}')",
    T0,
  );
  await recount();
  const mine = await good(anna, "GET activity?limit=500");
  const theirs = await good(ben, "GET activity?limit=500");
  assert.equal(mine.length, theirs.length + 1);
  assert.ok(
    !JSON.stringify(theirs).includes("signin") &&
      !JSON.stringify(await good(ben, "GET activity?q=cem&who=p-cem&doc=p-cem")).includes("signin"),
  );
  assert.deepEqual(
    (await good(anna, "GET activity?kind=access")).map((r) => r.action),
    ["signin"],
  );
  await refused(403, "owner_only", ben, "GET activity?kind=access");
  await refused(400, "invalid_argument", anna, "GET activity?kind=other");
  const first = await good(vic, "GET activity?limit=2");
  const then = await good(vic, `GET activity?limit=2&before=${first[1].id}`);
  assert.deepEqual(
    [...first, ...then].map((r) => r.id),
    theirs.slice(0, 4).map((r) => r.id),
  );
  assert.deepEqual(
    (await good(vic, "GET activity?kind=deleted")).map((r) => r.doc_id),
    ["cafe"],
  );
  assert.ok((await good(vic, "GET activity?q=EXEMPLO")).every((r) => r.doc_id === "cafe"));
  assert.equal(
    (
      await good(
        vic,
        `GET activity?q=${encodeURIComponent("Очень длинный запрос на русском языке, больше пятидесяти байт")}`,
      )
    ).length,
    0,
  );
});

test("restore: an edit, a delete (owner only), and a place in its old shape", async () => {
  const of = async (id) => good(anna, `GET activity?doc=${id}`);
  const made = (await of("bar")).at(-1);
  assert.equal((await good(ben, "POST restore", { entry: made.id })).data.notes, "one");
  const gone = (await of("cafe")).find((r) => r.action === "delete");
  await refused(403, "owner_only", ben, "POST restore", { entry: gone.id });
  await seen();
  assert.equal((await good(anna, "POST restore", { entry: gone.id })).data.name, "Cafe Exemplo");
  assert.deepEqual(
    (await seen()).sent.map((m) => [m.col, m.id, m.action]),
    [["places", "cafe", "restore"]],
  );
  const old = {
    ...cafe,
    name: "Old",
    id: "old",
    _check: "x",
    fav: ["Ann"],
    sugg: true,
    approx: true,
    by: "claude",
    reels: ["Cabc"],
    rating: "4.5",
    imgs: ["asset:bad"],
    tr: { ru: { name: "Старое", fav: "x" } },
    sources: [{ title: "A", url: "https://a.example" }, "junk"],
  };
  await sql(
    "INSERT INTO activity (id, at, who, action, col, doc_id, name, changes, version, data) VALUES (9000, 5, 'Ann', 'update', 'places', 'old', 'Old', '{}', 3, ?)",
    JSON.stringify(old),
  );
  await recount();
  const { updatedAt, updatedBy, ...back } = (await good(ben, "POST restore", { entry: 9000 })).data;
  assert.deepEqual(back, {
    ...cafe,
    name: "Old",
    by: "assistant",
    reels: ["Cabc"],
    imgs: [],
    tr: { ru: { name: "Старое" } },
    sources: [{ title: "A", url: "https://a.example" }],
  });
  assert.equal(updatedBy, "Ben");
  await refused(404, "not_found", anna, "POST restore", { entry: 123456 });
  await refused(400, "invalid_argument", anna, "POST restore", { entry: "9000" });
});

/* ---------- meet pins ---------- */
test("a meet pin: one each, never in the history, gone when it ends", async () => {
  await refused(403, "read_only", vic, "POST meet", { lat: 38.123456, lng: -9.1 });
  await refused(403, "read_only", bot, "POST meet", { lat: 38.123456, lng: -9.1 });
  await refused(400, "invalid_argument", cem, "POST meet", { lat: 91, lng: 0 });
  await refused(400, "invalid_argument", cem, "POST meet", { lat: "38", lng: 0 });
  await good(
    cem,
    "POST meet",
    { lat: 38.12345678, lng: -9.87654321, note: `  By the fountain ${"x".repeat(100)}`, hours: 2 },
    { now: T0 },
  );
  const pin = (await docsOf(vic, "", { now: T0 })).get("meet/p-cem");
  assert.deepEqual(
    [pin.data.lat, pin.data.lng, pin.data.until, pin.data.note.length],
    [38.123457, -9.876543, T0 + 2 * 3_600_000, 80],
  );
  await good(cem, "POST meet", { lat: 38.123457, lng: -9.876543, hours: 99 }, { now: T0 });
  assert.equal((await docsOf(vic, "", { now: T0 })).docs.filter((d) => d.col === "meet").length, 1);
  await refused(403, "read_only", ben, "DELETE meet?id=p-cem");
  const secret = async () => JSON.stringify(await sql("SELECT changes, data, name FROM activity WHERE col = 'meet'"));
  assert.ok(!/38\.|9\.87|fountain/.test(await secret()), "no place and no note in the history");

  const late = T0 + 4 * 3_600_000;
  const hidden = (await docsOf(vic, "", { now: late })).get("meet/p-cem");
  assert.deepEqual([hidden.deleted, hidden.data], [true, null], "an ended pin is not sent");
  const before = await docsOf(vic);
  await purge("meet", T0 + 1000);
  assert.equal((await docsOf(vic)).seq, before.seq, "a pin that still runs stays");
  await purge("meet", late);
  assert.deepEqual(await sql("SELECT data, deleted FROM docs WHERE col = 'meet'"), [{ data: null, deleted: 1 }]);
  assert.deepEqual(
    (await docsOf(vic, `?since=${before.seq}&epoch=${before.epoch}`)).docs.map((d) => [d.col, d.deleted]),
    [["meet", true]],
    "phones hear of it",
  );
  assert.equal((await docsOf(vic)).seq, before.seq + 1, "the wiped pin took a seq, and it is saved");
  assert.equal(
    (await good(ben, "PATCH doc/places/bar", { must: false })).seq,
    before.seq + 2,
    "so the next change gets one of its own, and phones hear of that too",
  );
  await bytesAreRight();

  await good(ben, "POST meet", { lat: 38.5, lng: -9.5 });
  await good(anna, "DELETE meet?id=p-ben");
  assert.deepEqual(
    await sql("SELECT data, deleted FROM docs WHERE id = 'p-ben'"),
    [{ data: null, deleted: 1 }],
    "a removed pin keeps nothing",
  );
  assert.equal((await good(ben, "DELETE meet")).action, "none");
  assert.ok(!/38\.|9\.5/.test(await secret()));
  await bytesAreRight();
});

/* ---------- photos ---------- */
test("photos: who may add them, what counts as one, and how they come back", async () => {
  await refused(403, "read_only", cem, "POST upload", form(JPEG(100)));
  await refused(403, "read_only", vic, "POST upload", form(JPEG(100)));
  const page = new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>");
  await refused(400, "invalid_argument", anna, "POST upload", form(page)); // it says image/jpeg
  await refused(400, "invalid_argument", anna, "POST upload", form(JPEG(100), page));
  await refused(400, "invalid_argument", anna, "POST upload", form(null, JPEG(100)));
  await refused(400, "invalid_argument", anna, "POST upload", { full: "x" });
  await refused(413, "too_large", anna, "POST upload", form(JPEG(LIMITS.photoBytes + 1)));
  await refused(413, "too_large", anna, "POST upload", form(JPEG(100), JPEG(LIMITS.thumbBytes + 1)));
  assert.equal((await sql("SELECT COUNT(*) n FROM blobs"))[0].n, 0);
  const before = (await docsOf(vic)).seq;
  const id = await upload(ben, PNG, JPEG(300));
  const alone = await upload(bot, JPEG(500, 9), null);
  assert.equal((await docsOf(vic)).seq, before, "an upload makes no phone pull");
  const full = await call(vic, `GET blob/${id}`);
  assert.deepEqual(
    [full.status, full.headers.get("content-type"), full.headers.get("x-content-type-options")],
    [200, "image/png", "nosniff"],
    "by its bytes, not by what it was called",
  );
  assert.match(
    full.headers.get("cache-control"),
    /private.*no-store/,
    "the browser's own copy would outlive the sign-in",
  );
  assert.deepEqual(new Uint8Array(await full.arrayBuffer()), PNG);
  assert.equal((await (await call(vic, `GET blob/${id}-s`)).arrayBuffer()).byteLength, 300);
  assert.equal((await (await call(vic, `GET blob/${alone}-s`)).arrayBuffer()).byteLength, 500);
  await refused(404, "not_found", vic, `GET blob/${"0".repeat(32)}`);
  await refused(404, "not_found", vic, "GET blob/..%2Fx");
  await bytesAreRight();

  await good(anna, "PATCH doc/places/bar", {
    img: `asset:${id}`,
    imgs: [`asset:${alone}`, `asset:${"0".repeat(32)}`],
  });
  assert.deepEqual((await good(vic, "GET media")).media, [
    { id: `${id}-s`, size: 300 },
    { id: alone, size: 500 },
    { id, size: PNG.length },
  ]);
});

test("a pack holds many photos, stops at about 4 MB, and says what is missing", async () => {
  const big = [];
  for (let i = 0; i < 4; i++) big.push(await upload(anna, JPEG(1_500_000, i + 1), JPEG(100, i + 1)));
  const none = "0".repeat(32);
  const got = async (ids) => {
    const r = await call(vic, "POST pack", { ids });
    assert.equal(r.status, 200);
    return unpack(await r.arrayBuffer());
  };
  const first = await got([none, ...big, big[0]]);
  assert.deepEqual(
    first.map((i) => [i.head.id, i.head.missing, i.bytes.byteLength]),
    [
      [none, true, 0],
      [big[0], undefined, 1_500_000],
      [big[1], undefined, 1_500_000],
    ],
  );
  assert.ok(first[2].bytes.subarray(4).every((b) => b === 2));
  assert.deepEqual(
    (await got(big.slice(2))).map((i) => i.head.id),
    big.slice(2),
  );
  assert.equal((await got(Array.from({ length: 200 }, (_, i) => big[i % 4] + "-s"))).length, 4);
  const only = await upload(anna, JPEG(900, 9), null);
  assert.deepEqual(
    (await got([`${only}-s`, only, `${big[0]}-s`])).map((i) => [i.head.id, i.head.whole, i.bytes.byteLength]),
    [
      [`${only}-s`, true, 900],
      [only, undefined, 900],
      [`${big[0]}-s`, undefined, 100],
    ],
    "without a small version it is the photo itself, and says so",
  );
  for (const ids of [[], "x", ["x"], [1], Array(201).fill(none)])
    await refused(400, "invalid_argument", vic, "POST pack", { ids });
});

test("a full trip refuses photos and keeps nothing of them", async () => {
  const [{ v }] = await sql("SELECT v FROM meta WHERE k = 'bytes'");
  const counts = () => sql("SELECT (SELECT COUNT(*) FROM blobs) b, (SELECT COUNT(*) FROM activity) a");
  await sql("UPDATE meta SET v = ? WHERE k = 'bytes'", String(LIMITS.tripBytes - 1000));
  const before = await counts();
  await refused(507, "quota", anna, "POST upload", form(JPEG(900), JPEG(200)));
  assert.deepEqual(await counts(), before);
  await sql("UPDATE meta SET v = ? WHERE k = 'bytes'", v);
  await bytesAreRight();
});

test("nothing is added while a trip is archived or being imported", async () => {
  for (const [on, off] of [
    ["UPDATE meta SET v = 'archived' WHERE k = 'status'", "UPDATE meta SET v = 'active' WHERE k = 'status'"],
    ["INSERT INTO meta (k, v) VALUES ('importing', '{}')", "DELETE FROM meta WHERE k = 'importing'"],
  ]) {
    await sql(on);
    await refused(403, "read_only", anna, "POST upload", form(JPEG(100)));
    await refused(403, "read_only", anna, "PATCH doc/places/bar", { must: false });
    await refused(403, "read_only", anna, "POST meet", { lat: 1, lng: 1 });
    await refused(403, "read_only", anna, "POST admin/strings", {
      lang: "ru",
      strings: { Save: "x" },
    });
    assert.ok((await docsOf(vic)).docs.length);
    await sql(off);
  }
});

test("photos nobody uses go after 30 days, when no waiting edit can name them; used ones, and those an old version or a deleted place shows, stay", async () => {
  await sql("DELETE FROM activity WHERE col = 'blobs'"); // the rows of the uploads are not a use either way
  await sql("DELETE FROM blobs");
  await recount();
  const used = await upload();
  const replaced = await upload();
  const deleted = await upload();
  const named = await upload();
  const unused = await upload();
  const alone = await upload(anna, JPEG(50), null);
  await good(anna, "PATCH doc/places/bar", { img: `asset:${replaced}` });
  await good(anna, "PATCH doc/places/bar", { img: `asset:${used}`, imgs: null });
  await good(anna, "PUT doc/places/gone", { ...cafe, imgs: [`asset:${deleted}`] });
  await good(anna, "DELETE doc/places/gone");
  await sql(
    "INSERT INTO activity (at, who, action, col, doc_id, name, changes) VALUES (5, 'Ann', 'update', 'places', 'bar', 'Bar', ?)",
    JSON.stringify({ img: [`asset:${named}`, null] }),
  );
  await recount();
  const kept = async () => (await sql("SELECT id FROM blobs")).map((b) => b.id).sort();
  await purge("uploads", Date.now() + LIMITS.opDays * DAY - 60_000);
  assert.equal((await kept()).length, 11, "not while an edit that names them may still wait on a phone");
  await sql("INSERT INTO meta (k, v) VALUES ('importing', '{}')");
  await purge("uploads", Date.now() + (LIMITS.opDays + 1) * DAY);
  assert.equal((await kept()).length, 11, "not during an import");
  await sql("DELETE FROM meta WHERE k = 'importing'");
  await purge("uploads", Date.now() + (LIMITS.opDays + 1) * DAY);
  assert.deepEqual(
    await kept(),
    [used, replaced, deleted, named].flatMap((id) => [id, `${id}-s`]).sort(),
    `${unused} and ${alone} are gone`,
  );
  await bytesAreRight();
  await purge("uploads", Date.now() + (LIMITS.opDays + 1) * DAY);
  await bytesAreRight();
});

/* ---------- a request held open ---------- */
/** Send a body halfway, let something happen, send the rest. → the Response */
async function held(who, what, body, meanwhile, headers = {}) {
  const bytes = new Uint8Array(typeof body === "string" ? new TextEncoder().encode(body) : body);
  const half = bytes.length >> 1;
  /** @type {ReadableStreamDefaultController} */ let out;
  const stream = new ReadableStream({
    start(c) {
      out = c;
      c.enqueue(bytes.slice(0, half));
    },
  });
  const answer = call(who, what, stream, { headers });
  await new Promise((r) => setTimeout(r, PORT ? 200 : 10)); // the route is reading now
  await meanwhile();
  out.enqueue(bytes.slice(half));
  out.close();
  const r = await answer;
  return [r.status, (await r.json().catch(() => ({}))).error];
}

test("someone removed, signed out or given a lower role can't finish a request that was held open", async () => {
  const eva = actor("p-eva", "Eva", "editor", { sessionId: "s-eva" });
  const olga = actor("p-olga", "Olga", "owner", { sessionId: "s-olga", passkeyAt: T0 });
  const session = (p) =>
    sql(
      "INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen, passkey_at) VALUES (?, ?, ?, 'Phone', 1, ?, ?)",
      p.sessionId,
      `hash-${p.id}`,
      p.id,
      T0,
      p.passkeyAt ?? null,
    );
  const enter = async (p) => {
    await sql("DELETE FROM sessions WHERE person_id = ?", p.id);
    await sql("DELETE FROM people WHERE id = ?", p.id);
    await sql("INSERT INTO people (id, name, role, lang, created_at) VALUES (?, ?, ?, 'en', 20)", p.id, p.name, p.role);
    await session(p);
  };
  const byAnna = (what, body) => () => good(anna, what, body, { now: T0 });
  const state = async () =>
    JSON.stringify([
      await sql("SELECT col, id, version, data FROM docs ORDER BY col, id"),
      await sql("SELECT id FROM blobs ORDER BY id"),
      await sql("SELECT COUNT(*) n FROM activity WHERE col != 'people'"),
    ]);
  const entry = (await good(anna, "GET activity?doc=bar")).at(-1).id;
  const photo = new Response(form(JPEG(3000), JPEG(300)));
  const type = /** @type {string} */ (photo.headers.get("content-type"));
  const photoBytes = await photo.arrayBuffer();
  const place = JSON.stringify({ ...cafe, name: "Held" });
  const before = await state();
  /** @type {[string, string | ArrayBuffer, Record<string, string>?][]} */
  const edits = [
    ["PATCH doc/places/bar", '{"notes":"changed after removal"}'],
    ["PUT doc/places/held", place],
    ["POST restore", JSON.stringify({ entry })],
    ["POST meet", '{"lat":38.1,"lng":-9.1}'],
    ["POST upload", photoBytes, { "content-type": type }],
  ];
  for (const [what, body, headers] of [
    ...edits,
    /** @type {[string, string]} */ (["POST pack", `{"ids":["${"0".repeat(32)}"]}`]),
  ]) {
    await enter(eva);
    assert.deepEqual(
      await held(eva, what, body, byAnna("DELETE people/p-eva", {}), headers),
      [401, "unauthorized"],
      `removed: ${what}`,
    );
  }
  for (const [what, body, headers] of edits) {
    await enter(eva);
    assert.deepEqual(
      await held(eva, what, body, byAnna("PATCH people/p-eva", { role: "viewer" }), headers),
      [403, "read_only"],
      `now a viewer: ${what}`,
    );
  }
  await sql(
    "INSERT INTO passkeys (id, person_id, handle, public_key, alg, created_at) VALUES ('key-anna', 'p-anna', 'h', 'x', -7, 1)",
  ); // so that Olga is not the last owner
  const settings = [
    ["PATCH doc/trip/config", '{"assistant":{"delete":true,"settings":true}}'],
    ["POST admin/strings", '{"lang":"ru","strings":{"Save":"x"}}'],
  ];
  for (const [what, body] of settings) {
    await enter(olga);
    assert.deepEqual(
      await held(olga, what, body, byAnna("POST people/p-olga/signout", {})),
      [401, "unauthorized"],
      `signed out: ${what}`,
    );
    await enter(olga);
    assert.deepEqual(
      await held(olga, what, body, byAnna("PATCH people/p-olga", { role: "editor" })),
      [403, "owner_only"],
      `no longer an owner: ${what}`,
    );
  }
  assert.equal(await state(), before, "nothing was written");
  await enter(eva);
  assert.deepEqual(await held(eva, "PATCH doc/places/bar", '{"notes":"slow but fine"}', async () => {}), [
    200,
    undefined,
  ]);
  for (const p of [eva, olga])
    for (const t of ["sessions WHERE person_id", "people WHERE id"]) await sql(`DELETE FROM ${t} = ?`, p.id);
  await sql("DELETE FROM passkeys");
  await bytesAreRight();
});

/* ---------- short links ---------- */
test("a short map link is followed only among Google's own addresses", async () => {
  await seen();
  const to = (url) => ["POST resolve-link", { url }];
  assert.deepEqual(await good(ben, ...to("https://maps.app.goo.gl/good")), {
    url: "https://www.google.com/maps/place/Cafe/@38.71,-9.13,17z/data=!3d38.7101!4d-9.1301",
  });
  assert.deepEqual(await good(ben, ...to(" https://maps.app.goo.gl/twice ")), {
    url: "https://maps.google.co.uk/?q=38.7,-9.1",
  });
  await seen();
  for (const l of ["away", "looks", "plain", "search", "loop", "unknown"])
    await refused(404, "not_found", ben, ...to(`https://maps.app.goo.gl/${l}`));
  const { asked } = await seen();
  assert.ok(asked.length <= 9 && asked.every((u) => u.startsWith("https://maps.app.goo.gl/")), asked.join());
  for (const url of [
    "http://maps.app.goo.gl/good",
    "https://maps.app.goo.gl:8443/good",
    "https://a@maps.app.goo.gl/good",
    "https://maps.app.goo.gl.evil.example/good",
    "https://goo.gl/other",
    "https://127.0.0.1/",
    "javascript:1",
    "",
    5,
    null,
  ])
    await refused(400, "invalid_argument", ben, ...to(url));
  await refused(403, "read_only", cem, ...to("https://maps.app.goo.gl/good"));
  assert.deepEqual((await seen()).asked, []);
});

/* ---------- for the owner ---------- */
test("numbers for the owner", async () => {
  await refused(403, "owner_only", ben, "GET stats");
  const s = await good(anna, "GET stats");
  assert.deepEqual(
    s.people.map((p) => [p.name, p.devices]),
    [
      ["Anna", 1],
      ["Ben", 1],
      ["Cem", 1],
      ["Vic", 1],
      ["Claude", 0],
    ],
  );
  assert.deepEqual([s.places.total, s.places.assistant, s.photos, s.limit], [3, 1, 4, LIMITS.tripBytes]);
  assert.equal(
    s.cats.reduce((n, c) => n + c.n, 0),
    3,
  );
  assert.ok(s.edits.find((e) => e.who === "Ben").changes > 3 && s.days.length >= 1 && s.bytes > 0);
  const wishes = await sql("SELECT DISTINCT who_id FROM activity WHERE col = 'marks'");
  for (const { who_id } of wishes) {
    const [{ n }] = await sql(`SELECT COUNT(*) n FROM activity WHERE who_id = '${who_id}' AND col != 'people'`);
    assert.equal(s.edits.find((e) => e.who_id === who_id).changes, n, "wishes count for each person, as in the total");
  }
  assert.ok(wishes.length);
});

test("signing everyone out: the owner with a fresh passkey check, and not from this device", async () => {
  await refused(403, "owner_only", ben, "POST admin/lockdown", {});
  await refused(403, "passkey_needed", anna, "POST admin/lockdown", {}, { now: T0 + LIMITS.freshMs + 60_000 });
  await sql("UPDATE people SET token_hash = 'bot' WHERE id = 'p-bot'");
  await seen();
  assert.deepEqual(await good(anna, "POST admin/lockdown", {}, { now: T0 }), {
    ok: true,
    signedOut: 3,
  });
  assert.deepEqual(
    (await sql("SELECT id FROM sessions WHERE revoked_at IS NULL")).map((s) => s.id),
    ["s-anna"],
  );
  assert.deepEqual((await seen()).sent.find((m) => m.type === "kick").sids.sort(), ["s-ben", "s-cem", "s-vic"]);
  assert.equal((await sql("SELECT token_hash t FROM people WHERE id = 'p-bot'"))[0].t, "bot");
  const { devices, last_active } = (await good(anna, "GET stats")).people.find((p) => p.name === "Ben");
  assert.ok(devices === 0 && last_active, "they are signed out, but were here");
  await good(anna, "POST admin/lockdown", { assistants: true }, { now: T0 });
  assert.equal((await sql("SELECT token_hash t FROM people WHERE id = 'p-bot'"))[0].t, null);
  await bytesAreRight();
});
