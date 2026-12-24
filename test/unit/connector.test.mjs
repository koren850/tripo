// What the connector tells an assistant agrees with the rules in the code, and a request that is too large is not read to
// its end. How the tools work: test/api/mcp.mjs.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { LIST_OPS } from "../../lib/merge.js";
import { PLACE_FIELDS, PLACE_TR_FIELDS } from "../../lib/schema.js";
import { MANY } from "../../worker/mcp/common.js";
import { describeField } from "../../worker/mcp/schemas.js";
import { mcp } from "../../worker/mcp/server.js";
import { sqliteDb } from "../../worker/trip/db.js";
import { createTrip } from "../../worker/trip/migrations.js";
import { write } from "../../worker/trip/store.js";

const db = sqliteDb(new DatabaseSync(":memory:"));
createTrip(db);
for (const [id, name, role] of [
  ["p-anna", "Anna", "owner"],
  ["p-bot", "Claude", "assistant"],
])
  db.run("INSERT INTO people (id, name, role, created_at) VALUES (?, ?, ?, 1)", id, name, role);

/** Send a body to the connector as the trip's assistant. @param {BodyInit} body @param {object} [more] */
const send = (body, more = {}) =>
  mcp(
    new Request("https://trips.example/mcp", /** @type {any} */ ({ method: "POST", body, duplex: "half" })),
    /** @type {any} */ ({
      db,
      actor: { id: "p-bot", name: "Claude", role: "assistant" },
      now: Date.now(),
      params: {},
      env: {},
      broadcast() {},
      ...more,
    }),
  );
const rpc = async (method, params) =>
  (await (await send(JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }))).json()).result;
const instructions = async () => (await rpc("tools/call", { name: "get_instructions" })).content[0].text;

test("the instructions name every field of a place, with the rule that the server applies", async () => {
  const text = await instructions();
  const lines = new Map([...text.matchAll(/^ {4}(\w+)(\*?)(?: \(([^)]*)\))?: (.*)$/gm)].map((m) => [m[1], m]));
  for (const [field, rule] of Object.entries(PLACE_FIELDS)) {
    if (["reels", "credits"].includes(field)) continue; // still taken, but there are better ways
    const line = lines.get(field);
    assert.ok(line, `${field} is not in the instructions`);
    const [, , star, takes = "", words] = line;
    assert.equal(star === "*", PLACE_TR_FIELDS.includes(field), `${field}: translated or not?`);
    assert.ok(rule.about && words.includes(rule.about), field);
    if (rule.values) assert.equal(takes, rule.values.map((v) => `"${v}"`).join("|"));
  }
  assert.equal(lines.get("bookPri")[3], `${PLACE_FIELDS.bookPri.min} to ${PLACE_FIELDS.bookPri.max}`);
  assert.equal(lines.get("crowdTimes")[3], `at most ${PLACE_FIELDS.crowdTimes.max} characters`);
  const aim = Number(/aim for (\d+) characters/.exec(lines.get("crowdTimes")[4])?.[1]);
  assert.ok(aim < PLACE_FIELDS.crowdTimes.max);
  assert.equal(lines.get("imgs")[3], `up to ${PLACE_FIELDS.imgs.max}`);
});

test("the instructions' other numbers and lists are the tools' own", async () => {
  const text = await instructions();
  const { tools } = await rpc("tools/list");
  const properties = (name) => tools.find((tool) => tool.name === name).inputSchema.properties;
  const { places } = properties("upsert_places");
  assert.equal(places.maxItems, MANY);
  assert.ok(text.includes(`upsert_places adds or changes up to ${MANY} places in one call`));
  assert.ok(text.includes(`for the fields ${PLACE_TR_FIELDS.join(", ")}`));
  const lists = /Lists \(([^)]*)\): to add/.exec(text)?.[1].split(", ");
  assert.deepEqual(
    lists,
    LIST_OPS.filter((field) => field !== "reels"),
  );
  // what a tool's schema says of a field is what the instructions say
  for (const [field, { description }] of Object.entries(properties("create_place").place.properties))
    if (description && !["extra", "tr", "stayType"].includes(field)) {
      assert.equal(description, describeField(field));
      assert.ok(text.includes(description), field);
    }
});

test("a request over the limit is refused as soon as it is too long, also without a length", async () => {
  let sent = 0;
  const endless = new ReadableStream({
    pull(controller) {
      sent += 50_000;
      controller.enqueue(new Uint8Array(50_000).fill(32));
    },
  });
  const refused = await send(endless);
  assert.equal(refused.status, 413);
  assert.match((await refused.json()).error.message, /too large/);
  assert.ok(sent < 1_000_000, `${sent} bytes were read`);
  assert.equal((await send(`"${"é".repeat(150_001)}"`)).status, 413, "bytes, not characters");
  const fits = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping", params: { x: "x".repeat(299_000) } });
  assert.equal((await send(fits)).status, 200);
});

test("only the calls after the first of a request are counted here: the object counted the request", async () => {
  let counted = 0;
  const call = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "list_places" } };
  const limit = () => ++counted > 1;
  const answers = await (await send(JSON.stringify([call, call, call]), { countAndCheck: limit })).json();
  assert.equal(counted, 2);
  assert.deepEqual(
    answers.map(({ result }) => !!result.isError),
    [false, false, true],
  );
  // the object gives it under its old name until the packages are merged
  const old = await (await send(JSON.stringify([call, call]), { tooMany: () => true })).json();
  assert.match(old[1].result.content[0].text, /rate_limited/);
});

test("a photo's place, a trip that is archived, importing or deleted: the assistant hears why", async () => {
  const owner = /** @type {const} */ ({ id: "p-anna", name: "Anna", role: "owner" });
  write(db, { actor: owner, col: "places", id: "cafe", mode: "create", body: { name: "Cafe Exemplo" } });
  const { setMeta } = await import("../../worker/trip/db.js");
  const ask = async () => {
    const { content, isError } = await rpc("tools/call", {
      name: "set_place_photo",
      arguments: { id: "cafe", url: "https://elsewhere.example/a.jpg" },
    });
    assert.ok(isError);
    return content[0].text;
  };
  setMeta(db, "status", "archived");
  assert.match(await ask(), /^read_only: /);
  setMeta(db, "status", "deleted");
  assert.match(await ask(), /^trip_deleted: /);
  setMeta(db, "status", "active");
  setMeta(db, "importing", "{}");
  assert.match(await ask(), /^read_only: /);
  setMeta(db, "importing", null);
  assert.match(await ask(), /Wikimedia Commons/);
});
