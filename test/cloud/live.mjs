#!/usr/bin/env node
// What only shows on a deployed Worker: sockets over a long silence (the object sleeps), many phones pressing Join at one
// moment, a passkey check that gets old by itself, unknown trips, and the connector.
//   BASE=https://… SETUP_SECRET=… node test/cloud/live.mjs        about 6 minutes, 100 requests; invented people only
import assert from "node:assert/strict";
import { addPerson, closeSockets, confirm, newHost, newTrip, ok, phone, socket } from "../api/helpers.mjs";

const says = (r, status, error) => assert.deepEqual([r.status, r.body?.error], [status, error], r.text.slice(0, 200));
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const step = (text) => console.log(`ok  ${text}`);
const start = Date.now();
const host = await newHost();
const t = await newTrip(host, { name: "Live check" });
const confirmed = Date.now();
const cleo = await addPerson(t, "Cleo", "editor");
const one = await socket(t.owner, t.id, { people: true });
const two = await socket(cleo, t.id);
await two.until((m) => m.type === "hello");

const { join } = ok(await t.api(t.owner, "POST", "people", { name: "Dan", role: "member" }));
const at = new URL(join).pathname;
const all = await Promise.all(Array.from({ length: 12 }, () => phone().call("POST", at, new URLSearchParams())));
assert.deepEqual(all.map((r) => r.status).sort(), [303, ...Array(11).fill(404)]);
step("one invitation, 12 phones at the same moment: one gets in");
const group = new URL(ok(await t.api(t.owner, "POST", "invites", { role: "viewer", max_uses: 3 })).join).pathname;
const many = await Promise.all(
  Array.from({ length: 10 }, (_, i) => phone().call("POST", group, new URLSearchParams({ name: `Guest ${i}` }))),
);
assert.equal(many.filter((r) => r.status === 303).length, 3);
step("a group link for 3, 10 phones at the same moment: 3 get in");

for (const seconds of [15, 100]) {
  await sleep(seconds);
  two.ws.send("ping");
  await two.until((m) => m.type === "pong");
  const name = `Cafe ${seconds}`;
  const before = Date.now();
  ok(await t.api(t.owner, "PUT", `doc/places/cafe${seconds}`, { name, cat: "food" }));
  for (const s of [one, two]) await s.until((m) => m.type === "doc" && m.data.name === name);
  ok(await t.api(cleo, "PATCH", `doc/places/cafe${seconds}`, { done: true }));
  await one.until((m) => m.type === "doc" && m.data.done && m.byId === cleo.id);
  step(
    `${seconds} s of silence: a ping is answered, and changes arrive both ways (${Date.now() - before} ms for both)`,
  );
}
two.ws.send("people:on");
await two.until((m) => m.type === "presence" && m.online.length === 2);
ok(await t.api(t.owner, "POST", `people/${cleo.id}/signout`));
await two.until((m) => m.type === "signedout");
says(await t.api(cleo, "GET", "docs"), 401, "unauthorized");
step("after the sleep the sockets still know whose they are: who is here, and signing one person out");

const bot = await addPerson(t, "Helper", "assistant");
const mcp = (token, method, params) =>
  phone().post(
    "/mcp",
    { jsonrpc: "2.0", id: 1, method, params },
    { Authorization: `Bearer ${token}`, Origin: "https://claude.example" },
  );
assert.equal(
  ok(
    await mcp(bot.token, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "check", version: "1" },
    }),
  ).result.protocolVersion,
  "2025-06-18",
);
const made = ok(
  await mcp(bot.token, "tools/call", {
    name: "create_place",
    arguments: { place: { name: "By the assistant", cat: "food", lat: 38.7, lng: -9.1 } },
  }),
);
assert.ok(!made.result.isError, JSON.stringify(made).slice(0, 300));
await one.until((m) => m.type === "doc" && m.data.name === "By the assistant");
const { token } = ok(await t.api(t.owner, "POST", `people/${bot.id}/token`));
assert.equal((await mcp(bot.token, "tools/list")).status, 401);
ok(await mcp(token, "tools/list"));
step("the connector: a place it makes reaches open phones; a new token ends the old one");

const id = "nosuchtripatall";
const key = `${id}~${"s".repeat(32)}`;
const p = phone({ [`__Host-tm_${id}`]: key });
says(await p.get(`/t/${id}/api/docs`), 404, "not_found");
says(await phone().post("/mcp", {}, { Authorization: `Bearer ${key}` }), 404, "not_found");
assert.equal((await p.get(`/join/${key}`)).status, 404);
assert.deepEqual(ok(await p.get("/api/me/trips")), { trips: [] });
step("an unknown trip: 404");

await sleep(Math.max(0, 5 * 60 + 10 - (Date.now() - confirmed) / 1000));
says(await t.api(t.owner, "GET", "export"), 403, "passkey_needed");
says(await t.api(t.owner, "DELETE", `people/${bot.id}`), 403, "passkey_needed");
says(await host.call("DELETE", `/api/trips/${t.id}`), 403, "passkey_needed");
ok(await confirm(t.owner, `/t/${t.id}/api`, t.owner.key));
ok(await t.api(t.owner, "DELETE", `people/${bot.id}`));
assert.equal((await mcp(token, "tools/list")).status, 401);
one.ws.send("ping");
await one.until((m) => m.type === "pong");
step(
  `more than 5 minutes after the passkey: asked for again, then it works (${Math.round((Date.now() - start) / 1000)} s in all)`,
);
closeSockets();
