// An assistant of the whole site, over HTTP as Claude does it: the host makes its address, then it makes a trip from
// scratch, fills it, and the owner opens it. Invented places; a stand-in answers for the place search (PHOTON_URL).
import assert from "node:assert/strict";
import { createServer } from "node:http";
import test, { after } from "node:test";
import { BASE, ageChecks, confirm, createPasskey, join, newHost, newTrip, ok, phone } from "./helpers.mjs";

/* ---------- the place search ---------- */
const asked = [];
const photon = createServer((req, res) => {
  const q = new URL(String(req.url), BASE).searchParams.get("q") || "";
  asked.push(q);
  const n = Number(/\d+/.exec(q)?.[0] ?? 0);
  const [type, name] = q.startsWith("Lisbon") ? ["city", "Lisbon"] : ["house", q.split(",")[0]];
  const features = [
    {
      geometry: { coordinates: [-9.1366 + n / 1000, 38.7077 + n / 1000] },
      properties: { name, type, country: "Portugal", osm_key: "place", osm_value: type },
    },
  ];
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ features }));
});
await new Promise((done) =>
  photon.listen(Number(new URL(String(process.env.PHOTON_URL)).port), "127.0.0.1", () => done(0)),
);
after(() => {
  photon.close();
  photon.closeAllConnections();
});

/* ---------- the assistant ---------- */
const host = await newHost();
const bot = ok(await host.post("/api/assistants", {}));
let calls = 0;
const rpc = (token, method, params) =>
  phone().call("POST", `/mcp/${token}`, { jsonrpc: "2.0", id: ++calls, method, params }, { Origin: "" });
const tool = async (name, args = {}, token = bot.token) => {
  const { result, error } = ok(await rpc(token, "tools/call", { name, arguments: args }));
  assert.ok(result, JSON.stringify(error));
  const text = result.content.map((c) => c.text).join("\n");
  assert.ok(!result.isError, `${name}: ${text}`);
  return JSON.parse(result.content[0].text);
};

test("from one sentence to a trip on the owner's phone, in six calls", async () => {
  assert.match(ok(await rpc(bot.token, "initialize", {})).result.instructions, /TO MAKE A TRIP/);
  calls = 0;
  const made = await tool("create_trip", {
    name: "Lisbon with friends",
    destinations: ["Lisbon, Portugal"],
    center: { lat: 38.72, lng: -9.14 },
    start: "2027-04-10",
    end: "2027-04-14",
    tz: "Europe/Lisbon",
    owner: "Anna",
    travellers: ["Ben", "Carla"],
    languages: ["he"],
    brief: "Four friends, good food, viewpoints.",
  });
  const { trip } = made;
  assert.equal(trip, "lisbon-2027");
  const names = Array.from({ length: 20 }, (_, i) => `Example place ${i + 1}`);
  const spots = [];
  for (const queries of [names.slice(0, 10), names.slice(10)])
    spots.push(...(await tool("find_on_map", { trip, queries })).results);
  const places = spots.map(({ query, found }, i) => ({
    name: query,
    cat: ["sight", "food", "sweets", "activity"][i % 4],
    lat: found[0].lat,
    lng: found[0].lng,
    day: `2027-04-${10 + Math.floor(i / 4)}`,
    time: `${10 + (i % 4) * 3}:00`,
    must: i % 4 === 0,
    tr: { he: { about: "דוגמה" } },
    about: "An invented place",
  }));
  assert.equal((await tool("upsert_places", { trip, places })).created, 20);
  await tool("update_trip_brief", { trip, append: "Day 1: old town. Book the tram." });
  assert.equal(calls, 5, "and that is the whole trip");

  // the owner's link on a phone: a passkey, and everything is there
  const anna = await join(phone(), made.ownerLink);
  await createPasskey(anna, `/t/${ok(await anna.get("/api/me/trips")).trips[0].id}/api`);
  const [mine] = ok(await anna.get("/api/me/trips")).trips;
  assert.deepEqual([mine.slug, mine.name, mine.role, mine.city], [trip, "Lisbon with friends", "owner", "Lisbon"]);
  const { docs } = ok(await anna.get(`/t/${mine.id}/api/docs`));
  assert.equal(docs.filter((d) => d.col === "places").length, 20);
  const people = ok(await anna.get(`/t/${mine.id}/api/people`));
  assert.deepEqual(people.map((p) => [p.name, p.role]).sort(), [
    ["Anna", "owner"],
    ["Ben", "editor"],
    ["Carla", "editor"],
    ["Claude", "assistant"],
  ]);
  const claude = people.find((p) => p.role === "assistant");
  assert.deepEqual([claude.site, claude.connected], [true, true]);
  // she signs every assistant out, and lets this one in again: it gets no address of its own here
  ok(await anna.post(`/t/${mine.id}/api/admin/lockdown`, { assistants: true }));
  await assert.rejects(tool("list_places", { trip }), /unauthorized/);
  assert.deepEqual(ok(await anna.post(`/t/${mine.id}/api/people/${claude.id}/token`)), {
    person: { id: claude.id, name: "Claude" },
  });
  assert.equal((await tool("list_places", { trip })).places?.length > 0, true);
});

test("the address opens nothing else, and other keys don't open it", async () => {
  for (const token of ["site~short", `site~${"x".repeat(32)}`, `sites~${bot.token.slice(5)}`, `site~${bot.token}`])
    assert.ok([401, 404].includes((await rpc(token, "ping")).status), token);
  const bearer = { Authorization: `Bearer ${bot.token}` };
  const trip = await newTrip(host, { name: "Someone else's" });
  for (const path of ["/api/trips", "/api/host", "/api/assistants", `/t/${trip.id}/api/docs`])
    assert.equal((await phone().get(path, bearer)).status, 401, path);
  assert.equal((await phone().get("/mcp", bearer)).status, 405, "a token in the header is fine; GET is not");
  await assert.rejects(tool("list_places", { trip: trip.slug }), /no trip of yours/);
  await assert.rejects(tool("list_places", {}), /say which one/);
});

test("making and changing an address asks for the passkey again; removing one doesn't", async () => {
  if (!process.env.STATE) return;
  ageChecks(10 * 60_000);
  for (const [method, path, body] of [
    ["POST", "/api/assistants", { name: "Two" }],
    ["PATCH", `/api/assistants/${bot.id}`, { all_trips: true }],
    ["POST", `/api/assistants/${bot.id}/token`, {}],
  ])
    assert.equal((await host.call(method, path, body)).body.error, "passkey_needed", path);
  ok(await confirm(host, "/api/host", host.key));
  ok(await host.call("PATCH", `/api/assistants/${bot.id}`, { all_trips: true }));
  assert.equal((await tool("list_trips")).trips.length, 2);
  const [listed] = ok(await host.get("/api/assistants")).assistants;
  assert.deepEqual([listed.name, listed.trips, listed.all_trips, !!listed.last_used], ["Claude", 1, true, true]);
  ok(await host.call("DELETE", `/api/assistants/${bot.id}`));
  assert.equal((await rpc(bot.token, "ping")).status, 401);
});
test("only the stand-in was asked", () => assert.equal(asked.length, 21));
