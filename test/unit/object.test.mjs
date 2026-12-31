// The daily alarm of a trip's object, on node:sqlite: what it removes, and above all when it erases a deleted trip.
import assert from "node:assert/strict";
import test from "node:test";
import { memoryStorage } from "./workers-stub.mjs";

const { Trip, TRASH_DAYS } = await import("../../worker/trip/object.ts");
const { setMeta, getMeta } = await import("../../worker/trip/db.ts");
const { HOST_VISIT_MS, openHostVisit, openSession, sessionOf, signOutEveryone, visitorWas } =
  await import("../../worker/trip/sessions.ts");
const { personOf } = await import("../../worker/trip/people.ts");
const DAY = 86_400_000;

/** sockets: the open live connections. */
async function trip(sockets = []) {
  const did = [];
  const storage = memoryStorage(did);
  const registry = {
    forget: async (id) => {
      if (registry.down) throw new Error("away");
      did.push(`forgot ${id}`);
    },
    report: async () => {},
    down: false,
  };
  const o = new Trip(
    { storage, id: { name: "sampletrip" }, getWebSockets: () => sockets, setWebSocketAutoResponse() {} },
    { REGISTRY: { idFromName: () => 1, get: () => registry } },
  );
  return { o, db: o.db, storage, registry, did };
}
const made = async (sockets) => {
  const t = await trip(sockets);
  assert.ok((await t.o.create({ config: { title: "Sample" }, owner: "Anna", tokenHash: "h" })).ok);
  return t;
};

test("a trip that was never made: the alarm does nothing", async () => {
  const { o, storage, did } = await trip();
  await o.alarm();
  assert.deepEqual([storage.alarm, did], [null, []]);
});

test("making a trip is all or nothing, and only once", async () => {
  const { o, db } = await trip();
  assert.equal((await o.create({ config: { title: "Sample" }, owner: "<b>", tokenHash: "h" })).error, "invalid_field");
  assert.equal((await o.create({ config: { nonsense: 1 }, owner: "Anna", tokenHash: "h" })).error, "invalid_config");
  assert.equal(db.all("SELECT COUNT(*) n FROM sqlite_master")[0].n, 0);
  assert.ok((await o.create({ config: { title: "Sample" }, owner: "Anna", tokenHash: "h" })).ok);
  assert.equal((await o.create({ config: { title: "Other" }, owner: "Ben", tokenHash: "i" })).error, "exists");
});

test("a deleted trip is erased after its days in the trash, not before, and not when it was brought back", async () => {
  const { o, db, storage, registry, did } = await made();
  await o.setStatus("deleted");
  setMeta(db, "deleted_at", Date.now() - (TRASH_DAYS - 1) * DAY);
  await o.alarm();
  assert.deepEqual(did, []);
  assert.ok(storage.alarm > Date.now() + DAY / 2, "the next one is set");
  setMeta(db, "deleted_at", Date.now() - (TRASH_DAYS + 1) * DAY);
  await o.setStatus("active");
  await o.alarm();
  assert.deepEqual([did, getMeta(db, "deleted_at")], [[], null]);
  await o.setStatus("deleted");
  await o.setStatus("deleted"); // a repeat doesn't start the days again
  setMeta(db, "deleted_at", Date.now() - (TRASH_DAYS + 1) * DAY);
  registry.down = true;
  await assert.rejects(o.alarm());
  assert.deepEqual(did, [], "still listed: still there");
  assert.ok(storage.alarm, "and tried again");
  registry.down = false;
  await o.alarm();
  assert.deepEqual([did, storage.alarm], [["forgot sampletrip", "erased"], null]);
});

test("once erasing has started a trip can't be brought back, and a failure is finished by the next alarm", async () => {
  const { o, db, storage, registry, did } = await made();
  const said = [];
  const forget = registry.forget;
  const erase = storage.deleteAll;
  await o.setStatus("deleted");
  setMeta(db, "deleted_at", Date.now() - (TRASH_DAYS + 1) * DAY);
  registry.forget = async (id) => {
    for (const s of ["active", "archived"]) said.push((await o.setStatus(s)).error);
    await forget(id);
  };
  storage.deleteAll = async () => {
    throw new Error("away");
  };
  await assert.rejects(o.alarm());
  assert.deepEqual(
    [said, did, getMeta(db, "status")],
    [["trip_deleted", "trip_deleted"], ["forgot sampletrip"], "deleted"],
  );
  assert.equal((await o.setStatus("active")).error, "trip_deleted", "also between the two alarms");
  assert.ok((await o.setStatus("deleted")).ok, "a repeat still changes nothing");
  assert.ok(storage.alarm > Date.now() + DAY / 2, "tried again tomorrow");
  storage.deleteAll = erase;
  await o.alarm();
  assert.deepEqual([did, storage.alarm], [["forgot sampletrip", "forgot sampletrip", "erased"], null]);
});

test("the daily clean-up removes old writes, expired pins and unused uploads, and survives an error in one of them", async () => {
  const { o, db } = await made();
  const old = Date.now() - 40 * DAY;
  const photo = "a".repeat(32);
  db.run("INSERT INTO ops (op_id, at, result) VALUES ('op-old-01', ?, '{}'), ('op-new-01', ?, '{}')", old, Date.now());
  db.run(
    "INSERT INTO docs (col, id, data, updated_at) VALUES ('meet', 'p1', ?, 1)",
    JSON.stringify({ lat: 1, lng: 2, until: 5 }),
  );
  db.run(
    "INSERT INTO blobs (id, type, size, created_at, data) VALUES (?, 'image/jpeg', 3, ?, ?)",
    photo,
    old,
    new Uint8Array(3),
  );
  db.run("INSERT INTO meta (k, v) VALUES ('import_token', 'not json')"); // makes two of them fail
  const log = console.error;
  let errors = 0;
  console.error = () => {
    errors++;
  };
  try {
    await o.alarm();
  } finally {
    console.error = log;
  }
  assert.ok(errors > 0);
  assert.deepEqual(
    db.all("SELECT op_id FROM ops").map((r) => r.op_id),
    ["op-new-01"],
  );
  assert.deepEqual({ ...db.all("SELECT data, deleted FROM docs WHERE col = 'meet'")[0] }, { data: null, deleted: 1 });
  assert.equal(db.all("SELECT COUNT(*) n FROM blobs")[0].n, 0);
});

test("looking at the trip list also keeps a device signed in: it says when to send the cookie again", async () => {
  const { o, db } = await trip();
  const secret = "s".repeat(32);
  const hash = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret))).toString("hex");
  assert.ok((await o.create({ config: { title: "Sample" }, owner: "Anna", tokenHash: hash })).ok);
  const url = `https://trips.example/join/sampletrip~${secret}`;
  const cookie = (
    await o.fetch(
      new Request(url, { method: "POST", headers: { Origin: "https://trips.example" }, body: new URLSearchParams() }),
    )
  ).headers
    .get("Set-Cookie")
    .split(";")[0];
  assert.equal((await o.card(cookie)).renew, false);
  db.run("UPDATE sessions SET last_seen = ?", Date.now() - DAY);
  assert.deepEqual([(await o.card(cookie)).renew, (await o.card(cookie)).renew], [true, false]);
  assert.equal(await o.card("__Host-tm_sampletrip=sampletrip~" + "x".repeat(32)), null);
});

test("what one device or connector may do in a minute and in a day", async () => {
  const { RATES, Rates } = await import("../../worker/trip/rates.ts");
  const rates = new Rates();
  const M = 60_000;
  const until = (kind, who, now) => {
    let n = 0;
    while (!rates.isOver(kind, who, now)) n++;
    return n;
  };
  for (const [kind, { minute, day }] of Object.entries(RATES)) {
    assert.equal(until(kind, "a", 0), minute);
    assert.equal(until(kind, "b", 0), minute, "each has its own");
    let done = minute;
    for (let at = M; at < 23 * 60 * M; at += M) done += until(kind, "a", at);
    assert.equal(done, day);
    assert.equal(until(kind, "a", DAY + M), minute, "the next day");
    assert.deepEqual(
      [rates.isOver(kind, "c", 0, minute), rates.isOver(kind, "c", 0), rates.isOver(kind, "d", 0, minute + 1)],
      [false, true, true],
      "several at once",
    );
  }
});

test("a day's count goes on after the object slept, and is cleared away when the day is over", async () => {
  const { RATES, Rates } = await import("../../worker/trip/rates.ts");
  const { db } = await made();
  const saved = () => db.all("SELECT k FROM meta WHERE k LIKE 'rate:%'").length;
  const { minute, day } = RATES.device;
  let done = 0;
  // asks for a minute, then waits until the object sleeps: each time there is a new one
  for (let at = 0; at < DAY - 60_000 && done <= day; at += 60_000) {
    const rates = new Rates(db);
    let n = 0;
    while (n < minute && !rates.isOver("device", "a", at)) n++;
    if (!n) break;
    done += n;
  }
  assert.ok(done >= day && done < day + 100 * Math.ceil(day / minute), `about ${day} a day, and not more: ${done}`);
  assert.equal(new Rates(db).isOver("device", "b", 0), false, "each has its own");
  assert.equal(saved(), 1, "a few changes write nothing");
  assert.equal(new Rates(db).isOver("device", "a", DAY + 1), false, "the next day");
  Rates.purge(db, DAY + 1);
  assert.equal(saved(), 0);
});

test("a device left unused for longer than the trip allows is signed out, also one whose app stays open", async () => {
  const heard = [];
  const sockets = [];
  const { o, db } = await made(sockets);
  const now = Date.now();
  for (const [id, seen] of [
    ["used", now - 2 * DAY],
    ["left", now - 40 * DAY],
  ]) {
    db.run("INSERT INTO people (id, name, role, created_at) VALUES (?, ?, 'member', 1)", `p-${id}`, `P ${id}`);
    db.run(
      "INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen) VALUES (?, ?, ?, 'x', 1, ?)",
      id,
      id,
      `p-${id}`,
      seen,
    );
    sockets.push({
      deserializeAttachment: () => ({ sessionId: id }),
      send: (text) => heard.push([id, JSON.parse(text).type]),
      close: () => {},
    });
  }
  await o.alarm();
  assert.deepEqual(heard, [], "a trip without a limit signs nobody out");
  db.run("UPDATE docs SET data = json_set(data, '$.idleDays', 30) WHERE col = 'trip' AND id = 'config'");
  await o.alarm();
  assert.deepEqual(heard, [["left", "signedout"]]);
  assert.deepEqual([!!sessionOf(db, "used"), !!sessionOf(db, "left")], [true, false]);
});

test("the live connection: a device has so many at most, and saying the same twice changes nothing", async () => {
  const { LiveSockets, MAX_SOCKETS } = await import("../../worker/trip/live-sockets.ts");
  const sent = [];
  const socket = () => {
    let attached = { sessionId: "s", people: false };
    return {
      readyState: 1,
      deserializeAttachment: () => attached,
      serializeAttachment: (a) => {
        attached = a;
      },
      send: (text) => sent.push(text),
      close(code) {
        this.closed = code;
      },
    };
  };
  const { db } = await made();
  const open = Array.from({ length: MAX_SOCKETS }, socket);
  const live = new LiveSockets(
    { setWebSocketAutoResponse() {}, getWebSockets: () => open, acceptWebSocket: (ws) => open.push(ws) },
    db,
  );
  live.said(open[0], "people:on");
  assert.equal(sent.length, 1);
  for (let i = 0; i < 5; i++) live.said(open[0], "people:on");
  assert.equal(sent.length, 1);
  live.said(open[0], "people:off");
  globalThis.WebSocketPair = class {
    0 = {};
    1 = socket();
  };
  const { Response: Real } = globalThis;
  globalThis.Response = class extends Real {
    constructor(body, { status }) {
      super(body, { status: status === 101 ? 200 : status });
    }
  };
  try {
    live.accept({ id: "a", sessionId: "s" }, {}, false);
    live.accept({ id: "b", sessionId: "other" }, {}, false);
  } finally {
    globalThis.Response = Real;
  }
  assert.deepEqual(open.map((ws) => ws.closed).filter(Boolean), [1008]);
  assert.equal(open[0].closed, 1008, "the oldest one goes");
});

test("who is online: told at once, then once a second however many come; who starts looking hears it at once", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: 1e6 });
  const { LiveSockets } = await import("../../worker/trip/live-sockets.ts");
  const { db } = await made();
  const socket = (people) => {
    let attached = { sessionId: "s", people };
    return {
      sent: 0,
      readyState: 1,
      deserializeAttachment: () => attached,
      serializeAttachment: (a) => {
        attached = a;
      },
      send() {
        this.sent++;
      },
    };
  };
  const [looks, other] = [socket(true), socket(false)];
  const live = new LiveSockets({ setWebSocketAutoResponse() {}, getWebSockets: () => [looks, other] }, db);
  for (let i = 0; i < 100; i++) live.presence();
  assert.equal(looks.sent, 1);
  live.said(other, "people:on");
  assert.deepEqual([looks.sent, other.sent], [1, 1]);
  t.mock.timers.tick(1000);
  assert.deepEqual([looks.sent, other.sent], [2, 2], "and the last state comes to all of them");
  t.mock.timers.tick(5000);
  assert.equal(looks.sent, 2);
});

test("the host's visit ends after its hours, also for an app that stays open and asks nothing", async () => {
  const heard = [];
  const socket = (sessionId) => ({
    deserializeAttachment: () => ({ sessionId, personId: "host", role: "owner" }),
    send: (text) => heard.push(JSON.parse(text).type),
    close: () => sockets.splice(0),
  });
  const sockets = [];
  const { o, db } = await made(sockets);
  const req = (cookie = "") => new Request("https://trips.example/", { headers: { Cookie: cookie } });
  assert.deepEqual(await o.hostVisit(req(), { tokenHash: "v", passkeyAt: Date.now() }), { as: "host", isNew: true });
  sockets.push(socket(db.all("SELECT id FROM sessions WHERE person_id = 'host'")[0].id));
  const change = () => o.broadcast({ type: "doc", col: "places", id: "p", doc: {} });
  change();
  assert.deepEqual(heard, ["doc"]);
  db.run("UPDATE sessions SET created_at = created_at - ?", HOST_VISIT_MS + 1);
  change();
  assert.deepEqual([heard, sockets.length], [["doc", "signedout"], 0]);
  assert.equal(db.all("SELECT 1 FROM sessions WHERE person_id = 'host' AND revoked_at IS NULL").length, 0);
});

test("a visit on the device of one of the trip's people ends by itself, and the device is theirs again", async () => {
  const { o, db } = await made();
  const now = Date.now();
  db.run("INSERT INTO people (id, name, role, created_at) VALUES ('mia', 'Mia', 'member', 1)");
  const device = { hash: "m", device: "Phone", here: null, now };
  openSession(db, { ...device, person: personOf(db, "mia") });
  const [{ id }] = db.all("SELECT id FROM sessions WHERE person_id = 'mia'");
  const visit = () =>
    openHostVisit(db, { ...device, here: sessionOf(db, id), hash: "v", passkeyAt: now, manage: true });
  assert.deepEqual(visit(), { as: "host", isNew: true, inPlace: true });
  assert.equal(sessionOf(db, id).person.id, "host");
  assert.equal(visitorWas(db, id).name, "Mia");
  db.run("UPDATE sessions SET created_at = created_at - ?", HOST_VISIT_MS + 1);
  o.broadcast({ type: "doc", col: "places", id: "p", doc: {} });
  const { person, session } = sessionOf(db, id);
  assert.deepEqual([person.id, session.passkey_at], ["mia", null], "with nothing left of the host's rights");
  // removed from the trip meanwhile: nobody
  visit();
  db.run("UPDATE people SET revoked_at = 1 WHERE id = 'mia'");
  o.endHostVisits();
  assert.equal(sessionOf(db, id), null);
});

test("signing everyone out ends the host's visit too, and tells nobody that there was one", async () => {
  const { o, db } = await made();
  await o.hostVisit(new Request("https://trips.example/"), { tokenHash: "v", passkeyAt: Date.now() });
  const result = signOutEveryone(db, { by: { id: "anna", name: "Anna" }, now: Date.now() });
  assert.deepEqual([result.sids.length, result.signedOut], [1, 0]);
  const [row] = db.all("SELECT changes FROM activity WHERE action = 'lockdown'");
  assert.deepEqual(JSON.parse(row.changes).devices, [null, 0]);
});
