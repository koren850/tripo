// End-to-end test on two emulated phones (Anna + Ben, from the sample trip). Usage:
//   test/local.sh e2e    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/e2e.mjs)
// Needs playwright (npm i -D playwright && npx playwright install chromium). Writes test edits and undoes them.
import { chromium, devices } from "playwright";
import { readFileSync } from "node:fs";
// Tokens: TK/TT env vars, or TOKENS_FILE = a JSON file {"<token>":"Anna","<token>":"Ben"} (test/local.sh writes .tokens-sample.json).
const BASE = (process.env.BASE || "http://localhost:8788");
const byName = process.env.TOKENS_FILE ? Object.fromEntries(Object.entries(JSON.parse(readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k])) : {};
const TK = process.env.TK || byName.Anna, TT = process.env.TT || byName.Ben;
// waitForFunction needs eval, which the app's Content-Security-Policy forbids, so poll with evaluate instead.
const until = async (page, fn, arg, timeout = 10000) => { const end = Date.now() + timeout; while (Date.now() < end) { if (await page.evaluate(fn, arg).catch(() => false)) return true; await page.waitForTimeout(200); } return false; };
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const phone = devices["Pixel 7"];
const mk = async (tok) => {
  const ctx = await b.newContext({ ...phone });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => { console.log("PAGE ERROR", e.message); fails++; });
  p.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) console.log("console:", m.text()); });
  await p.goto(`${BASE}/join/${tok}`);
  if (!(await until(p, () => document.querySelectorAll("#scroll .card").length > 100, undefined, 30000))) console.log("load failed:", p.url(), (await p.content()).slice(0, 300));
  return { ctx, p };
};

// --- security ---
const anon = await b.newContext(); const ap = await anon.newPage();
let r = await ap.goto(BASE + "/"); ok("no link → private page (401)", r.status() === 401 && (await ap.content()).includes("private"));
const h = r.headers();
ok("security headers", !!h["content-security-policy"] && h["x-frame-options"] === "DENY" && h["referrer-policy"] === "no-referrer" && !!h["strict-transport-security"], h["content-security-policy"]?.slice(0, 40));
r = await ap.goto(BASE + "/api/docs"); ok("API locked without login", r.status() === 401);
r = await ap.goto(BASE + "/tiles/15/15544/12584.jpg"); ok("tiles/photos locked without login", r.status() === 401);
r = await ap.goto(BASE + "/join/not-a-real-token-123456"); ok("wrong link refused", r.status() === 403);

const K = await mk(TK), T = await mk(TT);
ok("Anna: places load", (await K.p.locator("#scroll .card").count()) > 100, `${await K.p.locator("#scroll .card").count()} cards`);
ok("pins drawn on canvas", (await K.p.evaluate(() => window.__pinPts().length)) > 100);
// cross-site write is refused even with the cookie
const csrfRes = await K.ctx.request.patch(`${BASE}/api/doc/places/pastelaria`, { headers: { Origin: "https://evil.example", "content-type": "application/json" }, data: { must: true } });
const csrf = csrfRes.status();
const wsRes = await K.ctx.request.get(`${BASE}/api/live`, { headers: { Origin: "https://evil.example", Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" } });
ok("cross-site live socket blocked", wsRes.status() === 403, String(wsRes.status()));
ok("cross-site write blocked (403, by the origin check)", csrf === 403, String(csrf));

// --- live: Anna changes, Ben sees it without any refresh ---
await K.p.waitForSelector(".livedot.on", { timeout: 15000 }); await T.p.waitForSelector(".livedot.on", { timeout: 15000 });
ok("live connection on both phones", true);
ok("presence: Anna sees Ben online", (await K.p.textContent(".livedot")).includes("Ben"));
const id = "pastelaria";
await T.p.evaluate((id) => document.querySelector(`[data-id="${id}"]`)?.click(), id);
await T.p.waitForSelector("#tMust");
const before = await T.p.textContent("#tMust");
const t0 = Date.now();
await K.p.evaluate((id) => document.querySelector(`[data-id="${id}"]`)?.click(), id);
await K.p.click("#tMust");
await until(T.p, (b) => document.querySelector("#tMust")?.textContent !== b, before, 10000).catch(() => {});
const ms = Date.now() - t0, after = await T.p.textContent("#tMust");
ok("Anna wishlists → Ben's screen updates live", before !== after, `${before} → ${after} in ${ms} ms`);
ok("Ben gets a notification", ((await T.p.textContent("#toast").catch(() => "")) || "").includes("Anna"));
await K.p.click("#tMust"); // undo
await until(T.p, (b) => document.querySelector("#tMust")?.textContent === b, before, 10000).catch(() => {});

// --- concurrent edits to different fields both survive ---
await Promise.all([
  K.p.evaluate(() => fetch("/api/doc/places/tasca", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ notes: "e2e-K" }) })),
  T.p.evaluate(() => fetch("/api/doc/places/tasca", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ hours: "e2e-T" }) })),
]);
const both = await K.p.evaluate(async () => { const j = await (await fetch("/api/docs?since=0")).json(); const d = j.docs.find((x) => x.id === "tasca").data; return d.notes === "e2e-K" && d.hours === "e2e-T"; });
ok("two people editing different fields at once: nothing lost", both);

// --- history + restore ---
const hist = await K.p.evaluate(async () => (await fetch("/api/activity?doc=tasca&imports=1")).json());
ok("history records who changed what", hist.some((e) => e.who === "Anna" && e.changes.notes) && hist.some((e) => e.who === "Ben" && e.changes.hours), `${hist.length} entries`);
const original = hist.find((e) => e.action === "import" || e.action === "create"); // the first version
const rr = await K.p.evaluate(async (entry) => (await fetch("/api/restore", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ entry }) })).json(), original.id);
const back = await K.p.evaluate(async () => { const j = await (await fetch("/api/docs?since=0")).json(); return j.docs.find((x) => x.id === "tasca").data; });
ok("restore puts the original version back", rr.ok && back.notes !== "e2e-K" && back.hours !== "e2e-T");
ok("the owner has one button for admin and history (no separate activity button)", await K.p.evaluate(() => !document.querySelector("#actBtn") && !!document.querySelector("#adminBtn")));
ok("others have the activity button", await T.p.evaluate(() => !!document.querySelector("#actBtn") && !document.querySelector("#adminBtn")));
await K.p.evaluate(() => document.querySelector("#adminBtn").click());
await K.p.waitForSelector("#at-history", { timeout: 10000 }); await K.p.evaluate(() => document.querySelector("#at-history").click());
await K.p.waitForSelector(".arow", { timeout: 10000 });
ok("activity screen lists changes with restore buttons", (await K.p.locator(".arow").count()) > 0 && (await K.p.locator("text=Restore this version").count()) > 0);

// --- offline ---
await K.p.evaluate(() => document.querySelector("#back").click());
await until(K.p, () => localStorage.getItem("pt.offline") === "1", undefined, 180000).catch(() => {});
const [cached, want] = await K.p.evaluate(async () => [(await (await caches.open("pt-media-v2")).keys()).length, Object.keys((await (await fetch("/api/media")).json()).media).length]);
ok("map tiles + photos saved for offline (the trip's whole offline list)", want > 50 && cached >= want, `${cached} of ${want} files`);
await K.ctx.setOffline(true);
await K.p.reload(); await until(K.p, () => document.querySelectorAll("#scroll .card").length > 100, undefined, 20000).catch(() => {});
ok("offline: app opens with all places", (await K.p.locator("#scroll .card").count()) > 100);
const tiles = await K.p.evaluate(() => [...document.querySelectorAll(".leaflet-tile")].filter((i) => i.complete && i.naturalWidth > 0).length);
ok("offline: map tiles show", tiles > 0, `${tiles}`);
const thumbs = await K.p.evaluate(async () => { const imgs = [...document.querySelectorAll("#scroll img.thumb")].slice(0, 6); await new Promise((r) => setTimeout(r, 800)); return imgs.filter((i) => i.complete && i.naturalWidth > 0).length; });
ok("offline: list photos show", thumbs >= 4, `${thumbs}/6`);
await K.p.evaluate(() => document.querySelector('[data-id="tasca"]')?.click());
await K.p.click("#tDone");
await K.p.waitForSelector(".syncdot.warn", { timeout: 5000 }).catch(() => {});
ok("offline edit shows 'will sync'", (await K.p.locator(".syncdot.warn").count()) === 1);
await K.ctx.setOffline(false); await K.p.evaluate(() => dispatchEvent(new Event("online")));
await K.p.waitForSelector(".syncdot.warn", { state: "detached", timeout: 15000 }).catch(() => {});
ok("back online: synced", (await K.p.locator(".syncdot.warn").count()) === 0);
await T.p.evaluate(() => document.querySelector("#back")?.click());
await T.p.evaluate(() => document.querySelector('[data-id="tasca"]')?.click());
await until(T.p, () => document.querySelector("#tDone")?.textContent?.includes("Done") && !document.querySelector("#tDone")?.textContent?.includes("Mark"), undefined, 10000).catch(() => {});
ok("offline edit reached Ben", (await T.p.textContent("#tDone")).trim() === "Done");
await K.p.click("#tDone"); await K.p.waitForTimeout(1500); // undo

console.log(fails ? `${fails} FAILED` : "ALL PASS");
await b.close();
process.exit(fails ? 1 : 0);
