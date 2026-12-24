// The front door with stand-ins for the trips and the Registry: what it does when one of them fails.
import assert from "node:assert/strict";
import test from "node:test";
import "./workers-stub.mjs";

const { default: worker } = await import("../../worker/index.js");
const secret = "s".repeat(32);
const broken = async () => {
  throw new Error("this data is of a newer version");
};
const card = (id, more) => async () => ({ id, status: "active", name: `Trip ${id}`, renew: false, ...more });

/** GET /api/me/trips with a cookie for each of these trips. @param {Record<string, () => Promise<any>>} cards */
async function list(cards, addresses = async (ids) => Object.fromEntries(ids.map((id) => [id, `at-${id}`]))) {
  const env = {
    TRIP: { idFromName: (id) => id, get: (id) => ({ card: cards[id] }) },
    REGISTRY: { idFromName: () => 1, get: () => ({ addresses }) },
  };
  const cookie = Object.keys(cards)
    .map((id) => `__Host-tm_${id}=${id}~${secret}`)
    .join("; ");
  const log = console.error;
  console.error = () => {};
  try {
    const res = await worker.fetch(
      new Request("https://trips.example/api/me/trips", { headers: { Cookie: cookie } }),
      /** @type {any} */ (env),
    );
    return { status: res.status, body: await res.json(), cookies: res.headers.getSetCookie() };
  } finally {
    console.error = log;
  }
}

test("a trip that fails doesn't hide the others, nor lose their renewed cookies", async () => {
  const r = await list({
    tripgood: card("tripgood", { renew: true }),
    tripbad1: broken,
    tripgone: async () => null,
    tripfine: card("tripfine"),
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, {
    trips: [
      { id: "tripgood", status: "active", name: "Trip tripgood", slug: "at-tripgood" },
      { id: "tripbad1", status: "unavailable" }, // not left out like tripgone, whose cookie doesn't work; no address, as nothing checked the cookie
      { id: "tripfine", status: "active", name: "Trip tripfine", slug: "at-tripfine" },
    ],
  });
  assert.deepEqual(
    r.cookies.map((c) => c.split("=")[0]),
    ["__Host-tm_tripgood"],
  );
});

test("only failing trips: still a list; no Registry: 503, and the app keeps what it has", async () => {
  assert.deepEqual((await list({ tripbad1: broken })).body, { trips: [{ id: "tripbad1", status: "unavailable" }] });
  const r = await list({ tripgood: card("tripgood") }, broken);
  assert.deepEqual([r.status, r.body], [503, { error: "unavailable" }]);
});

test("invented cookies wake no trip: only those the Registry knows are asked", async () => {
  const asked = [];
  const cards = Object.fromEntries(
    ["triptrue", ...Array.from({ length: 39 }, (_, i) => `invented${i}`)].map((id) => [
      id,
      async () => {
        asked.push(id);
        return id === "triptrue" ? card(id)() : null;
      },
    ]),
  );
  const r = await list(cards, async () => ({ triptrue: "at-triptrue" }));
  assert.deepEqual([asked, r.body.trips.map((t) => t.id)], [["triptrue"], ["triptrue"]]);
});
