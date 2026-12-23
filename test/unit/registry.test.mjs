// The Registry on node:sqlite: what a running Worker with a good setup secret can't show (test/api/isolation.mjs has the rest).
import assert from "node:assert/strict";
import test from "node:test";
import { memoryStorage } from "./workers-stub.mjs";
const { Registry } = await import("../../worker/registry.js");

const SECRET = "x".repeat(24), SITE = "https://trips.example";
const install = (env = {}) => new Registry({ storage: memoryStorage() }, env);
const setup = (r, secret, headers = {}) => r.fetch(new Request(`${SITE}/setup`, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ secret }) }));

test("without a setup secret, or with a short one, setup is closed to everyone", async () => {
  for (const env of [{}, { SETUP_SECRET: "" }, { SETUP_SECRET: undefined }, { SETUP_SECRET: "short" }]) {
    const r = install(env);
    for (const sent of [undefined, "", null, "undefined", env.SETUP_SECRET]) {
      const res = await setup(r, sent);
      assert.deepEqual([res.status, res.headers.get("Set-Cookie")], [403, null]);
    }
    assert.equal(r.db.all("SELECT COUNT(*) n FROM sessions")[0].n, 0);
    const page = await (await r.fetch(new Request(`${SITE}/setup`))).text();
    assert.ok(/Setup is closed/.test(page) && !/<form/.test(page));
  }
  assert.equal((await setup(install({ SETUP_SECRET: SECRET }), SECRET)).status, 200);
});

test("tries count per address, an IPv6 network as one, and end with time", async () => {
  const r = install({ SETUP_SECRET: SECRET }), from = (ip) => ({ "CF-Connecting-IP": ip });
  for (let i = 0; i < 10; i++) assert.equal((await setup(r, "wrong", from(i % 2 ? `2001:db8:0:7::${i}` : `2001:0db8:0000:0007:1:2:3:${i}`))).status, 401);
  assert.equal((await setup(r, SECRET, from("2001:db8:0:7:ffff::1"))).status, 429);
  assert.equal((await setup(r, "wrong", from("2001:db8:0:8::1"))).status, 401);
  assert.equal((await setup(r, "wrong", from("192.0.2.7"))).status, 401);
  assert.ok(!JSON.stringify(r.db.all("SELECT * FROM tries")).includes("2001"), "no addresses are kept");
  r.db.run("UPDATE tries SET reset_at = 1");
  assert.equal((await setup(r, SECRET, from("2001:db8:0:7::1"))).status, 200);
});

test("addresses: one trip each, old ones lead on until taken, forgotten with the trip", () => {
  const r = install();
  r.add({ id: "triponexx", slug: "lisbon", name: "One", now: 1 }); r.add({ id: "triptwoxx", slug: "porto", name: "Two", now: 2 });
  assert.throws(() => r.add({ id: "triponexx", slug: "faro", name: "Again", now: 3 }));
  assert.equal(r.setSlug("nosuchtrip", "faro").error, "not_found");
  assert.equal(r.setSlug("triptwoxx", "lisbon").error, "exists");
  assert.deepEqual(r.setSlug("triponexx", "lisbon-2027"), { slug: "lisbon-2027" });
  assert.deepEqual([r.find("lisbon").id, r.find("lisbon").slug], ["triponexx", "lisbon-2027"]);
  assert.deepEqual(r.setSlug("triptwoxx", "lisbon"), { slug: "lisbon" });
  assert.equal(r.find("lisbon").id, "triptwoxx");
  assert.deepEqual(r.setSlug("triptwoxx", "porto"), { slug: "porto" }); // and back to one of its own
  assert.deepEqual(r.addresses(["triponexx", "triptwoxx", "other"]), { triponexx: "lisbon-2027", triptwoxx: "porto" });
  r.forget("triptwoxx");
  assert.deepEqual([r.find("porto"), r.find("lisbon"), r.trips().length], [null, null, 1]);
});
