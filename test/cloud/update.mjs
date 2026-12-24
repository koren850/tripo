#!/usr/bin/env node
// Putting a new version of the Worker over an old one: what the trips there hold, the people signed in, their passkeys
// and an open socket all have to come through it.
//   BASE=https://… SETUP_SECRET=… DEPLOY=<command that deploys> TRIPS=<address>,<address> node test/cloud/update.mjs
// Only for a Worker with invented trips: the host's passkey and the owners' are replaced. Without TRIPS: a new, small trip.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  BASE,
  closeSockets,
  confirm,
  createPasskey,
  join,
  newHost,
  newTrip,
  ok,
  phone,
  signIn,
  socket,
} from "../api/helpers.mjs";

const step = (text) => console.log(`ok  ${text}`);
const hash = (x) => createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
const host = await newHost();
const names = (process.env.TRIPS || "").split(",").filter(Boolean);
const open = [];
if (!names.length) {
  const t = await newTrip(host, { name: "Update check" });
  for (let i = 0; i < 5; i++)
    ok(await t.api(t.owner, "PUT", `doc/places/p${i}`, { name: `Place ${i}`, cat: "food", lat: 38.71, lng: -9.14 }));
  open.push(t);
}
const all = ok(await host.get("/api/trips")).trips;
for (const slug of names) {
  const { id } = all.find((t) => t.slug === slug);
  const link = ok(await host.post(`/api/trips/${id}/owner-link`)).join;
  const owner = await join(phone(), link);
  owner.key = await createPasskey(owner, `/t/${id}/api`);
  open.push({ id, slug, owner, api: (p, m, path, b, h) => p.call(m, `/t/${id}/api/${path}`, b, h) });
}
/** Everything a trip answers about itself, short enough to compare. */
async function holds(t) {
  const { docs, epoch, seq, roster } = ok(await t.api(t.owner, "GET", "docs"));
  const { media } = ok(await t.api(t.owner, "GET", "media"));
  const people = ok(await t.api(t.owner, "GET", "people"));
  const history = ok(await t.api(t.owner, "GET", "activity?limit=500"));
  const { bytes, photos } = ok(await t.api(t.owner, "GET", "stats"));
  return {
    epoch,
    seq,
    bytes,
    photos,
    docs: docs.length,
    data: hash(docs.map((d) => [d.col, d.id, d.version, d.seq, d.data]).sort()),
    roster: hash(roster),
    media: hash(media.map((m) => m.id).sort()),
    photoFiles: media.length,
    people: hash(people.map((p) => [p.id, p.name, p.role]).sort()),
    history: hash(history.map((e) => [e.id, e.at, e.who, e.action, e.col, e.doc_id, e.version])),
    rows: history.length,
  };
}
const before = [];
for (const t of open) before.push(await holds(t));
const first = open[0];
const s = await socket(first.owner, first.id);
await s.until((m) => m.type === "hello");
let code = 0;
s.closed.then((c) => {
  code = c;
});
step(
  `before: ${open.map((t, i) => `${t.slug}: ${before[i].docs} documents, ${before[i].rows}${before[i].rows === 500 ? "+" : ""} history rows, ${before[i].photoFiles} photo files, ${(before[i].bytes / 1e6).toFixed(1)} MB`).join(" · ")}`,
);

const from = Date.now();
const d = spawnSync(process.env.DEPLOY, { shell: true, encoding: "utf8" });
assert.equal(d.status, 0, d.stderr);
console.log(d.stdout.trim().replace(/^/gm, "    "));
for (let i = 0; i < 60 && !code; i++) await new Promise((r) => setTimeout(r, 1000));
step(
  `the open socket ${code ? `was closed with ${code}` : "stayed open"} (${Math.round((Date.now() - from) / 1000)} s after the start)`,
);
await new Promise((r) => setTimeout(r, 5000)); // every data centre on the new version
for (const [i, t] of open.entries()) assert.deepEqual(await holds(t), before[i], t.slug);
step("after: every document, version, person, history row and photo as before; the owners are still signed in");
for (const t of open) {
  ok(await confirm(t.owner, `/t/${t.id}/api`, t.owner.key));
  const p = phone();
  ok(await signIn(p, t.owner.key));
  assert.equal(ok(await t.api(p, "GET", "docs")).me.role, "owner");
}
ok(await confirm(host, "/api/host", host.key));
assert.ok(ok(await host.get("/api/trips")).trips.length >= all.length);
step("the passkeys made before still work, for the owners and the host");
const s2 = await socket(first.owner, first.id);
await s2.until((m) => m.type === "hello");
ok(await first.api(first.owner, "PUT", "doc/places/after-update", { name: "After the update", cat: "food" }));
await s2.until((m) => m.type === "doc" && m.id === "after-update");
ok(await first.api(first.owner, "DELETE", "doc/places/after-update"));
step("a new socket hears of a new edit");
closeSockets();
console.log(`(${BASE})`);
