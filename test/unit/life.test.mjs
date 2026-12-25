// The life of a trip across its two objects, on node:sqlite. The Registry lists it, the trip's own object holds it, and any
// call between them can be lost on the way there or on the way back. They must not disagree for good.
import assert from "node:assert/strict";
import test from "node:test";
import { SITE, install } from "./two-objects.mjs";
const { TRASH_DAYS } = await import("../../worker/trip/object.js");
const { getMeta, setMeta } = await import("../../worker/trip/db.js");
const { hasTables } = await import("../../worker/trip/migrations.js");
const { write } = await import("../../worker/trip/store.js");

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
