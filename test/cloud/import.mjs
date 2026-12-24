#!/usr/bin/env node
// Import an archive into a new trip on a deployed Worker with the real command, timing every request:
//   BASE=https://… SETUP_SECRET=… node test/cloud/import.mjs <archive.zip> <new private folder>
// KILL_AFTER=<n>: the command is killed after n photo requests, and run again.
// Invented data only: it makes a trip there. What it leaves in the folder (cookies, passkeys) opens that trip.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, openAsBlob, readFileSync, writeFileSync } from "node:fs";
import { join as path, resolve } from "node:path";
import { openArchive, unpack } from "../../lib/archive.js";
import { BASE, newHost, newTrip, ok } from "../api/helpers.mjs";

const [zip, dir] = process.argv.slice(2);
mkdirSync(dir, { recursive: true, mode: 0o700 });
const at = (f) => path(resolve(dir), f);
const priv = { mode: 0o600 };
const host = await newHost();
const t = await newTrip(host, { name: "Cloud check", owner: "Me" });
const { token } = ok(await t.api(t.owner, "POST", "import/token"));
writeFileSync(at("token"), token, priv);
// the real command, with a fetch that notes how long each request took
writeFileSync(
  at("time.mjs"),
  `import { appendFileSync } from "node:fs"; const f = globalThis.fetch;
globalThis.fetch = async (u, i) => { const t = Date.now(), n = i?.body?.byteLength ?? i?.body?.length ?? 0; let s = 0, e; try { const r = await f(u, i); s = r.status; return r; } catch (x) { e = x; throw x; }
  finally { appendFileSync(${JSON.stringify(at("requests.ndjson"))}, JSON.stringify({ ms: Date.now() - t, bytes: n, status: s, error: e?.message, step: typeof i?.body === "string" ? JSON.parse(i.body).step : "photos" }) + "\\n"); } };`,
);
const start = Date.now();
const photosSent = () => {
  try {
    return readFileSync(at("requests.ndjson"), "utf8").split('"photos"').length - 1;
  } catch {
    return 0;
  }
};
const run = (killAfter) =>
  new Promise((r) => {
    const child = spawn(
      process.execPath,
      ["--import", at("time.mjs"), "scripts/import-trip.mjs", BASE, zip, at("token")],
      { stdio: ["ignore", "inherit", "inherit"] },
    );
    const watch = setInterval(() => {
      if (killAfter && photosSent() >= killAfter) child.kill("SIGKILL");
    }, 50);
    child.on("close", (code, signal) => {
      clearInterval(watch);
      r(signal || code);
    });
  });
if (process.env.KILL_AFTER) {
  assert.equal(await run(Number(process.env.KILL_AFTER)), "SIGKILL");
  assert.equal(
    (await t.api(t.owner, "PUT", "doc/places/early", { name: "Early", cat: "food" })).body.error,
    "read_only",
    "no edits in the middle of an import",
  );
  console.log(`killed after ${photosSent()} photo requests; again`);
}
const code = await run(0);
console.log(`import: exit ${code}, ${((Date.now() - start) / 1000).toFixed(1)} s`);
const reqs = readFileSync(at("requests.ndjson"), "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l));
for (const step of new Set(reqs.map((r) => r.step))) {
  const s = reqs.filter((r) => r.step === step);
  const ms = s.map((r) => r.ms).sort((a, b) => a - b);
  console.log(
    `${step}: ${s.length} requests, ${(s.reduce((a, r) => a + r.bytes, 0) / 1e6).toFixed(1)} MB, median ${ms[ms.length >> 1]} ms, longest ${ms.at(-1)} ms, statuses ${[...new Set(s.map((r) => r.status || r.error))].join(" ")}`,
  );
}
writeFileSync(
  at("state.json"),
  JSON.stringify({
    id: t.id,
    slug: t.slug,
    owner: Object.fromEntries(t.owner.jar),
    host: Object.fromEntries(host.jar),
  }),
  priv,
);
assert.equal(code, 0);

// every photo back out, byte for byte, as a phone fetches them; then every document
const archive = await openArchive(await openAsBlob(zip));
const want = new Map(archive.media.map((m) => [m.id, m.sha256]));
const todo = new Set(want.keys());
let packs = 0;
const from = Date.now();
while (todo.size) {
  const r = await fetch(`${BASE}/t/${t.id}/api/pack`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: t.owner.cookie(), origin: BASE },
    body: JSON.stringify({ ids: [...todo].slice(0, 200) }),
  });
  assert.equal(r.status, 200);
  packs++;
  for (const { head, bytes } of unpack(await r.arrayBuffer())) {
    assert.ok(!head.missing);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), want.get(head.id));
    todo.delete(head.id);
  }
}
console.log(`photos: ${want.size} identical, in ${packs} packs, ${((Date.now() - from) / 1000).toFixed(1)} s`);
for (const id of [...want.keys()].slice(0, 6)) {
  const r = await fetch(`${BASE}/t/${t.id}/api/blob/${id}`, { headers: { cookie: t.owner.cookie() } });
  assert.equal(r.headers.get("content-type"), "image/jpeg");
  assert.equal(
    createHash("sha256")
      .update(Buffer.from(await r.arrayBuffer()))
      .digest("hex"),
    want.get(id),
  );
}
const all = ok(await t.api(t.owner, "GET", "docs"));
assert.deepEqual(
  [all.me.name, all.me.role, all.docs.filter((d) => d.col === "places" && !d.deleted).length],
  ["Anna", "owner", archive.docs.filter((d) => d.col === "places").length],
);
const stats = ok(await t.api(t.owner, "GET", "stats"));
console.log(`documents: ${all.docs.length}; ${(stats.bytes / 1e6).toFixed(1)} MB counted by the trip`);
