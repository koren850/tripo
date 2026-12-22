// A phone that had the first version (offline copy in an IndexedDB store named "<city>-trip", with an edit not sent yet)
// opens the new version: the copy moves over, the waiting edit is still sent, the old store is removed.
// Runs on this computer against the local test trip (see test/new-trip.mjs for how to start it).
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = "http://localhost:8788";
const live = fs.readFileSync(".links-new-trip-local", "utf8").split("Test copy")[0];
const join = /\/join\/([\w-]+)/.exec(live)[1], mcpTok = /\/mcp\/([\w-]+)/.exec(live)[1];
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const mcp = async (name, args) => JSON.parse((await (await fetch(`${BASE}/mcp/${mcpTok}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) })).json()).result.content[0].text);
const b = await chromium.launch();
const c = await b.newContext({ ...devices["iPhone 15"], serviceWorkers: "block" }); const p = await c.newPage();
await p.goto(`${BASE}/join/${join}`); await p.waitForSelector("#scroll"); // signed in
const note = `waiting edit ${Date.now()}`;
// Turn this phone into an old one: only the old store, holding a copy and an unsent edit.
await p.evaluate(async (note) => {
  for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name);
  await new Promise((res, rej) => { const r = indexedDB.open("lisbon-trip"); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onerror = rej;
    r.onsuccess = () => { const tx = r.result.transaction("kv", "readwrite"), st = tx.objectStore("kv");
      st.put([{ key: "u1", kind: "patch", col: "places", id: "time-out-market", body: { note }, at: Date.now() }], "outbox.v2");
      st.put([], "docs.v2"); st.put(0, "seq.v2"); tx.oncomplete = () => { r.result.close(); res(); }; }; });
}, note);
await p.reload(); await p.waitForFunction(() => document.querySelectorAll("#scroll .card").length > 0, undefined, { timeout: 20000 });
// Sending takes as long as the server does (seconds on a cold local one): ask until it has arrived.
let place;
for (const end = Date.now() + 20000; ; await p.waitForTimeout(500)) {
  place = await mcp("get_place", { id: "time-out-market" });
  if (place.note === note || Date.now() > end) break;
}
ok("the edit made on the old version is sent", place.note === note, place.note);
const dbs = await p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
ok("the old store is gone, the new one is used", !dbs.includes("lisbon-trip") && dbs.includes("trip-map"), dbs.join(","));
await b.close();
console.log(fails ? `\n${fails} failed` : "\nall passed"); process.exit(fails ? 1 : 0);
