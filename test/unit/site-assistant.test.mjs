// The connector of the whole site, on node:sqlite: making a trip from scratch in one call, working on it, and what an
// assistant may not do. The place search is a stand-in: nothing here asks the real one.
import assert from "node:assert/strict";
import test from "node:test";
import { SITE, install } from "./two-objects.mjs";
const { checkTripConfig } = await import("../../lib/shared.js");

/* ---------- the place search ---------- */
const spot = (name, lat, lng, more = {}) => ({
  geometry: { coordinates: [lng, lat] },
  properties: { name, country: "Portugal", type: "house", osm_key: "amenity", osm_value: "cafe", ...more },
});
const town = (name, lat, lng) =>
  spot(name, lat, lng, {
    type: "city",
    osm_key: "place",
    osm_value: "city",
    extent: [lng - 0.1, lat + 0.05, lng + 0.1, lat - 0.05],
  });
/** Words → what is found. */
const WORLD = {
  "Lisbon, Portugal": [spot("Lisbon Café", 50, 8), town("Lisbon", 38.7077, -9.1366)],
  "Porto, Portugal": [town("Porto", 41.1496, -8.611)],
  "Miradouro Exemplo, Lisboa": [spot("Miradouro Exemplo", 38.713, -9.134)],
  "Far Away Bar": [spot("Far Away Bar", 10, 10)],
};
let asked = [];
let answers = null; // a status, instead of what is found
globalThis.fetch = async (url) => {
  const { origin, searchParams } = new URL(String(url));
  assert.equal(origin, "https://photon.komoot.io");
  asked.push(searchParams.get("q"));
  if (answers) return new Response("no", { status: answers });
  return Response.json({ features: WORLD[searchParams.get("q")] || [] });
};

/* ---------- a site with an assistant ---------- */
async function start(options = {}) {
  asked = [];
  const site = await install();
  const made = await site.host("POST", "/api/assistants", { name: "Claude", ...options });
  assert.equal(made.status, 200, made.message);
  const bot = { id: made.id, token: made.token };
  const post = (body, token = bot.token) =>
    site.reg.fetch(new Request(`${SITE}/mcp/${token}`, { method: "POST", body: JSON.stringify(body) }));
  const rpc = async (method, params, token) =>
    (await (await post({ jsonrpc: "2.0", id: 1, method, params }, token)).json()).result;
  /** A tool's answer: {error, data: its first block (parsed), text: all of it}. */
  const call = async (name, args = {}, token = bot.token) => {
    const r = await rpc("tools/call", { name, arguments: args }, token);
    const [first] = r.content;
    let data = first.text;
    try {
      data = JSON.parse(first.text);
    } catch {
      /* a text */
    }
    return { error: !!r.isError, data, text: r.content.map((c) => c.text).join("\n") };
  };
  const db = (slug) => site.trip(site.reg.find(slug).id).db;
  const doc = (slug, id, col = "trip") =>
    JSON.parse(String(db(slug).all("SELECT data FROM docs WHERE col = ? AND id = ?", col, id)[0]?.data ?? "null"));
  return { site, bot, post, rpc, call, db, doc };
}
const LISBON = {
  name: "Lisbon with friends",
  destinations: ["Lisbon, Portugal"],
  start: "2027-04-10",
  end: "2027-04-15",
  tz: "Europe/Lisbon",
};

test("one call makes a whole trip: map, dates, people, languages, brief, the owner's link and how to go on", async () => {
  const { call, db, doc, site } = await start();
  const r = await call("create_trip", {
    ...LISBON,
    owner: "Anna",
    travellers: ["Ben", "דנה"],
    languages: ["he", "en"],
    brief: "Flight lands at 14:00.",
  });
  assert.ok(!r.error, r.text);
  assert.deepEqual([r.data.trip, r.data.isNew, r.data.address], ["lisbon-2027", true, `${SITE}/lisbon-2027/`]);
  assert.match(r.data.ownerLink, /^https:\/\/trips\.example\/join\/[a-z2-7]{16}~/);
  assert.equal(r.data.map[0].kind, "city", "the town, not the café of that name");
  assert.match(r.text, /PLACE SCHEMA/, "get_instructions needn't be asked");
  const { updatedAt: _at, updatedBy: _by, ...config } = doc("lisbon-2027", "config");
  assert.equal(checkTripConfig(config), null);
  assert.deepEqual(
    [config.title, config.city, config.start, config.end, config.tz, config.center],
    ["Lisbon with friends", "Lisbon", LISBON.start, LISBON.end, LISBON.tz, { lat: 38.7077, lng: -9.1366 }],
  );
  assert.deepEqual(config.assistant, { delete: true, settings: true });
  assert.equal(doc("lisbon-2027", "brief").text, "Flight lands at 14:00.");
  const { name, strings } = doc("lisbon-2027", "he", "i18n");
  assert.deepEqual([name, strings], ["עברית", {}]);
  const people = db("lisbon-2027").all("SELECT name, role, lang, owner_until FROM people ORDER BY rowid");
  assert.deepEqual(
    people.map((p) => [p.name, p.role, p.lang, !!p.owner_until]),
    [
      ["Anna", "viewer", "he", true], // an owner once the passkey is there
      ["Claude", "assistant", "en", false],
      ["Ben", "editor", "en", false],
      ["דנה", "editor", "en", false],
    ],
  );
  const { log } = await site.host("GET", "/api/host");
  assert.deepEqual([log[0].action, log[0].detail], ["assistant made a trip", "Lisbon with friends: Claude"]);
});

test("then places with days, found on the map first", async () => {
  const { call, doc } = await start();
  await call("create_trip", LISBON);
  const trip = "lisbon-2027";
  const found = await call("find_on_map", { trip, queries: ["Miradouro Exemplo, Lisboa", "Nowhere", "Far Away Bar"] });
  const [view, none, far] = found.data.results;
  assert.deepEqual([view.found[0].lat, view.found[0].lng, view.found[0].outsideMap], [38.713, -9.134, undefined]);
  assert.deepEqual([none.found, far.found[0].outsideMap], [[], true]);
  assert.match(found.text, /Nothing found for some/);
  const { lat, lng } = view.found[0];
  const added = await call("upsert_places", {
    trip,
    places: [{ name: "Miradouro Exemplo", cat: "sight", lat, lng, day: "2027-04-11", time: "18:30", must: true }],
  });
  assert.equal(added.data.created, 1, added.text);
  const place = doc(trip, "miradouro-exemplo", "places");
  assert.deepEqual([place.day, place.time, place.by], ["2027-04-11", "18:30", "assistant"]);
  assert.match((await call("get_activity", { trip })).text, /"who":"Claude"/);
  // the trip by its whole link, and by its id
  assert.ok(!(await call("list_places", { trip: `${SITE}/lisbon-2027/#list` })).error);
});

test("asked again, it finds the trip it made; a deleted one doesn't come back", async () => {
  const { call, site, doc } = await start();
  const first = await call("create_trip", LISBON);
  const again = await call("create_trip", { ...LISBON, brief: "Something else" });
  assert.deepEqual([again.data.trip, again.data.isNew], ["lisbon-2027", false]);
  assert.notEqual(again.data.ownerLink, first.data.ownerLink);
  assert.equal(doc("lisbon-2027", "brief"), null, "nothing is changed");
  assert.equal(site.listed().length, 1);
  // its owner is in it
  const [id] = site.listed();
  site
    .trip(id)
    .db.run(
      "INSERT INTO passkeys (id, person_id, handle, public_key, alg, created_at) VALUES ('k', 'p', 'h', x'00', -7, 1)",
    );
  const later = await call("create_trip", LISBON);
  assert.deepEqual([later.error, later.data.isNew, later.data.ownerLink], [false, false, undefined]);
  assert.match(later.text, /made before/);
  // another name is another trip
  assert.equal((await call("create_trip", { ...LISBON, name: "Lisbon again" })).data.trip, "lisbon-2027-2");
  assert.equal((await site.host("DELETE", `/api/trips/${id}`)).ok, true);
  const fresh = await call("create_trip", LISBON);
  assert.deepEqual([fresh.data.isNew, fresh.data.trip === "lisbon-2027"], [true, false]);
});

test("a call that got lost on its way to the trip still ends in one trip", async () => {
  for (const how of [["there"], ["back"], ["there", "there"], ["back", "there"]]) {
    const { call, site } = await start();
    site.lose = (_from, method) => (method === "create" && how.length ? how.shift() : null);
    let r = await call("create_trip", LISBON);
    if (r.error) r = await call("create_trip", LISBON);
    assert.ok(!r.error, r.text);
    assert.deepEqual([site.listed().length, site.made()], [1, site.listed()]);
  }
});

test("several towns, a road trip, and a place the search doesn't know", async () => {
  const { call, doc } = await start();
  const both = await call("create_trip", {
    name: "North and south",
    destinations: ["Lisbon, Portugal", "Porto, Portugal"],
    template: "road",
  });
  assert.ok(!both.error, both.text);
  const { center, bounds, city, travel, preset } = doc(both.data.trip, "config");
  assert.deepEqual([center.lat, city, travel, preset], [38.7077, "Lisbon, Porto", "drive", "road"]);
  assert.ok(bounds[0][0] < 38.7 && bounds[1][0] > 41.2, JSON.stringify(bounds));
  const nowhere = await call("create_trip", { name: "Hidden", destinations: ["Atlantis"] });
  assert.ok(nowhere.error && /Nothing found for "Atlantis", so nothing was made/.test(nowhere.text));
  // with a position the trip is made all the same, and the assistant is told
  const at = { lat: 36, lng: -20 };
  const by = await call("create_trip", { name: "Hidden", destinations: ["Atlantis", "Porto, Portugal"], center: at });
  const hidden = doc(by.data.trip, "config");
  assert.deepEqual([hidden.center, hidden.city, by.data.notFoundOnMap], [at, "Atlantis, Porto", ["Atlantis"]]);
  // a place of that name on the other side of the earth is not the one
  const other = await call("create_trip", { ...LISBON, center: { lat: 43.1, lng: -88.1 } });
  assert.deepEqual([doc(other.data.trip, "config").center.lat, other.data.notFoundOnMap], [43.1, ["Lisbon, Portugal"]]);
});

test("what can't be right makes nothing, and says why", async () => {
  const { call, site } = await start();
  for (const [args, why] of [
    [{}, /name: 1 to 60/],
    [{ name: "x".repeat(61) }, /name: 1 to 60/],
    [{ destinations: undefined }, /destinations/],
    [{ destinations: [] }, /destinations/],
    [{ destinations: "Lisbon" }, /destinations/],
    [{ start: "10 April" }, /start: YYYY-MM-DD/],
    [{ end: "2027-04-01" }, /end is before start/],
    [{ tz: "Lisbon" }, /unknown time zone/],
    [{ template: "party" }, /template: one of/],
    [{ units: "feet" }, /units/],
    [{ languages: ["Hebrew"] }, /languages/],
    [{ center: "here" }, /center: \{lat, lng\}/],
    [{ owner: "Claude" }, /name: choose another/],
    [{ owner: "Anna", travellers: ["anna"] }, /travellers: "anna": someone here already has this name/],
    [{ travellers: ["<b>"] }, /travellers: "<b>": name: 1 to 40/],
    [{ brief: 5 }, /brief/],
  ]) {
    const r = await call("create_trip", Object.keys(args).length ? { ...LISBON, ...args } : {});
    assert.ok(r.error && why.test(r.text), `${JSON.stringify(args)}: ${r.text}`);
    assert.deepEqual([site.listed(), site.made()], [[], []], JSON.stringify(args));
  }
});

test("only its own trips, unless the host says otherwise; the trip's people see it and can take it out", async () => {
  const { site, bot, call, db } = await start();
  await site.make("request-1", { slug: "porto-2027", name: "Porto" });
  const id = site.reg.find("porto-2027").id;
  const none = await call("list_places", { trip: "porto-2027" });
  assert.ok(none.error && /no trip of yours has this address.*have none yet/.test(none.text), none.text);
  assert.deepEqual((await call("list_trips")).data, { trips: [] });
  assert.equal(db("porto-2027").all("SELECT COUNT(*) n FROM people WHERE role = 'assistant'")[0].n, 0);

  assert.equal((await site.host("PATCH", `/api/assistants/${bot.id}`, { all_trips: true })).status, 200);
  assert.deepEqual((await call("list_trips")).data.trips, [
    { trip: "porto-2027", name: "Porto", address: `${SITE}/porto-2027/` },
  ]);
  assert.ok(!(await call("list_places", { trip: "porto-2027" })).error);
  const { listPeople, removePerson, renewAssistant, restorePerson } = await import("../../worker/trip/people.js");
  const list = () => /** @type {any[]} */ (listPeople(db("porto-2027"), true, Date.now()));
  const inTrip = list().find((p) => p.role === "assistant");
  assert.deepEqual([inTrip.name, inTrip.site, inTrip.connected, !!inTrip.last_used], ["Claude", true, true, true]);
  // someone else's trip: what its owner allows, as for any assistant
  const refused = await call("update_trip_config", { trip: "porto-2027", city: "Braga" });
  assert.ok(refused.error && /owner_only/.test(refused.text));

  const by = { id: "o", name: "Anna" };
  const at = { by, now: Date.now(), id: inTrip.id };
  assert.ok("ok" in removePerson(db("porto-2027"), at));
  assert.match((await call("list_places", { trip: "porto-2027" })).text, /unauthorized/);
  assert.ok("ok" in restorePerson(db("porto-2027"), at));
  assert.match((await call("list_places", { trip: "porto-2027" })).text, /unauthorized/, "it has to be let in again");
  assert.ok("ok" in renewAssistant(db("porto-2027"), { ...at, tokenHash: "not used" }));
  assert.ok(!(await call("list_places", { trip: "porto-2027" })).error);

  await site.host("PATCH", `/api/trips/${id}`, { status: "archived" });
  assert.equal((await call("list_trips")).data.trips[0].archived, true);
  assert.ok(!(await call("list_places", { trip: "porto-2027" })).error);
  assert.match((await call("update_trip_brief", { trip: "porto-2027", append: "x" })).text, /read_only/);
  await site.host("DELETE", `/api/trips/${id}`);
  assert.match((await call("list_places", { trip: "porto-2027" })).text, /none yet/);
});

test("a trip that takes no changes: a new assistant doesn't get in, not even to read", async () => {
  const { site, call, db } = await start({ all_trips: true });
  const { id } = await site.make("request-1", { slug: "porto-2027" });
  const people = () => db("porto-2027").all("SELECT id FROM people").length;
  const before = people();
  await site.host("PATCH", `/api/trips/${id}`, { status: "archived" });
  const refused = await call("list_places", { trip: "porto-2027" });
  assert.ok(refused.error && /^read_only: you were never/.test(refused.text), refused.text);
  assert.equal(people(), before);
  await site.host("PATCH", `/api/trips/${id}`, { status: "active" });
  db("porto-2027").run("INSERT INTO meta (k, v) VALUES ('importing', '{}')");
  assert.match((await call("list_places", { trip: "porto-2027" })).text, /^read_only/);
  assert.equal(people(), before);
  db("porto-2027").run("DELETE FROM meta WHERE k = 'importing'");
  assert.ok(!(await call("list_places", { trip: "porto-2027" })).error);
  assert.equal(people(), before + 1);
});

test("a pile of searches is refused at once, and leaves nothing in the queue", async (t) => {
  // a copy of its own, with a queue of its own, and a clock that this test moves
  const { findPlaces } = await import(`../../worker/find.js?${"queue"}`);
  t.mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  asked = [];
  const all = Array.from({ length: 200 }, () => findPlaces("Far Away Bar"));
  const results = [];
  for (const one of all) one.then((r) => results.push(r));
  await new Promise(setImmediate);
  assert.equal(results.filter((r) => r.problem === "busy").length, 184, "16 may wait: none for longer than 15 s");
  for (let s = 0; s < 16; s++) {
    t.mock.timers.tick(1000);
    await new Promise(setImmediate);
  }
  await Promise.all(all);
  assert.equal(asked.length, 16);
  assert.ok((await findPlaces("Far Away Bar")).found, "and then it answers again");
});

test("a trip that has a Claude already: the second one gets a number", async () => {
  const { site, call, db } = await start({ all_trips: true });
  await site.make("request-1", { slug: "porto-2027" });
  const { addPerson } = await import("../../worker/trip/people.js");
  const by = { id: "o", name: "Anna" };
  addPerson(db("porto-2027"), { by, now: 1, name: "Claude", role: "assistant", tokenHash: "h" });
  await call("list_places", { trip: "porto-2027" });
  const names = db("porto-2027").all("SELECT name FROM people WHERE role = 'assistant' ORDER BY rowid");
  assert.deepEqual(
    names.map((p) => p.name),
    ["Claude", "Claude 2"],
  );
});

test("an address that was renewed or removed ends at once, also in the middle of a call", async () => {
  const { site, bot, call, post } = await start();
  const body = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  assert.equal((await post(body, `site~${"x".repeat(32)}`)).status, 401);
  const renewed = await site.host("POST", `/api/assistants/${bot.id}/token`, {});
  assert.equal((await post(body)).status, 401);
  assert.equal((await post(body, renewed.token)).status, 200);
  // removed while the place search is asked
  const real = globalThis.fetch;
  globalThis.fetch = async (...args) => {
    await site.host("DELETE", `/api/assistants/${bot.id}`);
    return real(...args);
  };
  const r = await call("create_trip", LISBON, renewed.token);
  globalThis.fetch = real;
  assert.ok(r.error && /disconnected; nothing was made/.test(r.text), r.text);
  assert.deepEqual([site.listed(), (await post(body, renewed.token)).status], [[], 401]);
});

test("the setup secret ends every address, as the page says", async () => {
  const { site, post } = await start();
  const { endAssistants } = await import("../../worker/host/assistants.js");
  endAssistants(site.reg);
  assert.equal((await post({ jsonrpc: "2.0", id: 1, method: "ping" })).status, 401);
});

test("what the host can make: a name, at most five, no two alike", async () => {
  const { site } = await start();
  const add = (name) => site.host("POST", "/api/assistants", { name });
  assert.equal((await add("claude")).error, "exists");
  assert.equal((await add("<b>")).error, "invalid_field");
  for (const name of ["Two", "Three", "Four", "Five"]) assert.equal((await add(name)).status, 200);
  assert.match((await add("Six")).message, /at most 5/);
  const { assistants } = await site.host("GET", "/api/assistants");
  assert.deepEqual([assistants.length, assistants[0].all_trips, assistants[0].trips], [5, false, 0]);
  assert.ok(!JSON.stringify(assistants).includes("hash"));
});

test("the list of tools: every one of a trip, with the trip it is for, and nothing of a certain trip", async () => {
  const { rpc } = await start();
  const { TOOLS } = await import("../../worker/mcp/server.js");
  const { tools } = await rpc("tools/list");
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["create_trip", "list_trips", ...Object.keys(TOOLS)],
  );
  for (const { name, description, inputSchema } of tools.slice(2)) {
    assert.equal(inputSchema.required[0], "trip", name);
    assert.ok(inputSchema.properties.trip && !/For this trip only/.test(description), name);
  }
  const { cat, extra } = tools.find((tool) => tool.name === "create_place").inputSchema.properties.place.properties;
  assert.deepEqual([cat.enum, cat.type, extra.properties], [undefined, "string", undefined]);
  const { instructions } = await rpc("initialize", { protocolVersion: "2025-06-18" });
  for (const [name] of instructions.matchAll(/\b[a-z]+_[a-z_]+\b/g))
    assert.ok(
      tools.some((tool) => tool.name === name),
      name,
    );
});

test("more new trips than anybody needs in a day are refused; so is a search that wants a rest", async () => {
  const { call, site } = await start();
  answers = 429;
  const busy = await call("create_trip", LISBON);
  answers = null;
  assert.ok(busy.error && /can't be asked right now, so nothing was made/.test(busy.text));
  assert.deepEqual(site.listed(), []);
  const { mayTry } = site.reg;
  site.reg.mayTry = (key, ...more) => !key.startsWith("create ") && mayTry.call(site.reg, key, ...more);
  assert.match((await call("create_trip", LISBON)).text, /rate_limited: at most 30/);
});
