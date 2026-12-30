// The Registry on node:sqlite: what a running Worker with a good setup secret can't show (test/api/isolation.mjs has the rest).
import assert from "node:assert/strict";
import test from "node:test";
import { softPasskey } from "./auth-helpers.mjs";
import { memoryStorage } from "./workers-stub.mjs";
const { Registry } = await import("../../worker/registry.ts");
const { Trip } = await import("../../worker/trip/object.ts");
const { sha256 } = await import("../../worker/tokens.ts");

const SECRET = "x".repeat(24);
const SITE = "https://trips.example";
const install = (env = {}) => new Registry({ storage: memoryStorage(), waitUntil() {} }, env);
const setup = (r, secret, headers = {}) =>
  r.fetch(
    new Request(`${SITE}/setup`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify({ secret }),
    }),
  );

test("without a setup secret, or with a short one, setup is closed to everyone", async () => {
  for (const env of [{}, { SETUP_SECRET: "" }, { SETUP_SECRET: undefined }, { SETUP_SECRET: "short" }]) {
    const r = install(env);
    for (const sent of [undefined, "", null, "undefined", env.SETUP_SECRET]) {
      const res = await setup(r, sent);
      assert.deepEqual([res.status, res.headers.get("Set-Cookie")], [403, null]);
    }
    assert.equal(r.db.all("SELECT COUNT(*) n FROM sessions")[0].n, 0);
    const page = await (await r.fetch(new Request(`${SITE}/setup`))).text();
    assert.ok(/Setup is closed/.test(page) && !/<form|<script/.test(page));
    // the true reason, and a way that needs no terminal before the one that does
    assert.equal(/is too short\. It needs at least 20 characters/.test(page), env.SETUP_SECRET === "short");
    assert.equal(/has no setup secret yet/.test(page), !env.SETUP_SECRET);
    assert.ok(
      page.indexOf("Variables and Secrets") > 0 && page.indexOf("Variables and Secrets") < page.indexOf("npx wrangler"),
    );
  }
  const open = install({ SETUP_SECRET: SECRET });
  assert.match(await (await open.fetch(new Request(`${SITE}/setup`))).text(), /<form id="secret">/);
  assert.equal((await setup(open, SECRET)).status, 200);
});

test("tries count per address, an IPv6 network as one, and end with time", async () => {
  const r = install({ SETUP_SECRET: SECRET });
  const from = (ip) => ({ "CF-Connecting-IP": ip });
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await setup(r, "wrong", from(i % 2 ? `2001:db8:0:7::${i}` : `2001:0db8:0000:0007:1:2:3:${i}`))).status,
      401,
    );
  assert.equal((await setup(r, SECRET, from("2001:db8:0:7:ffff::1"))).status, 429);
  assert.equal((await setup(r, "wrong", from("2001:db8:0:8::1"))).status, 401);
  assert.equal((await setup(r, "wrong", from("192.0.2.7"))).status, 401);
  assert.ok(!JSON.stringify(r.db.all("SELECT * FROM tries")).includes("2001"), "no addresses are kept");
  r.db.run("UPDATE tries SET reset_at = 1");
  assert.equal((await setup(r, SECRET, from("2001:db8:0:7::1"))).status, 200);
});

test("the host's second passkey: when the check gets too old while it is made, the same answer counts after a new check", async () => {
  const r = install({ SETUP_SECRET: SECRET });
  const cookie = (await setup(r, SECRET)).headers.get("Set-Cookie").split(";")[0];
  const first = softPasskey();
  const second = softPasskey();
  const post = async (path, body) =>
    (
      await r.fetch(
        new Request(`${SITE}/api/host/passkeys${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Cookie: cookie },
          body: JSON.stringify(body),
        }),
      )
    ).json();
  assert.ok((await post("", { response: first.create(await post("/options", { purpose: "create" })) })).ok);
  const response = second.create(await post("/options", { purpose: "create" }));
  r.db.run("UPDATE sessions SET passkey_at = passkey_at - 360000");
  assert.equal((await post("", { response })).error, "passkey_needed");
  assert.ok((await post("/confirm", { response: first.get(await post("/options", { purpose: "confirm" })) })).ok);
  assert.ok((await post("", { response })).ok);
  assert.equal(r.db.all("SELECT * FROM passkeys").length, 2);

  // the secret has made its passkey: it opens nothing any more, until another one is set
  assert.equal((await setup(r, SECRET)).status, 403);
  assert.doesNotMatch(await (await r.fetch(new Request(`${SITE}/setup`))).text(), /<form id="secret">/);
  r.vars.SETUP_SECRET = `${SECRET}-another`;
  assert.equal((await setup(r, SECRET)).status, 401);
  assert.equal((await setup(r, `${SECRET}-another`)).status, 200);
});

test("a session from the setup secret has 15 minutes to make its passkey", async () => {
  const r = install({ SETUP_SECRET: SECRET });
  const cookie = (await setup(r, SECRET)).headers.get("Set-Cookie").split(";")[0];
  const status = async () => (await r.fetch(new Request(`${SITE}/api/host`, { headers: { Cookie: cookie } }))).status;
  assert.equal(await status(), 200);
  r.db.run("UPDATE sessions SET created_at = created_at - 14 * 60000");
  assert.equal(await status(), 200);
  r.db.run("UPDATE sessions SET created_at = created_at - 2 * 60000");
  assert.equal(await status(), 401);
  // the secret made no passkey, so it still opens setup
  assert.equal((await setup(r, SECRET)).status, 200);
});

test("a request held open for longer than a passkey check counts is asked for a new one", async () => {
  const r = install({ SETUP_SECRET: SECRET });
  const cookie = (await setup(r, SECRET)).headers.get("Set-Cookie").split(";")[0];
  const ask = (path, body, method = "POST") =>
    r.fetch(
      new Request(`${SITE}/api/host/passkeys${path}`, {
        method,
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body,
        duplex: "half",
      }),
    );
  const keys = [softPasskey(), softPasskey()];
  for (const key of keys) {
    const options = await (await ask("/options", JSON.stringify({ purpose: "create" }))).json();
    assert.equal((await ask("", JSON.stringify({ response: key.create(options) }))).status, 200);
  }
  const { now } = Date;
  const slowBody = new ReadableStream({
    pull(controller) {
      Date.now = () => now() + 6 * 60_000;
      controller.enqueue(new TextEncoder().encode("{}"));
      controller.close();
    },
  });
  try {
    const res = await ask(`/${keys[1].id}`, slowBody, "DELETE");
    assert.deepEqual([res.status, (await res.json()).error], [403, "passkey_needed"]);
  } finally {
    Date.now = now;
  }
  assert.equal((await ask(`/${keys[1].id}`, "{}", "DELETE")).status, 200);
});

test("a right code or secret is taken back from the count, and the wrong ones before it stay", async () => {
  const r = install({ SETUP_SECRET: SECRET });
  const wrong = async () => (await setup(r, "not the secret at all")).status;
  for (let i = 0; i < 9; i++) assert.equal(await wrong(), 401);
  assert.equal((await setup(r, SECRET)).status, 200);
  assert.equal(await wrong(), 401);
  assert.equal(await wrong(), 429, "one right answer gives no ten new guesses");
});

test("removing a passkey of the host signs out every other device: the one that was lost may be signed in", async () => {
  const r = install({ SETUP_SECRET: SECRET });
  const ask = async (cookie, method, path, body) => {
    const res = await r.fetch(
      new Request(SITE + path, {
        method,
        headers: { "Content-Type": "application/json", Cookie: cookie },
        ...(body ? { body: JSON.stringify(body) } : {}),
      }),
    );
    return { status: res.status, cookie: res.headers.get("Set-Cookie")?.split(";")[0], ...(await res.json()) };
  };
  const here = (await setup(r, SECRET)).headers.get("Set-Cookie").split(";")[0];
  const keys = [softPasskey(), softPasskey()];
  let userHandle;
  for (const key of keys) {
    const options = await ask(here, "POST", "/api/host/passkeys/options", { purpose: "create" });
    userHandle = options.user.id;
    assert.equal((await ask(here, "POST", "/api/host/passkeys", { response: key.create(options) })).status, 200);
  }
  const options = await ask("", "POST", "/api/passkey/options", {});
  const lost = (await ask("", "POST", "/api/passkey", { response: keys[1].get(options, { userHandle }) })).cookie;
  assert.equal((await ask(lost, "GET", "/api/trips")).status, 200);
  assert.equal((await ask(here, "DELETE", "/api/host/passkeys/nosuchkey")).status, 404);
  assert.equal((await ask(lost, "GET", "/api/trips")).status, 200, "a refused request signs nobody out");
  assert.equal((await ask(here, "DELETE", `/api/host/passkeys/${keys[1].id}`)).status, 200);
  assert.equal((await ask(lost, "GET", "/api/trips")).status, 401);
  assert.equal((await ask(here, "GET", "/api/trips")).status, 200, "the device that asked stays");
});

test("making a trip can be repeated when the answer got lost: one trip, and only the newest invitation", async () => {
  const trips = new Map();
  const env = { SETUP_SECRET: SECRET };
  const r = install(env);
  const registry = { idFromName: () => 1, get: () => r };
  Object.assign(r.vars, {
    TRIP: {
      idFromName: (name) => name,
      get: (name) => {
        if (!trips.has(name))
          trips.set(
            name,
            new Trip(
              { storage: memoryStorage(), id: { name }, getWebSockets: () => [], setWebSocketAutoResponse() {} },
              { REGISTRY: registry },
            ),
          );
        return trips.get(name);
      },
    },
  });
  const cookie = (await setup(r, SECRET)).headers.get("Set-Cookie").split(";")[0];
  r.db.run("UPDATE sessions SET passkey_at = 1, enroll = 0");
  const make = async (op, body = {}) => {
    const res = await r.fetch(
      new Request(`${SITE}/api/trips`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie, ...(op ? { "x-op-id": op } : {}) },
        body: JSON.stringify({ name: "Lisbon", owner: "Anna", ...body }),
      }),
    );
    return { status: res.status, ...(await res.json()) };
  };
  const works = async (link) => {
    const [id, secret] = decodeURIComponent(new URL(link).pathname.split("/")[2]).split("~");
    return (
      trips.get(id).db.all("SELECT 1 FROM invites WHERE token_hash = ? AND revoked_at IS NULL", await sha256(secret))
        .length === 1
    );
  };

  const one = await make("request-1", { slug: "lisbon-2027" });
  const two = await make("request-1", { slug: "lisbon-2027" });
  assert.deepEqual([one.status, two.status, two.id, two.slug, r.trips().length], [200, 200, one.id, "lisbon-2027", 1]);
  assert.match(one.id, /^[a-z2-7]{16}$/);
  assert.deepEqual([await works(one.join), await works(two.join)], [false, true]);
  const both = await Promise.all([make("request-2"), make("request-2")]);
  assert.deepEqual([both[0].id === both[1].id, r.trips().length], [true, 2], "two at the same moment");
  assert.notEqual((await make("request-3")).id, one.id);
  assert.notEqual((await make()).id, (await make()).id, "without an id each is a trip of its own");
  assert.equal((await make("no")).error, "invalid_argument");

  trips
    .get(one.id)
    .db.run(
      "INSERT INTO passkeys (id, person_id, handle, public_key, alg, counter, created_at) VALUES ('k', (SELECT id FROM people), 'h', x'00', -7, 0, 1)",
    );
  assert.equal((await make("request-1")).error, "exists", "its owner is there: no way to take it over");
});

test("addresses: one trip each, old ones lead on until taken, forgotten with the trip", () => {
  const r = install();
  r.add({ id: "triponexx", slug: "lisbon", name: "One", now: 1 });
  r.add({ id: "triptwoxx", slug: "porto", name: "Two", now: 2 });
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
