// Admin (owner only): the admin screen and its tabs, adding people with a role, new links that make the old one say
// "expired, ask <owner>", signing devices out with a new link, deleting places (owner only, brought back from history),
// and trip settings (form + raw, checked by the server). Runs on the test copy.
//   test/local.sh admin    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/admin.mjs)
import { chromium, devices } from "playwright"; import fs from "fs";
const BASE = (process.env.BASE || "http://localhost:8788"), T = Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"))).map(([k, v]) => [v, k]));
let fails = 0; const ok = (n, c, i = "") => { console.log(`${c ? "  ✓" : "  ✗"} ${n}${i ? " — " + i : ""}`); if (!c) fails++; };
const b = await chromium.launch();
const until = async (p, fn, arg, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await p.evaluate(fn, arg).catch(() => false)) return true; await p.waitForTimeout(250); } return false; };
const open = async (path, dev = "Pixel 7") => { const c = await b.newContext({ serviceWorkers: "block", ...devices[dev] }); const p = await c.newPage(); await p.goto(BASE + path); return { c, p }; };
const api = (p, path, body, method) => p.evaluate(async ([path, body, method]) => { const r = await fetch(path, { method: method || (body ? "POST" : "GET"), headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return { status: r.status, j: await r.json().catch(() => null) }; }, [path, body, method]);
const cards = (p) => until(p, () => document.querySelectorAll("#scroll .card").length > 100);
const click = (p, sel) => p.evaluate((s) => document.querySelector(s).click(), sel);

const owner = Object.keys(T).find((n) => n === "Anna"), editor = "Ben";
const A = await open(`/join/${T[owner]}`); await cards(A.p);
const B = await open(`/join/${T[editor]}`, "iPhone 15"); await cards(B.p);

ok("only the owner has the admin button", await A.p.evaluate(() => !!document.querySelector("#adminBtn")) && !(await B.p.evaluate(() => !!document.querySelector("#adminBtn"))));
await click(A.p, "#adminBtn");
ok("admin opens on People, with the add form (new people: view-only by default)", await until(A.p, () => document.querySelector(".addperson select")?.value === "viewer"));
for (const tab of ["online", "history", "trip", "people"]) {
  await click(A.p, `#at-${tab}`);
  const sel = { online: ".devs li", history: ".arow", trip: "#tripSettings", people: ".prow" }[tab];
  ok(`admin tab "${tab}" shows its content`, await until(A.p, (s) => !!document.querySelector(s), sel));
}

// a person added from the admin screen, signed in on a phone
const name = "TestGuest" + Date.now().toString(36).slice(-4);
await A.p.fill(".addperson input", name); await A.p.selectOption(".addperson select", "editor"); await A.p.click(".addperson button");
await until(A.p, () => document.querySelector(".linkbox code"));
const link1 = (await A.p.textContent(".linkbox code")).replace(BASE, "");
let list = (await api(A.p, "/api/people")).j, guest = list.find((p) => p.name === name);
ok("the role chosen when adding is kept", guest?.role === "editor", guest?.role);
const G = await open(link1); await cards(G.p);

// new link + sign their devices out: the old link says expired and names the owner; the phone is told who to ask
let r = await api(A.p, `/api/people/${guest.id}`, { action: "link", signout: true });
ok("owner makes a new link and signs the person out", r.status === 200 && /\/join\//.test(r.j.link));
ok("their phone is signed out and told to ask the owner", await until(G.p, (o) => document.querySelector(".signedout")?.textContent.includes(o), owner, 12000));
const old = await b.newContext(); const op = await old.newPage(); const res = await op.goto(BASE + link1);
const txt = await op.textContent("body");
ok("the old link says it has expired and who to ask", res.status() === 410 && /expired/i.test(txt) && txt.includes(owner), `${res.status()} ${txt.trim().slice(0, 80)}`);
const unknown = await op.goto(BASE + "/join/" + "x".repeat(32));
ok("a made-up link still just says private", unknown.status() === 403 && /private/i.test(await op.textContent("body")));
const r2link = r.j.link.replace(BASE, "");
const G2 = await open(r2link); ok("the new link works", await cards(G2.p));
await G.p.waitForTimeout(11000); // login caches expire
const back = await G.p.goto(BASE + "/");
ok("the signed-out phone, reloaded, says signed out and who to ask", back.status() === 401 && (await G.p.textContent("body")).includes(owner));
// device limit: new people may use 2 devices; at the limit a new device is refused (and it's in Activity)
ok("new people may use 2 devices by default", (await api(A.p, "/api/people")).j.find((p) => p.id === guest.id)?.max_devices === 2);
r = await api(A.p, `/api/people/${guest.id}`, { action: "devices", max: 1 });
ok("owner sets someone's limit (1–5)", r.status === 200 && (await api(A.p, `/api/people/${guest.id}`, { action: "devices", max: 9 })).status === 400);
r = await api(B.p, `/api/people/${guest.id}`, { action: "devices", max: 5 });
ok("only the owner can change the limit", r.status === 403);
const third = await b.newContext(); const tp = await third.newPage(); const tr = await tp.goto(BASE + r2link);
const ttxt = await tp.textContent("body");
ok("at the limit, another device is refused and told who to ask", tr.status() === 403 && /limited number of devices/.test(ttxt) && ttxt.includes(owner), `${tr.status()} ${ttxt.trim().slice(0, 60)}`);
ok("the refused attempt is in Activity", await until(A.p, () => fetch("/api/activity?limit=10").then((r) => r.json()).then((l) => l.some((e) => e.action === "blocked"))));
const again2 = await G2.p.goto(BASE + r2link);
ok("the device already signed in can still open the link", again2.ok() && await cards(G2.p));
await third.close();
r = await api(A.p, `/api/people/${guest.id}`, { action: "revoke" });

// deleting: owner only, and it can be brought back
const pid = await A.p.evaluate(() => document.querySelector("#scroll .card")?.dataset.id || null)
  || (await api(A.p, "/api/docs?since=0")).j.docs.find((d) => d.col === "places" && !d.deleted && d.data?.cat !== "stay").id;
r = await api(B.p, `/api/doc/places/${encodeURIComponent(pid)}`, null, "DELETE");
ok("an editor can't delete a place", r.status === 403, String(r.status));
await A.p.goto(BASE + "/"); await cards(A.p); // back to the list
await A.p.evaluate((id) => { const c = [...document.querySelectorAll("#scroll .card")].find((x) => x.dataset.id === id) || document.querySelector("#scroll .card"); c.click(); }, pid);
await until(A.p, () => !!document.querySelector("#del"));
const delName = await A.p.evaluate(() => document.querySelector(".dhead h2, h2")?.textContent || "");
await click(A.p, "#del"); await until(A.p, () => !!document.querySelector("#delYes")); await click(A.p, "#delYes");
ok("owner deletes a place from its page", await until(A.p, () => !document.querySelector("#delYes") && document.querySelector("#toast")?.textContent.includes("Activity")));
const act = await until(A.p, () => fetch("/api/activity?limit=5").then((r) => r.json()).then((l) => l.some((e) => e.action === "delete")));
const entry = (await api(A.p, "/api/activity?limit=10")).j.find((e) => e.action === "delete");
ok("the delete is in the history", act && !!entry, delName);
r = await api(A.p, "/api/restore", { entry: entry.id });
ok("and can be brought back", r.status === 200);

// trip settings: form and raw; bad values are refused with the reason
await click(A.p, "#adminBtn"); await until(A.p, () => !!document.querySelector("#at-trip")); await click(A.p, "#at-trip"); await until(A.p, () => !!document.querySelector("#tripSettings"));
const before = await A.p.inputValue("#tripSettings input");
await A.p.fill("#tripSettings input", before + " X"); await A.p.click("#tripSettings button.primary");
ok("owner renames the trip from settings", await until(A.p, async (t) => (await (await fetch("/api/docs?since=0")).json()).docs.some((d) => d.id === "config" && d.data?.title === t), before + " X"));
await A.p.fill("#tripSettings input", before); await A.p.click("#tripSettings button.primary");
await until(A.p, async (t) => (await (await fetch("/api/docs?since=0")).json()).docs.some((d) => d.id === "config" && d.data?.title === t), before);
await A.p.evaluate(() => { document.querySelector(".advanced").open = true; });
const cfg = await A.p.inputValue("#cfgJson");
await A.p.fill("#cfgJson", cfg.replace(/"units": "[a-z]+",?\n?/, "").replace(/^\{/, '{\n  "units": "miles",'));
await A.p.evaluate(() => [...document.querySelectorAll(".advanced button")][0].click());
ok("a bad setting is refused and says why", await until(A.p, () => /units/.test(document.querySelector(".admin .warn")?.textContent || "")));
r = await api(B.p, "/api/doc/trip/config", { title: "Hacked" }, "PATCH");
ok("an editor can't change trip settings", r.status === 403);

for (const x of [A, B, G, G2]) await api(x.p, "/api/me", null, "DELETE").catch(() => {});
await b.close();
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
