// Admin (owner only): the admin screen and its tabs, adding people with a role, new links that make the old one say
// "expired, ask <owner>", signing devices out with a new link, deleting places (owner only, brought back from history),
// and trip settings (form + raw, checked by the server). Runs on the test copy.
//   test/local.sh admin    (or BASE=<preview> TOKENS_FILE=<{"token":"name"} file> node test/admin.mjs)
import { chromium, devices } from "playwright"; import fs from "fs"; import { execSync } from "child_process";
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
ok("the owner's admin button shows a red badge for it", await until(A.p, () => !!document.querySelector("#adminBtn .secbadge")));
ok("sign-ins are in the history, with the device", (await api(A.p, `/api/activity?kind=access&q=${encodeURIComponent(name)}`)).j.some((e) => e.action === "signin" && e.who === name && e.changes.device));
ok("the access filter shows only access events", (await api(A.p, "/api/activity?kind=access&limit=50")).j.every((e) => e.col === "people"));
await click(A.p, "#adminBtn");
ok("the badge opens the access history, and clears", await until(A.p, () => document.querySelector(".afilters [aria-pressed=true]")?.textContent.includes("Access") && !!document.querySelector(".arow") && !document.querySelector("#adminBtn .secbadge")));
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

// stats and languages
r = await api(A.p, "/api/admin/stats");
ok("stats: places, people, days, storage", r.status === 200 && r.j.places.total > 100 && r.j.people.length >= 2 && Array.isArray(r.j.days) && r.j.media && "dbBytes" in r.j, JSON.stringify(r.j?.places));
ok("stats are the owner's", (await api(B.p, "/api/admin/stats")).status === 403);
r = await api(A.p, "/api/admin/strings", { lang: "de", name: "Deutsch", strings: { "Places": "Orte" } });
const de = await api(A.p, "/api/admin/strings?lang=de");
ok("the owner adds a language and translates a text", r.status === 200 && de.j.strings.Places === "Orte" && de.j.keys.length > 100);
ok("editors can't change translations", (await api(B.p, "/api/admin/strings", { lang: "de", strings: { Places: "x" } })).status === 403);
await click(A.p, "#adminBtn"); await until(A.p, () => !!document.querySelector("#at-langs")); await click(A.p, "#at-langs");
await until(A.p, () => [...(document.querySelector(".langs select")?.options || [])].some((o) => o.value === "de"));
await A.p.selectOption(".langs select", "de");
ok("the Languages tab lists texts to translate", await until(A.p, () => document.querySelectorAll(".langs .srow").length > 10));
await click(A.p, "#at-stats"); ok("the Stats tab shows numbers", await until(A.p, () => document.querySelectorAll(".stats .cards div").length >= 5));

// rename, bring back, a second admin
const P2 = "Rena" + Date.now().toString(36).slice(-4);
r = await api(A.p, "/api/people", { name: P2, role: "editor" }); const p2 = r.j.person;
const stay = (await api(A.p, "/api/docs?since=0")).j.docs.find((d) => d.col === "places" && !d.deleted && d.data?.cat === "stay");
await api(A.p, `/api/doc/places/${encodeURIComponent(stay.id)}`, { guests: [...(stay.data.guests || []), P2] }, "PATCH");
r = await api(A.p, `/api/people/${p2.id}`, { action: "rename", name: P2 + "x" });
const st2 = (await api(A.p, "/api/docs?since=0")).j.docs.find((d) => d.id === stay.id);
ok("rename: the person and where they stay follow", r.status === 200 && st2.data.guests.includes(P2 + "x") && !st2.data.guests.includes(P2));
await api(A.p, `/api/doc/places/${encodeURIComponent(stay.id)}`, { guests: stay.data.guests || null }, "PATCH");
await api(A.p, `/api/people/${p2.id}`, { action: "revoke" });
r = await api(A.p, `/api/people/${p2.id}`, { action: "restore" });
ok("a removed person can be brought back, with a new link", r.status === 200 && /\/join\//.test(r.j.link));
await api(A.p, `/api/people/${p2.id}`, { action: "revoke" });
const ben = (await api(A.p, "/api/people")).j.find((p) => p.name === editor), anna = (await api(A.p, "/api/people")).j.find((p) => p.name === owner);
r = await api(A.p, `/api/people/${ben.id}`, { action: "role", role: "owner" });
await B.p.reload(); await cards(B.p);
ok("a second admin gets the admin button", r.status === 200 && await until(B.p, () => !!document.querySelector("#adminBtn")));
ok("…but can't change the trip's creator", (await api(B.p, `/api/people/${anna.id}`, { action: "role", role: "viewer" })).status === 403
  && (await api(B.p, `/api/people/${anna.id}`, { action: "link" })).status === 403);
r = await api(A.p, `/api/people/${ben.id}`, { action: "role", role: "editor" });
ok("the creator makes them an editor again", r.status === 200);
ok("there is always an admin", (await api(A.p, `/api/people/${anna.id}`, { action: "role", role: "editor" })).status === 400);

// devices unused for longer than idleDays are signed out (local only: needs the database to age a session)
if (BASE.includes("localhost")) {
  r = await api(A.p, "/api/people", { name: "Idle" + Date.now().toString(36).slice(-4) });
  const I = await open(r.j.link.replace(BASE, "")); await cards(I.p);
  execSync(`npx wrangler d1 execute local-test-trip --local --yes --command "UPDATE sessions SET last_seen = ${Date.now() - 31 * 86_400_000} WHERE person_id = '${r.j.person.id}'"`, { stdio: "ignore" });
  await I.p.waitForTimeout(11000); // login caches expire
  ok("a device unused for over 30 days (idleDays) is signed out", (await api(I.p, "/api/docs?since=999999999")).status === 401);
  ok("idleDays is a checked setting", (await api(A.p, "/api/doc/trip/config", { idleDays: -1 }, "PATCH")).status === 400 && (await api(A.p, "/api/doc/trip/config", { idleDays: 14 }, "PATCH")).status === 200);
  await api(A.p, "/api/doc/trip/config", { idleDays: null }, "PATCH");
  await api(A.p, `/api/people/${r.j.person.id}`, { action: "revoke" });
}

// lock everything (last: it changes the test people's links)
r = await api(B.p, "/api/admin/lockdown", {});
ok("only admins can lock everything", r.status === 403);
r = await api(A.p, "/api/admin/lockdown", {});
ok("lock everything: new links for the others, devices signed out", r.status === 200 && r.j.links.some((l) => l.name === editor) && !r.j.links.some((l) => l.name === owner) && r.j.signedOut >= 1, `${r.j?.links?.length} links, ${r.j?.signedOut} signed out`);
ok("their phones are signed out at once", await until(B.p, () => !!document.querySelector(".signedout"), undefined, 12000));
ok("the admin's own device stays signed in", (await api(A.p, "/api/docs?since=999999999")).status === 200);
const oldBen = await (await b.newContext()).newPage(); const ob = await oldBen.goto(`${BASE}/join/${T[editor]}`);
ok("their old links say expired", ob.status() === 410);
ok("it's in the history", (await api(A.p, "/api/activity?kind=access&limit=5")).j.some((e) => e.action === "lockdown"));
// put the test people's links back in the token file for later runs
const tok = JSON.parse(fs.readFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", "utf8"));
for (const l of r.j.links) { const old = Object.keys(tok).find((k) => tok[k] === l.name); if (old) { delete tok[old]; tok[l.link.split("/join/")[1]] = l.name; } }
fs.writeFileSync(process.env.TOKENS_FILE || ".tokens-sample.json", JSON.stringify(tok, null, 1));

for (const x of [A, B, G, G2]) await api(x.p, "/api/me", null, "DELETE").catch(() => {});
await b.close();
console.log(fails ? `\n${fails} failed` : "\nall passed");
process.exit(fails ? 1 : 0);
