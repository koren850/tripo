// The life of a trip across its two objects, on node:sqlite. The Registry lists it, the trip's own object holds it, and any
// call between them can be lost on the way there or on the way back. They must not disagree for good.
import assert from "node:assert/strict";
import test from "node:test";
import { SITE, install } from "./two-objects.mjs";
import { memoryStorage } from "./workers-stub.mjs";
const { Registry } = await import("../../worker/registry.ts");
const { TRASH_DAYS } = await import("../../worker/trip/object.ts");
const { getMeta, setMeta } = await import("../../worker/trip/db.ts");
const { hasTables } = await import("../../worker/trip/migrations.ts");
const { write } = await import("../../worker/trip/store.ts");

const DAY = 86_400_000;
const OWNER = { id: "o", name: "Anna", role: "owner" };
/** Loses the next calls of this method, one after another. */
const next = (site, method, ...how) => {
  site.lose = (_from, m) => (m === method && how.length ? how.shift() : null);
};

test("making a trip: whatever call is lost, asking again finishes it, and no trip is left that nobody can find", async () => {
  for (const how of [["there"], ["back"], ["there", "there"], ["back", "there"], ["back", "back"], ["there", "back"]]) {
    const site = await install();
    next(site, "create", ...how);
    let r = await site.make("request-1", { slug: "lisbon-2027" });
    assert.deepEqual(
      site.made().filter((id) => !site.listed().includes(id)),
      [],
      `${how}: none is lost`,
    );
    site.lose = () => null;
    if (r.status !== 200) {
      site.sleep();
      r = await site.make("request-1", { slug: "lisbon-2027" });
    }
    assert.deepEqual(
      [r.status, r.slug, site.listed(), site.made()],
      [200, "lisbon-2027", [r.id], [r.id]],
      `${how}: ${r.message || r.error}`,
    );
  }
});

test("a trip whose making was cut off after it was listed is finished by the same request, or deleted by the host", async () => {
  const site = await install();
  const { id } = await site.make("request-1");
  site.stores.delete(id);
  site.sleep(); // listed, and nothing else
  const r = await site.make("request-1");
  assert.deepEqual([r.status, r.id, site.made()], [200, id, [id]]);
  site.stores.delete(id);
  site.sleep();
  assert.equal((await site.host("DELETE", `/api/trips/${id}`)).status, 200);
  assert.deepEqual(site.listed(), []);
});

test("a trip deleted while it was being made ends in the trash, not where nobody finds it", async () => {
  const site = await install();
  let open;
  const door = new Promise((go) => {
    open = go;
  });
  const { TRIP } = site.reg.vars;
  const get = TRIP.get;
  TRIP.get = (n) => {
    const t = get(n);
    return new Proxy(
      {},
      {
        get:
          (_, m) =>
          async (...a) => {
            if (m === "create") await door;
            return t[m](...a);
          },
      },
    );
  };
  const making = site.make("request-1");
  while (!site.listed().length) await new Promise((r) => setTimeout(r));
  const [id] = site.listed();
  await site.host("DELETE", `/api/trips/${id}`);
  open();
  assert.equal((await making).error, "trip_deleted");
  assert.equal(getMeta(site.trip(id).db, "status"), "deleted");
});

test("a trip in the trash that is not on the list doesn't come back on it when its request is repeated", async () => {
  const site = await install();
  const { id } = await site.make("request-1", { slug: "lisbon" });
  await site.host("DELETE", `/api/trips/${id}`);
  site.reg.forget(id); // as when the daily clean-up began to erase it and stopped half-way
  assert.equal((await site.make("request-1", { slug: "lisbon" })).error, "trip_deleted");
  assert.deepEqual(site.listed(), []);
});

test("a trip made in the moment its host deleted it from the list is on the list again after a day", async () => {
  const site = await install();
  const { id } = await site.make("request-1", { config: { city: "Lisbon", start: "2027-04-10" } });
  const made = site.stores.get(id);
  site.stores.delete(id);
  site.sleep(); // deleted while it was listed and not yet made; the answer "there is none" was still on its way
  await site.host("DELETE", `/api/trips/${id}`);
  site.stores.set(id, made);
  site.sleep();
  assert.deepEqual([site.listed(), site.made()], [[], [id]]);
  await site.trip(id).alarm();
  const { slug, name, status } = site.reg.trip(id);
  assert.deepEqual([slug, name, status], ["lisbon-2027", "Lisbon", "active"]);
  await site.trip(id).setStatus("deleted");
  site.reg.forget(id);
  await site.trip(id).alarm();
  assert.deepEqual(site.listed(), [], "one in the trash stays off the list");
});

test("a trip that could not be made gives back the old address it had taken", async () => {
  const site = await install();
  const a = await site.make("request-1", { slug: "lisbon" });
  site.reg.setSlug(a.id, "lisbon-2027");
  for (const wrong of [{ owner: "<b>" }, { config: { nonsense: 1 } }])
    assert.equal((await site.make("request-2", { slug: "lisbon", ...wrong })).status, 400);
  assert.equal(site.reg.find("lisbon")?.id, a.id, "links to the first trip still work");
  const b = await site.make("request-3", { slug: "lisbon" });
  assert.deepEqual([b.status, site.reg.find("lisbon").id], [200, b.id], "and a real one may have it");
});

test("once a day a trip tells the Registry what it is: a name or status whose message was lost is right again", async () => {
  const site = await install();
  const { id } = await site.make("request-1");
  const o = site.trip(id);
  const row = () => {
    const { name, status, deleted_at } = site.reg.trip(id);
    return [name, status, deleted_at];
  };
  site.lose = () => "there";
  const quiet = console.error;
  console.error = () => {};
  write(o.db, { actor: OWNER, col: "trip", id: "config", mode: "patch", body: { title: "Porto" } });
  o.broadcast({ type: "doc", col: "trip", id: "config" });
  await site.settle();
  await o.alarm(); // not even this one gets through
  console.error = quiet;
  assert.equal(row()[0], "Lisbon");
  next(site, "setStatus", "back");
  assert.equal((await site.host("PATCH", `/api/trips/${id}`, { status: "archived" })).status, 503);
  assert.deepEqual([getMeta(o.db, "status"), row()[1]], ["archived", "active"]);
  await o.alarm();
  assert.deepEqual(row(), ["Porto", "archived", null]);
  next(site, "setStatus", "back");
  await site.host("DELETE", `/api/trips/${id}`);
  await o.alarm();
  assert.deepEqual(row(), ["Porto", "deleted", Number(getMeta(o.db, "deleted_at"))]);
});

test("the days in the trash are counted from the last delete, also when bringing back was only half heard", async () => {
  const site = await install();
  const { id } = await site.make("request-1");
  const o = site.trip(id);
  const days = () => [site.reg.trip(id).deleted_at, Number(getMeta(o.db, "deleted_at"))];
  await site.host("DELETE", `/api/trips/${id}`);
  const long = Date.now() - 20 * DAY;
  setMeta(o.db, "deleted_at", long);
  site.reg.setStatus(id, "deleted", long);
  next(site, "setStatus", "back");
  await site.host("PATCH", `/api/trips/${id}`, { status: "active" });
  await site.host("DELETE", `/api/trips/${id}`);
  const [listed, really] = days();
  assert.ok(really > long);
  assert.equal(listed, really);
});

test("a trip deleted while a request was being checked answers that it is deleted, and gets no live socket", async () => {
  const site = await install();
  const { id, join } = await site.make("request-1");
  const o = site.trip(id);
  const cookie = (
    await o.fetch(new Request(join, { method: "POST", headers: { Origin: SITE }, body: new URLSearchParams() }))
  ).headers
    .get("Set-Cookie")
    .split(";")[0];
  const asked = o.fetch(new Request(`${SITE}/t/${id}/api/docs`, { headers: { Cookie: cookie } }));
  await o.setStatus("deleted");
  assert.equal((await asked).status, 410);
});

test("data of a newer version (the site went back to an older one) doesn't end the daily alarm", async () => {
  const site = await install();
  const { id } = await site.make("request-1");
  const storage = site.stores.get(id);
  setMeta(site.trip(id).db, "schema_version", 99);
  site.sleep();
  storage.alarm = null;
  const quiet = console.error;
  console.error = () => {};
  await site
    .trip(id)
    .alarm()
    .catch(() => {});
  console.error = quiet;
  assert.ok(storage.alarm > Date.now() + DAY / 2);
});

test("any order of making, archiving, deleting, bringing back, renaming, sleeping and time, with calls lost: in the end both agree", async () => {
  const quiet = console.error;
  console.error = () => {};
  try {
    for (let seed = 1; seed <= 60; seed++) {
      let x = (seed * 2654435761) >>> 0;
      const rnd = (n) => {
        x ^= x << 13;
        x >>>= 0;
        x ^= x >>> 17;
        x ^= x << 5;
        x >>>= 0;
        return x % n;
      };
      const site = await install();
      const did = [];
      const ids = () => [...new Set([...site.made(), ...site.listed()])];
      const lossy = () => {
        site.lose = () => (rnd(4) ? null : rnd(2) ? "there" : "back");
      };
      const pick = () => {
        const all = ids();
        return all.length ? all[rnd(all.length)] : null;
      };
      for (let step = 0; step < 25; step++) {
        lossy();
        const id = pick();
        const what = rnd(8);
        did.push(what);
        if (what === 0) await site.make(`request-${rnd(4)}`, { slug: `trip-${rnd(3)}` });
        else if (!id) continue;
        else if (what === 1) await site.host("PATCH", `/api/trips/${id}`, { status: "archived" });
        else if (what === 2) await site.host("PATCH", `/api/trips/${id}`, { status: "active" });
        else if (what === 3) await site.host("DELETE", `/api/trips/${id}`);
        else if (what === 4) site.sleep();
        else if (what === 5) {
          const o = site.trip(id);
          if (o.open()) {
            write(o.db, { actor: OWNER, col: "trip", id: "config", mode: "patch", body: { title: `Name ${step}` } });
            o.broadcast({ type: "epoch" });
            await site.settle();
          }
        } else if (what === 6)
          await site
            .trip(id)
            .alarm()
            .catch(() => {});
        else if (what === 7) {
          const o = site.trip(id);
          if (o.open() && getMeta(o.db, "status") === "deleted")
            setMeta(o.db, "deleted_at", Date.now() - (TRASH_DAYS + 1) * DAY);
        }
        assert.deepEqual(
          site.made().filter((i) => !site.listed().includes(i) && !getMeta(site.trip(i).db, "erasing")),
          [],
          `seed ${seed}, ${did}: a trip nobody can find`,
        );
      }
      site.lose = () => null;
      site.sleep();
      for (const id of ids()) await site.trip(id).alarm();
      for (const t of site.reg.trips()) {
        const o = site.trip(t.id);
        if (!hasTables(o.db)) {
          assert.equal((await site.host("DELETE", `/api/trips/${t.id}`)).status, 200);
          assert.equal(site.reg.trip(t.id), null);
          continue;
        }
        assert.deepEqual(
          [t.name, t.status, t.deleted_at],
          [o.config().title, getMeta(o.db, "status"), Number(getMeta(o.db, "deleted_at")) || null],
          `seed ${seed}, ${did}`,
        );
      }
      assert.deepEqual(
        site.made().filter((i) => !site.listed().includes(i)),
        [],
        `seed ${seed}, ${did}`,
      );
    }
  } finally {
    console.error = quiet;
  }
});

test("the host's overview: a trip that can't be reached keeps its last numbers, and is asked again later", async () => {
  const site = await install();
  const quiet = console.error;
  console.error = () => {};
  try {
    const { id } = await site.make("request-1", { config: { city: "Lisbon", start: "2027-04-10" } });
    const gone = await site.make("request-2", { name: "Gone" });
    assert.ok((await site.host("DELETE", `/api/trips/${gone.id}`)).ok);
    const numbers = async () => {
      const r = await site.host("GET", "/api/host/overview");
      assert.equal(r.status, 200, r.error);
      return r.trips;
    };
    const old = () => site.reg.db.run("UPDATE trips SET numbers_at = numbers_at - 600000");
    let now = await numbers();
    assert.deepEqual(Object.keys(now), [id], "a deleted trip isn't asked");
    assert.deepEqual(
      [now[id].people, now[id].owners, now[id].waiting, now[id].places, now[id].city, now[id].failed],
      [1, 0, true, 0, "Lisbon", undefined],
    );
    assert.ok(!JSON.stringify(now).includes("Anna"), "no names of people are kept in the Registry");
    write(site.trip(id).db, {
      actor: OWNER,
      col: "places",
      id: "a",
      mode: "create",
      body: { name: "A", lat: 1, lng: 2, cat: "food" },
    });
    assert.equal((await numbers())[id].places, 0, "for a few minutes the last answer counts");
    old();
    next(site, "numbers", "there");
    now = await numbers();
    assert.deepEqual([now[id].places, now[id].city, now[id].failed], [0, "Lisbon", true]);
    old();
    now = await numbers();
    assert.deepEqual([now[id].places, now[id].failed], [1, undefined]);

    const about = await site.host("GET", `/api/trips/${id}`);
    assert.deepEqual([about.people.map((p) => p.name), about.numbers.places], [["Anna"], 1]);
    next(site, "details", "back");
    const last = await site.host("GET", `/api/trips/${id}`);
    assert.deepEqual([last.status, last.people, last.numbers.places, last.numbers.failed], [200, null, 1, true]);
    assert.equal((await site.host("GET", "/api/trips/nosuchtrip")).status, 404);
  } finally {
    console.error = quiet;
  }
});

test("the host's lists follow a trip: its look at once, and its numbers when the host was there", async () => {
  const site = await install();
  const config = { city: "Lisbon", start: "2027-04-10", local: { de: { title: "Lissabon" } } };
  const made = await site.make("request-1", { config });
  assert.equal(made.status, 200, made.message);
  const { id } = made;
  const look = async () => {
    const [{ city, start, end, color, local }] = (await site.host("GET", "/api/trips")).trips;
    return { city, start, end, color, local };
  };
  assert.deepEqual(
    await look(),
    { city: "Lisbon", start: "2027-04-10", end: undefined, color: undefined, local: { de: { title: "Lissabon" } } },
    "known before anyone has opened it",
  );
  const patch = (body) => {
    const trip = site.trip(id);
    write(trip.db, { actor: OWNER, col: "trip", id: "config", mode: "patch", body });
    trip.broadcast({ type: "doc", col: "trip", id: "config" });
  };
  patch({ start: "2027-05-01", end: "2027-05-04", color: "#123456", local: null });
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(
    await look(),
    { city: "Lisbon", start: "2027-05-01", end: "2027-05-04", color: "#123456", local: undefined },
    "and as soon as it was changed",
  );

  const places = async () => (await site.host("GET", "/api/host/overview")).trips[id].places;
  let n = 0;
  const add = () =>
    write(site.trip(id).db, {
      actor: OWNER,
      col: "places",
      id: `p${++n}`,
      mode: "create",
      body: { name: "A", lat: 1, lng: 2, cat: "food" },
    });
  assert.equal(await places(), 0);
  add();
  assert.equal(await places(), 0, "for a few minutes the last answer counts");
  assert.equal((await site.host("GET", `/api/trips/${id}`)).numbers.places, 1);
  assert.equal(await places(), 1, "what the trip's page has heard, the lists say too");
  for (const [way, body] of [
    ["visit", {}],
    ["join-link", { name: "Hana" }],
    ["owner-link", {}],
  ]) {
    add();
    const r = await site.host("POST", `/api/trips/${id}/${way}`, body);
    assert.equal(r.status, 200, `${way}: ${r.error}`);
    assert.equal(await places(), n, `asked again after ${way}`);
  }
});

test("the host's overview of many trips: some in each answer, until all were asked", async () => {
  const site = await install();
  for (let i = 0; i < 105; i++) await site.make(`request-${i}`, { name: `Trip ${i}` });
  const first = await site.host("GET", "/api/host/overview");
  assert.deepEqual([Object.keys(first.trips).length, first.waiting], [100, 5]);
  await new Promise((go) => setTimeout(go, 5));
  const then = await site.host("GET", `/api/host/overview?since=${first.now + 1}`);
  assert.deepEqual([Object.keys(then.trips).length, then.waiting], [5, 0], "only what is new");
  assert.ok(Object.keys(then.trips).every((id) => !(id in first.trips)));
  assert.equal(Object.keys((await site.host("GET", "/api/host/overview")).trips).length, 105);
});

test("the log of a site with many trips asks further ones only while they may have something newer", async () => {
  const site = await install();
  const ids = [];
  for (let i = 0; i < 105; i++) ids.push((await site.make(`request-${i}`, { name: `Trip ${i}` })).id);
  let asked = 0;
  for (const id of ids) {
    const trip = site.trip(id);
    const place = { name: "Tea", lat: 1, lng: 2, cat: "food" };
    write(trip.db, { actor: OWNER, col: "places", id: "tea", mode: "create", body: place });
    trip.db.run("UPDATE activity SET at = 1000");
    const lately = trip.lately.bind(trip);
    trip.lately = (question) => {
      asked++;
      return lately(question);
    };
  }
  const page = async (query = "") => {
    asked = 0;
    const { rows, left } = await site.host("GET", `/api/host/activity?kind=trips${query}`);
    return { rows: rows.length, left, asked };
  };
  assert.deepEqual(await page(), { rows: 50, left: 0, asked: 105 }, "no numbers yet: any trip may have been used");
  while ((await site.host("GET", "/api/host/overview")).waiting);
  const usedAt = (at) =>
    site.reg.db.run(
      "UPDATE trips SET created_at = ?1, numbers = json_set(numbers, '$.active_at', ?1, '$.changed_at', ?1)",
      at,
    );
  usedAt(2000);
  assert.deepEqual(await page(), { rows: 50, left: 0, asked: 105 }, "used after the oldest row");
  usedAt(999);
  assert.deepEqual(await page(), { rows: 50, left: 0, asked: 100 }, "nothing newer can be in the others");
  const last = site.reg.db.all("SELECT id FROM trips ORDER BY id DESC LIMIT 1")[0].id;
  site.trip(last).db.run("UPDATE activity SET name = 'Coffee' WHERE doc_id = 'tea'");
  assert.deepEqual(
    await page("&q=coffee"),
    { rows: 1, left: 0, asked: 105 },
    "a search goes on until its page is full",
  );
});

test("the host's log: by kind, by trip, searched, and page after page without a gap", async () => {
  const site = await install();
  const { id } = await site.make("request-1", { name: "Málaga" });
  for (let i = 0; i < 60; i++) site.reg.log(i, "host signed in");
  const get = async (query) => (await site.host("GET", `/api/host/log?${query}`)).log;
  assert.deepEqual(
    (await get("kind=trips")).map((row) => [row.action, row.trip_id]),
    [["trip created", id]],
  );
  assert.equal((await get(`trip=${id}`)).length, 1);
  assert.equal((await get("q=m%C3%A1laga")).length, 0 + (await get("q=laga")).length);
  assert.equal((await get("q=M%C3%A1laga")).length, 1);
  assert.equal((await get("q=100%25")).length, 0);
  await site.make("request-2", { name: "Кафе Élan" });
  for (const q of ["кафе", "КАФЕ", "élan"])
    assert.equal((await get(`q=${encodeURIComponent(q)}`)).length, 1, `${q}: whatever the capitals`);
  const first = await site.host("GET", "/api/host/log");
  assert.deepEqual([first.log.length, first.more], [50, true]);
  const rest = await site.host("GET", `/api/host/log?before=${first.log[49].id}`);
  assert.equal(rest.more, false);
  assert.deepEqual(
    [...first.log, ...rest.log].map((row) => row.id),
    site.reg.db.all("SELECT id FROM log ORDER BY id DESC").map((row) => row.id),
  );
  for (const wrong of ["kind=other", "before=x", "before=-1"])
    assert.equal((await site.host("GET", `/api/host/log?${wrong}`)).status, 400, wrong);
});

test("what happens in all trips and the host's log are one list, page after page without a gap", async () => {
  const site = await install();
  const { id } = await site.make("request-1", { name: "Lisbon" });
  const other = await site.make("request-2", { name: "Porto" });
  const gone = await site.make("request-3", { name: "Gone" });
  const place = { name: "Café", lat: 1, lng: 2, cat: "food" };
  for (const trip of [id, other.id, gone.id])
    for (let i = 0; i < 40; i++)
      write(site.trip(trip).db, { actor: OWNER, col: "places", id: `p${i}`, mode: "create", body: place });
  // many at the same moment, in both trips and in the log: none is lost or shown twice between two pages
  for (const trip of [id, other.id]) site.trip(trip).db.run("UPDATE activity SET at = 5000 WHERE id > 10");
  for (let i = 0; i < 30; i++) site.reg.log(5000, "host signed in");
  await site.host("DELETE", `/api/trips/${gone.id}`);
  const get = async (query) => {
    const r = await site.host("GET", `/api/host/activity?${query}`);
    assert.equal(r.status, 200, r.error);
    return r;
  };
  const all = async (query) => {
    const rows = [];
    for (let before = ""; before !== null;) {
      const page = await get(`${query}&before=${before}`);
      assert.ok(page.rows.length <= 50);
      rows.push(...page.rows);
      before = page.more;
    }
    return rows;
  };
  const count = (trip) => site.trip(trip).db.all("SELECT COUNT(*) n FROM activity WHERE action != 'import'")[0].n;
  const rows = await all("");
  assert.equal(rows.length, count(id) + count(other.id) + site.reg.db.all("SELECT id FROM log").length);
  assert.equal(new Set(rows.map((row) => `${row.col ? row.trip_id : ""} ${row.id}`)).size, rows.length);
  assert.ok(rows.every((row, i) => !i || rows[i - 1].at >= row.at));
  assert.ok(!rows.some((row) => row.col && row.trip_id === gone.id), "a deleted trip isn't asked");
  assert.ok((await all("kind=trips")).every((row) => row.col && !("changes" in row)));
  assert.ok((await all(`trip=${id}`)).every((row) => row.trip_id === id));
  assert.equal((await all("kind=trips&q=caf")).length, 80);
  assert.equal((await all(`kind=trips&q=${encodeURIComponent("CAFÉ")}`)).length, 80, "whatever the capitals");
  const named = await all("kind=trips&q=lisb");
  assert.equal(named.length, count(id), "a search for a trip's name finds what happened in it");
  for (const wrong of ["kind=other", "before=5000"])
    assert.equal((await site.host("GET", `/api/host/activity?${wrong}`)).status, 400, wrong);
  const quiet = console.error;
  console.error = () => {};
  try {
    next(site, "lately", "there");
    assert.equal((await get("")).silent, 1, "a trip that doesn't answer is counted, and the others are there");
  } finally {
    console.error = quiet;
  }
});

test("the host finds people by name in all trips; nothing of it stays in the Registry", async () => {
  const site = await install();
  for (let i = 0; i < 105; i++)
    await site.make(`request-${i}`, { name: `Trip ${i}`, owner: i ? "José María" : "Anna" });
  const find = (query) => site.host("GET", `/api/host/people?${query}`);
  const first = await find("q=maria%20jose");
  const rest = await find(`q=maria%20jose&after=${first.next}`);
  assert.deepEqual([first.people.length + rest.people.length, rest.next], [104, null]);
  assert.equal(new Set([...first.people, ...rest.people].map((p) => p.trip_id)).size, 104);
  assert.equal((await find("q=")).status, 400);
  assert.ok(!JSON.stringify(site.reg.db.all("SELECT * FROM trips")).includes("José"));
});

test("a site from before the admin's pages: its trips and log stay, and each line finds its trip", async () => {
  const { REGISTRY_SQL } = await import("../../lib/schema.ts");
  const storage = memoryStorage();
  const run = (sql, ...values) => storage.sql.exec(sql, ...values).toArray();
  for (const sql of REGISTRY_SQL) run(sql);
  run("INSERT INTO meta VALUES ('schema_version', '1')");
  for (const [id, name, created] of [
    ["a", "Lisbon", 5],
    ["b", "Twice", 5],
    ["c", "Twice", 6],
    ["d", "Claude", 5],
  ])
    run("INSERT INTO trips VALUES (?, ?, 'active', ?, NULL)", id, name, created);
  run("INSERT INTO slugs VALUES ('lisbon', 'a', 1)");
  for (const line of [
    [5, "trip created", "Lisbon", "a"],
    [6, "owner's invitation made", "Lisbon: Anna", "a"],
    [7, "trip archived", "Lisbon with friends", null], // another trip, which is gone or was renamed
    [4, "trip created", "Lisbon", null], // an earlier one of the same name
    [7, "trip archived", "Twice", null], // which of the two?
    [7, "assistant connected", "Claude", null], // not a trip
    [7, "host signed in", null, null],
  ])
    run("INSERT INTO log (at, action, detail) VALUES (?, ?, ?)", ...line.slice(0, 3));
  const reg = new Registry({ storage }, {});
  assert.equal(reg.trip("a").name, "Lisbon");
  assert.deepEqual(
    reg.db.all("SELECT detail, trip_id FROM log ORDER BY id").map((row) => [row.detail, row.trip_id]),
    [
      ["Lisbon", "a"],
      ["Lisbon: Anna", "a"],
      ["Lisbon with friends", null],
      ["Lisbon", null],
      ["Twice", null],
      ["Claude", null],
      [null, null],
    ],
  );
});

test("erasing a trip takes its name from the log, but nothing from the lines about access", async () => {
  const site = await install();
  const { reg } = site;
  const { id } = await site.make("request-1", { name: "Claude" });
  const name = reg.trip(id).name;
  reg.log(1, "assistant connected", name);
  reg.log(2, "host devices signed out", name);
  reg.log(3, "host passkey added", `${name}: phone`);
  reg.log(4, "trip archived", name); // a line from before they had the trip's id
  reg.log(5, "host joined a trip", `${name}: Anna`, id);
  await site.host("DELETE", `/api/trips/${id}`);
  reg.forget(id);
  const left = reg.db.all("SELECT action, detail FROM log").filter((row) => row.detail);
  assert.deepEqual(
    left.map((row) => [row.action, row.detail]),
    [
      ["assistant connected", name],
      ["host devices signed out", name],
      ["host passkey added", `${name}: phone`],
    ],
  );
});
