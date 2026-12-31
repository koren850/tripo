// The host, trips kept apart, addresses, statuses and live sockets, on a running Worker (test/api.sh isolation).
import assert from "node:assert/strict";
import { cpSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join as path } from "node:path";
import test, { after, before } from "node:test";
import {
  BASE,
  addPerson,
  ageChecks,
  closeSockets,
  confirm,
  createPasskey,
  join,
  newHost,
  reopenSetup,
  newTrip,
  ok,
  passkey,
  phone,
  signIn,
  socket,
} from "./helpers.mjs";

const SECRET = process.env.SETUP_SECRET;
const STATE = process.env.STATE;
const says = (r, status, error) => assert.deepEqual([r.status, r.body?.error], [status, error], r.text.slice(0, 300));
let host, A, B;
after(closeSockets);
before(async () => {
  host = await newHost();
  A = await newTrip(host, { name: "Trip A", slug: "trip-a", owner: "Anna" });
  B = await newTrip(host, {
    name: "Trip B",
    owner: "Ben",
    config: { city: "Lisbon", start: "2027-04-10", end: "2027-04-15" },
  });
});

/* ---------- the host ---------- */
test("the setup secret has made its passkey: it opens nothing any more, and setup doesn't ask for it", async () => {
  says(await phone().post("/setup", { secret: SECRET }), 403, "forbidden");
  says(await phone().post("/setup", { secret: "wrong" }), 403, "forbidden");
  const page = (await phone().get("/setup")).text;
  assert.ok(!page.includes('id="secret"') && page.includes('id="signin"'));
});

test("the setup secret only opens the way to a passkey", async () => {
  const p = phone();
  reopenSetup();
  says(await p.post("/setup", { secret: "wrong" }), 401, "unauthorized");
  says(await p.post("/setup", {}), 401, "unauthorized");
  says(await p.post("/setup", { secret: SECRET }, { Origin: "https://evil.example" }), 403, "bad_origin");
  says(await p.get("/api/trips"), 401, "unauthorized");
  ok(await p.post("/setup", { secret: SECRET }));
  assert.equal(ok(await p.get("/api/host")).passkey, "create");
  for (const [m, u] of [
    ["GET", "/api/trips"],
    ["POST", "/api/trips"],
    ["DELETE", `/api/trips/${A.id}`],
    ["POST", `/api/trips/${A.id}/owner-link`],
    ["GET", "/api/host/passkeys"],
  ])
    says(await p.call(m, u, m === "GET" ? undefined : { name: "x" }), 403, "passkey_needed");
  ok(await host.get("/api/trips")); // using the secret alone ends nobody's access
  const options = ok(await p.post("/api/host/passkeys/options", { purpose: "create" }));
  const key = passkey();
  says(
    await p.post("/api/host/passkeys", { response: key.create(options, { origin: "https://evil.example" }) }),
    400,
    "invalid_argument",
  );
  says(await p.post("/api/host/passkeys", { response: key.create(options) }), 400, "invalid_argument"); // the challenge is used up
  const again = ok(await p.post("/api/host/passkeys/options", { purpose: "create" }));
  says(await host.post("/api/host/passkeys", { response: key.create(again) }), 400, "invalid_argument"); // another session's challenge
});

test("a new passkey from the setup secret ends the older ones; signing in with it", async () => {
  const old = host;
  host = await newHost();
  says(await old.get("/api/trips"), 401, "unauthorized");
  says(await signIn(phone(), old.key), 401, "unauthorized");
  const p = phone();
  assert.deepEqual(ok(await signIn(p, host.key)), { host: true });
  assert.equal(ok(await p.get("/api/trips")).trips.length, 2);
  const { log, fresh } = ok(await p.get("/api/host"));
  assert.ok(fresh && log.some((l) => /setup secret/.test(l.action) && l.detail === "replaced 1"));
  const [key] = ok(await p.get("/api/host/passkeys")).passkeys;
  says(await p.call("DELETE", `/api/host/passkeys/${key.id}`), 400, "invalid_argument"); // never the last one
  await createPasskey(p, "/api/host"); // a second one, next to it
  assert.equal(ok(await p.get("/api/host/passkeys")).passkeys.length, 2);
  ok(await p.call("DELETE", "/api/host"));
  says(await p.get("/api/host"), 401, "unauthorized");
});

test("the host's page runs only the site's own files, and nothing in the page itself", async () => {
  const r = await phone().get("/setup", { "Sec-Fetch-Mode": "navigate" });
  assert.deepEqual(r.text.match(/<script[^>]*>[^<]*/g), ['<script src="/setup.js">']);
  assert.match(r.headers.get("content-security-policy"), /^default-src 'none'; script-src 'self'; /);
  const script = await phone().get("/setup.js");
  assert.match(script.headers.get("content-type"), /javascript/);
  assert.equal(script.text, readFileSync("static/setup.js", "utf8"));
  assert.equal(r.headers.get("cache-control"), "no-store");
});

test("making a trip", async () => {
  assert.equal(B.slug, "lisbon-2027");
  const count = async () => ok(await host.get("/api/trips")).trips.length;
  const n = await count();
  says(await host.post("/api/trips", { name: "x", slug: "trip-a" }), 409, "exists");
  says(await host.post("/api/trips", { name: "x", slug: "setup" }), 400, "invalid_argument");
  says(await host.post("/api/trips", { name: " " }), 400, "invalid_argument");
  says(await host.post("/api/trips", { name: "x", owner: "<b>" }), 400, "invalid_field");
  says(await host.post("/api/trips", { name: "x", config: { nonsense: 1 } }), 400, "invalid_config");
  says(await host.post("/api/trips", { name: "x", lang: "Hebrew" }), 400, "invalid_argument");
  assert.equal(await count(), n, "a refused trip leaves nothing behind");
  const c = await newTrip(host, { name: "Trip C", config: { city: "Lisbon", start: "2027-05-01" } });
  assert.equal(c.slug, "lisbon-2027-2");
  assert.equal(ok(await c.api(c.owner, "GET", "docs")).me.role, "owner");
  assert.equal((await phone().get(new URL(c.link).pathname)).status, 404, "an invitation works once");
});
test("an invitation speaks a language that comes with the app, also when the trip has only English", async () => {
  const c = await newTrip(host, { name: "In English" });
  const he = { "Accept-Language": "he-IL,he;q=0.9,en;q=0.5" };
  const { join: link } = ok(await c.api(c.owner, "POST", "invites", { role: "member" }));
  const { pathname } = new URL(link);
  assert.match((await phone().get(pathname, he)).text, /<html lang="he" dir="rtl".*לטיול/s);
  // a language nobody has made yet
  assert.match((await phone().get(pathname, { "Accept-Language": "eo" })).text, /<html lang="en"/);
  // a link that never was, of this trip and of none: the same page, in the visitor's language
  const [here, nowhere] = await Promise.all(
    [c.id, "zzzzzzzzzzzzzzzzzzzz".slice(0, c.id.length)].map((id) => phone().get(`/join/${id}~${"x".repeat(32)}`, he)),
  );
  assert.equal(here.status, 404);
  assert.match(here.text, /<html lang="he" dir="rtl"/);
  assert.equal(here.text, nowhere.text);
});
test("a trip made in another language has it from the start, and so does its owner", async () => {
  const he = await newTrip(host, { name: "ליסבון 2027", lang: "he" });
  const { docs, lang } = ok(await he.api(he.owner, "GET", "docs"));
  assert.equal(lang, "he");
  assert.deepEqual(
    docs.filter((d) => d.col === "i18n").map((d) => [d.id, d.data.name]),
    [["he", "עברית"]],
  );
  assert.equal(he.slug, "trip");
  const { join: link } = ok(await he.api(he.owner, "POST", "invites", { role: "member" }));
  const page = (await phone().get(new URL(link).pathname, { "Accept-Language": "he-IL" })).text;
  assert.match(page, /<html lang="he" dir="rtl"/);
  const en = await newTrip(host, { name: "In English", lang: "en" });
  assert.ok(!ok(await en.api(en.owner, "GET", "docs")).docs.some((d) => d.col === "i18n"));
});

/* ---------- one trip never opens another ---------- */
/** Every route of a trip, read from the code, so that a new one is covered too. */
const ROUTES = readdirSync("worker/routes")
  .flatMap((f) => [
    ...readFileSync(`worker/routes/${f}`, "utf8")
      .replace(/^\/\/.*$/gm, "")
      .matchAll(/"(GET|POST|PUT|PATCH|DELETE) ([a-z][^" ]*)":/g),
  ])
  .map((m) => [m[1], m[2].replace(":col", "places").replace(/:\w+/g, "x")]);

test("a cookie of trip A gets 401 on every route of trip B", async () => {
  assert.ok(ROUTES.length >= 40, `${ROUTES.length} routes found`);
  const a = `__Host-tm_${A.id}`;
  const b = `__Host-tm_${B.id}`;
  const token = A.owner.jar.get(a);
  const secret = token.split("~")[1];
  const thieves = {
    "A's own cookie": { [a]: token },
    "A's cookie under B's name": { [b]: token },
    "A's secret as B's": { [a]: token, [b]: `${B.id}~${secret}` },
  };
  for (const [who, cookies] of Object.entries(thieves))
    for (const [m, r] of [...ROUTES, ["GET", "../manifest.webmanifest"]]) {
      const res = await phone(cookies).call(m, `/t/${B.id}/api/${r}`, m === "GET" ? undefined : {});
      assert.equal(res.status, 401, `${who}: ${m} ${r} → ${res.status}`);
      assert.ok(!res.headers.getSetCookie().length);
    }
  for (const bearer of [token, `${B.id}~${secret}`])
    says(await phone().get(`/t/${B.id}/api/docs`, { Authorization: `Bearer ${bearer}` }), 401, "unauthorized");
  await assert.rejects(socket(phone(thieves["A's secret as B's"]), B.id));
  await assert.rejects(socket(A.owner, A.id, { origin: "https://evil.example" }));
  assert.equal(ok(await B.api(B.owner, "GET", "docs")).me.name, "Ben");
});

test("an assistant that looks for a sign-in page is told there is none", async () => {
  for (const path of [
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/mcp/some~token",
    "/.well-known/oauth-authorization-server",
    "/.well-known/openid-configuration",
  ])
    says(await phone().get(path, { "Sec-Fetch-Mode": "navigate" }), 404, "not_found");
});
test("a connector token works on /mcp of its trip and nowhere else", async () => {
  const bot = await addPerson(A, "Helper", "assistant");
  const list = { jsonrpc: "2.0", id: 1, method: "tools/list" };
  const mcp = (token, p = phone()) =>
    p.post("/mcp", list, { Authorization: `Bearer ${token}`, Origin: "https://claude.example" });
  assert.ok(ok(await mcp(bot.token)).result.tools.length > 10);
  assert.ok(ok(await phone().post(`/mcp/${bot.token}`, list)).result);
  const secret = bot.token.split("~")[1];
  const cookie = A.owner.jar.get(`__Host-tm_${A.id}`);
  for (const t of [`${B.id}~${secret}`, cookie, "nonsense", ""]) assert.equal((await mcp(t)).status, 401);
  assert.equal((await A.owner.post("/mcp", list)).status, 401, "a cookie is not a connector token");
  says(await phone({ [`__Host-tm_${A.id}`]: bot.token }).get(`/t/${A.id}/api/docs`), 401, "unauthorized");
  says(await phone().get(`/t/${A.id}/api/docs`, { Authorization: `Bearer ${bot.token}` }), 401, "unauthorized");
  assert.equal((await phone().get(`/join/${bot.token}`)).status, 404);
});

test("other sites can't change anything", async () => {
  says(await A.api(A.owner, "POST", "me", { lang: "en" }, { Origin: "https://evil.example" }), 403, "bad_origin");
  says(await A.api(A.owner, "POST", "me", { lang: "en" }, { Origin: "null" }), 403, "bad_origin");
  says(await host.post("/api/trips", { name: "x" }, { Origin: "https://evil.example" }), 403, "bad_origin");
});

/** Trip databases with tables of ours (miniflare adds its own, __…), read from a copy of the server's files. */
function databases() {
  const copy = `${STATE}-copy`;
  cpSync(STATE, copy, { recursive: true });
  const files = readdirSync(copy, { recursive: true })
    .map(String)
    .filter((f) => /Trip.*\.sqlite$/.test(f));
  const made = files.filter((f) => {
    const db = new DatabaseSync(path(copy, f));
    const n = db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name NOT LIKE '\\_%' ESCAPE '\\'").get().n;
    db.close();
    return n;
  }).length;
  rmSync(copy, { recursive: true });
  return made;
}
test("an unknown trip answers 404 and stores nothing", { skip: !STATE }, async () => {
  const before = databases();
  const id = "nosuchtripatall";
  const key = `${id}~${"s".repeat(32)}`;
  const p = phone({ [`__Host-tm_${id}`]: key });
  assert.ok(before >= 3, `${before} databases found`);
  says(await p.get(`/t/${id}/api/docs`), 404, "not_found");
  says(await p.call("PUT", `/t/${id}/api/doc/places/x`, { name: "x" }), 404, "not_found");
  says(await phone().post("/mcp", {}, { Authorization: `Bearer ${key}` }), 404, "not_found");
  assert.equal((await p.get(`/join/${key}`)).status, 404);
  assert.equal((await p.call("POST", `/join/${key}`, new URLSearchParams())).status, 404);
  assert.equal((await p.get(`/t/${id}/`)).headers.get("location"), "/");
  assert.deepEqual(ok(await p.get("/api/me/trips")), { trips: [] });
  const stray = passkey();
  stray.handle = Buffer.from(`${id}~${"h".repeat(22)}`).toString("base64url");
  says(await signIn(p, stray), 401, "unauthorized");
  assert.equal(databases(), before);
});

/* ---------- addresses ---------- */
test("an address tells a stranger nothing, and an old one still leads to the trip", async () => {
  const stranger = phone();
  const real = await stranger.get("/api/at/trip-a");
  const none = await stranger.get("/api/at/no-such-trip");
  assert.deepEqual([real.status, real.text], [404, none.text]);
  says(await B.owner.get("/api/at/trip-a"), 404, "not_found"); // someone from another trip is a stranger too
  assert.deepEqual(ok(await A.owner.get("/api/at/trip-a")), { id: A.id, slug: "trip-a", name: "Trip A" });
  for (const p of [stranger, B.owner]) assert.equal((await p.get(`/t/${A.id}/`)).headers.get("location"), "/");
  assert.equal((await A.owner.get(`/t/${A.id}/`)).headers.get("location"), "/trip-a/");

  const ben = await addPerson(A, "Cleo", "editor");
  says(await A.api(ben, "PUT", "slug", { slug: "mine" }), 403, "owner_only");
  says(await A.api(A.owner, "PUT", "slug", { slug: B.slug }), 409, "exists");
  says(await A.api(A.owner, "PUT", "slug", { slug: "api" }), 400, "invalid_argument");
  assert.deepEqual(ok(await A.api(A.owner, "PUT", "slug", { slug: "porto-2027" })), { slug: "porto-2027" });
  assert.equal(ok(await A.owner.get("/api/at/trip-a")).slug, "porto-2027");
  ok(await B.api(B.owner, "PUT", "slug", { slug: "trip-a" })); // free now, so another trip may take it
  says(await A.owner.get("/api/at/trip-a"), 404, "not_found");
  assert.equal(ok(await A.owner.get("/api/at/porto-2027")).id, A.id);
  const m = await A.owner.get(`/t/${A.id}/manifest.webmanifest`);
  assert.deepEqual(
    [m.body.id, m.body.start_url, m.body.scope, m.body.name],
    [`/t/${A.id}/`, "/porto-2027/", "/", "Trip A"],
  );
  assert.match(m.headers.get("content-type"), /manifest\+json/);
  const both = phone(Object.fromEntries([...A.owner.jar, ...B.owner.jar]));
  assert.deepEqual(
    ok(await both.get("/api/me/trips"))
      .trips.map((t) => [t.slug, t.name, t.role, t.person])
      .sort(),
    [
      ["porto-2027", "Trip A", "owner", "Anna"],
      ["trip-a", "Trip B", "owner", "Ben"],
    ],
  );
  ok(await A.api(A.owner, "PATCH", "doc/trip/config", { title: "Porto" })); // the host's list follows the trip's title
  for (let i = 0; ; i++) {
    if (ok(await host.get("/api/trips")).trips.some((t) => t.name === "Porto")) break;
    assert.ok(i < 50);
    await new Promise((r) => setTimeout(r, 50));
  }
});

test("pages are the same for every address, with the security headers; the Worker's paths run the Worker", async () => {
  const nav = { "Sec-Fetch-Mode": "navigate" };
  const page = await A.owner.get("/porto-2027/", nav);
  const other = await phone().get("/no-such-trip/", nav);
  assert.deepEqual([page.status, page.text], [200, other.text]);
  assert.match(page.text, /<div id="root"/);
  const api = await phone().get("/api/at/x", nav);
  assert.equal(api.status, 404);
  for (const h of [
    "content-security-policy",
    "x-frame-options",
    "referrer-policy",
    "x-content-type-options",
    "x-robots-tag",
    "strict-transport-security",
  ])
    assert.equal(page.headers.get(h), api.headers.get(h), h);
  assert.match((await phone().get(`/join/${A.id}~${"x".repeat(32)}`, nav)).text, /doesn’t work any more/);
  assert.equal((await phone().get(`/t/${A.id}/`, nav)).status, 302);
});

test("the home page: words for strangers, and none of them for a browser that is signed in", async () => {
  const stranger = await phone().get("/");
  assert.match(stranger.text, /id="before-app"/);
  assert.match(stranger.headers.get("cache-control"), /^public/);
  for (const signedIn of [A.owner, host]) {
    const page = await signedIn.get("/");
    assert.match(page.text, /<div id="root"><\/div>/);
    assert.equal(page.headers.get("cache-control"), "private, no-cache");
    assert.equal(page.headers.get("x-robots-tag"), stranger.headers.get("x-robots-tag"));
  }
});

/* ---------- getting in without a link ---------- */
test('an "add this phone" code works once; an owner signs in with the passkey alone', async () => {
  const { code } = ok(await A.api(A.owner, "POST", "me/code", {}));
  const p = phone();
  assert.deepEqual(ok(await p.post("/api/code", { code: code.toLowerCase() })), { id: A.id, slug: "porto-2027" });
  const { me } = ok(await A.api(p, "GET", "docs"));
  assert.deepEqual(
    [me.name, me.role, me.passkey],
    ["Anna", "viewer", "confirm"],
    "a code never brings an owner's rights",
  );
  says(await phone().post("/api/code", { code }), 401, "unauthorized");
  says(await phone().post("/api/code", { code: 5 }), 401, "unauthorized");
  const q = phone();
  assert.deepEqual(ok(await signIn(q, A.owner.key)), { id: A.id, slug: "porto-2027" });
  assert.equal(ok(await A.api(q, "GET", "docs")).me.role, "owner");
  says(
    await phone().post("/api/passkey", {
      response: A.owner.key.get({ challenge: "c".repeat(43) }, { userHandle: A.owner.key.handle }),
    }),
    401,
    "unauthorized",
  );
});

test("the host lets an owner back in", async () => {
  const t = await newTrip(host, { name: "Lost phone" });
  const r = ok(await host.post(`/api/trips/${t.id}/owner-link`));
  assert.equal(r.person.name, "Anna");
  const p = await join(phone(), r.join);
  assert.equal(ok(await t.api(p, "GET", "docs")).me.passkey, "create");
  await createPasskey(p, `/t/${t.id}/api`);
  assert.equal(ok(await t.api(p, "GET", "docs")).me.role, "owner");
  says(await t.api(t.owner, "GET", "docs"), 401, "unauthorized");
  says(await host.post("/api/trips/nosuchtrip/owner-link"), 404, "not_found");
});

test("the host opens a trip without being in it, and nobody there sees them", async () => {
  const t = await newTrip(host, { name: "Seen from outside" });
  const mia = await addPerson(t, "Mia", "viewer");
  const visit = await host.post(`/api/trips/${t.id}/visit`);
  assert.deepEqual(ok(visit), { id: t.id, slug: t.slug, as: "host" });
  assert.match(visit.headers.getSetCookie().join(), new RegExp(`^__Host-tm_${t.id}=.*Secure; HttpOnly; SameSite=Lax`));
  assert.equal(ok(await host.post(`/api/trips/${t.id}/visit`)).as, "host", "opened again: the same session goes on");
  assert.equal((await host.post(`/api/trips/${t.id}/visit`)).headers.getSetCookie().length, 0);

  // with an owner's rights, also the ones that ask for the passkey again
  assert.deepEqual(ok(await t.api(host, "GET", "docs")).me, { id: "host", name: "host", role: "owner" });
  ok(await t.api(host, "PUT", "doc/places/by-host", { name: "Kiosk", cat: "food", lat: 38.7, lng: -9.1 }));
  const added = ok(await t.api(host, "POST", "people", { name: "Zoe", role: "owner" }));
  ok(await t.api(host, "DELETE", `people/${added.person.id}`));
  const listed = ok(await host.get("/api/me/trips")).trips.find((x) => x.id === t.id);
  assert.equal(listed.visiting, true, "the home screen can tell a visit from a trip of theirs");

  // nobody sees that they look; what they change stands in the history
  for (const who of [t.owner, mia]) {
    const docs = ok(await t.api(who, "GET", "docs"));
    assert.deepEqual(docs.roster.map((p) => p.name).sort(), ["Anna", "Mia"]);
    assert.ok(!JSON.stringify(ok(await t.api(who, "GET", "people"))).includes('"host"'));
  }
  const entries = ok(await t.api(t.owner, "GET", "activity"));
  assert.ok(entries.some((e) => e.who_id === "host" && e.doc_id === "by-host"));
  assert.ok(!entries.some((e) => e.who_id === "host" && e.action === "signin"));

  // what belongs to one of its people isn't theirs: no way in that outlasts the visit
  says(await t.api(host, "POST", "me/code"), 403, "forbidden");
  for (const purpose of ["create", "confirm"])
    says(await t.api(host, "POST", "passkeys/options", { purpose }), 403, "forbidden");
  says(await t.api(host, "PUT", "doc/marks/by-host.host", { want: true }), 403, "read_only");
  says(
    await t.api(host, "POST", "import", { step: "begin", key: "a".repeat(64), last: 0, bytes: 0 }),
    403,
    "forbidden",
  );
  says(await t.api(host, "POST", "import/token"), 403, "forbidden");
  for (const [method, path] of [
    ["DELETE", "people/host"],
    ["PATCH", "people/host"],
    ["POST", "people/host/signout"],
  ])
    says(await t.api(t.owner, method, path, {}), 404, "not_found");

  // a device that is in the trip already stays who it is
  const both = phone();
  ok(await signIn(both, host.key));
  await join(both, ok(await t.api(t.owner, "POST", "invites", { role: "editor", max_uses: 2 })).join, "Bo");
  assert.equal(ok(await both.post(`/api/trips/${t.id}/visit`)).as, "person");
  assert.equal(ok(await t.api(both, "GET", "docs")).me.name, "Bo");
  ok(await t.api(t.owner, "POST", "people/" + ok(await t.api(both, "GET", "docs")).me.id + "/signout"));

  says(await host.post("/api/trips/nosuchtrip/visit"), 404, "not_found");
  // on a page of the trip only the host's own passkey counts, and another one changes nothing on the device
  const { challenge } = ok(await mia.post("/api/passkey/options", {}));
  const response = t.owner.key.get({ challenge }, { userHandle: t.owner.key.handle });
  says(await mia.post("/api/passkey", { response, host: true }), 403, "forbidden");
  assert.equal(ok(await t.api(mia, "GET", "docs")).me.name, "Mia");
  // a deleted trip can be brought back, so the visits end there too
  const gone = await newTrip(host, { name: "In the trash" });
  ok(await host.post(`/api/trips/${gone.id}/visit`));
  ok(await host.call("DELETE", `/api/trips/${gone.id}`));
  ok(await both.call("DELETE", "/api/host")); // signing out as the host ends the visits, on every device
  let answered;
  for (let i = 0; i < 50 && answered !== 401; i++) answered = (await t.api(host, "GET", "docs")).status;
  assert.equal(answered, 401);
  await signIn(both, host.key);
  ok(await both.call("PATCH", `/api/trips/${gone.id}`, { status: "active" }));
  says(await gone.api(host, "GET", "docs"), 401, "unauthorized");
});

test("the host, one of a trip's people who isn't an owner, manages it and is themselves again afterwards", async () => {
  const t = await newTrip(host, { name: "Both" });
  const both = phone();
  ok(await signIn(both, host.key));
  await join(both, ok(await t.api(t.owner, "POST", "invites", { role: "member", max_uses: 2 })).join, "Bo");
  const bo = ok(await t.api(both, "GET", "docs")).me;
  const mayNot = await t.api(both, "POST", "people", { name: "Zoe", role: "viewer" });
  says(mayNot, 403, "owner_only");
  says(await t.api(both, "DELETE", "me/visit"), 403, "forbidden");

  const visit = await both.post(`/api/trips/${t.id}/visit`, { manage: true });
  assert.deepEqual(ok(visit), { id: t.id, slug: t.slug, as: "host", inPlace: true });
  assert.equal(visit.headers.getSetCookie().length, 0, "the device keeps its session");
  assert.deepEqual(ok(await t.api(both, "GET", "docs")).me, { id: "host", name: "host", role: "owner", was: "Bo" });
  ok(await t.api(both, "POST", "people", { name: "Zoe", role: "owner" }));
  assert.equal(ok(await both.post(`/api/trips/${t.id}/visit`)).inPlace, true, "opened again: still the same");
  // among their trips it is one of their own
  const listed = ok(await both.get("/api/me/trips")).trips.find((x) => x.id === t.id);
  assert.deepEqual([listed.person, listed.role, listed.visiting], ["Bo", "member", undefined]);

  ok(await t.api(both, "DELETE", "me/visit"));
  assert.deepEqual(ok(await t.api(both, "GET", "docs")).me, bo);
  says(await t.api(both, "POST", "people", { name: "Yan", role: "viewer" }), 403, "owner_only");

  // an owner stays who they are; so does everyone who isn't the host
  says(await t.owner.post(`/api/trips/${t.id}/visit`, { manage: true }), 401, "unauthorized");
  says(await phone().post(`/api/trips/${t.id}/visit`, { manage: true }), 401, "unauthorized");

  // signed out by an owner meanwhile: then nobody is there afterwards
  ok(await both.post(`/api/trips/${t.id}/visit`, { manage: true }));
  ok(await t.api(t.owner, "POST", `people/${bo.id}/signout`));
  says(await t.api(both, "DELETE", "me/visit"), 403, "forbidden");
  const third = phone();
  ok(await signIn(third, host.key));
  await join(third, ok(await t.api(t.owner, "POST", "invites", { role: "editor", max_uses: 2 })).join, "Cy");
  ok(await third.post(`/api/trips/${t.id}/visit`, { manage: true }));
  ok(await third.call("DELETE", "/api/host")); // signing out as the host ends all visits
  let me;
  for (let i = 0; i < 50 && me?.name !== "Cy"; i++) me = ok(await t.api(third, "GET", "docs")).me;
  assert.deepEqual([me.name, me.role], ["Cy", "editor"]);
  let answered;
  for (let i = 0; i < 50 && answered !== 401; i++) answered = (await t.api(both, "GET", "docs")).status;
  assert.equal(answered, 401);
});

test("the host joins a trip as one of its owners, and nobody loses anything", async () => {
  const t = await newTrip(host, { name: "Joined" });
  ok(await host.post(`/api/trips/${t.id}/visit`));
  says(await host.post(`/api/trips/${t.id}/join-link`, { name: "Anna" }), 409, "exists");
  says(await host.post(`/api/trips/${t.id}/join-link`, { name: "" }), 400, "invalid_field");
  const r = ok(await host.post(`/api/trips/${t.id}/join-link`, { name: "Hana" }));
  await join(host, r.join); // from the visit into the trip, on the same device
  assert.deepEqual(ok(await t.api(host, "GET", "docs")).me, {
    id: r.person.id,
    name: "Hana",
    role: "viewer",
    passkey: "create",
  });
  await createPasskey(host, `/t/${t.id}/api`);
  assert.equal(ok(await t.api(host, "GET", "docs")).me.role, "owner");
  assert.equal(ok(await t.api(t.owner, "GET", "docs")).me.role, "owner", "the owner is still in, with their passkey");
  const people = ok(await t.api(t.owner, "GET", "people"));
  assert.deepEqual(people.map((p) => [p.name, p.role]).sort(), [
    ["Anna", "owner"],
    ["Hana", "owner"],
  ]);
  const entries = ok(await t.api(t.owner, "GET", "activity"));
  assert.ok(entries.some((e) => e.who_id === "host" && e.action === "invite" && e.name === "Hana"));
  ok(await host.call("PATCH", `/api/trips/${t.id}`, { status: "archived" }));
  says(await host.post(`/api/trips/${t.id}/join-link`, { name: "Hana 2" }), 403, "read_only");
});

test("an invitation works once, a group link until it is full, and neither when opened, ended or on another trip", async () => {
  const t = await newTrip(host, { name: "Invitations" });
  const { join: link } = ok(await t.api(t.owner, "POST", "people", { name: "Cleo", role: "editor" }));
  const at = new URL(link).pathname;
  for (const m of ["GET", "HEAD", "GET"])
    assert.equal((await phone().call(m, at)).status, 200, "a preview uses nothing up");
  assert.equal((await phone().call("POST", at, new URLSearchParams(), { Origin: "https://evil.example" })).status, 403);
  assert.equal(
    (await phone().call("POST", at.replace(t.id, A.id), new URLSearchParams())).status,
    404,
    "another trip's address",
  );
  const all = await Promise.all(Array.from({ length: 6 }, () => phone().call("POST", at, new URLSearchParams())));
  assert.deepEqual(
    all.map((r) => r.status).sort(),
    [303, 404, 404, 404, 404, 404],
    "six phones at the same moment: one gets in",
  );
  assert.equal((await phone().get(at)).status, 404);
  const group = ok(await t.api(t.owner, "POST", "invites", { role: "viewer", max_uses: 2 })).join;
  for (const name of ["Dan", "Eva"])
    assert.equal(ok(await t.api(await join(phone(), group, name), "GET", "docs")).me.role, "viewer");
  assert.equal(
    (await phone().call("POST", new URL(group).pathname, new URLSearchParams({ name: "Finn" }))).status,
    404,
  );
  const next = ok(await t.api(t.owner, "POST", "people", { name: "Gus", role: "member" }));
  const [i] = ok(await t.api(t.owner, "GET", "invites")).filter((x) => x.person_id === next.person.id);
  ok(await t.api(t.owner, "DELETE", `invites/${i.id}`));
  assert.equal((await phone().call("POST", new URL(next.join).pathname, new URLSearchParams())).status, 404);
});

test(
  "an owner's and the host's serious actions ask for the passkey again after a few minutes",
  { skip: !STATE },
  async () => {
    const t = await newTrip(host, { name: "Fresh" });
    const at = `/t/${t.id}/api`;
    const cleo = await addPerson(t, "Cleo", "editor");
    const bot = await addPerson(t, "Helper", "assistant");
    const eva = await addPerson(t, "Eva", "owner");
    eva.key = await createPasskey(eva, at);
    const [key] = ok(await t.api(t.owner, "GET", "passkeys"));
    assert.ok(ageChecks(6 * 60_000) >= 3);
    const guarded = [
      ["POST", "people", { name: "Zoe", role: "owner" }],
      ["POST", "people", { name: "Bot", role: "assistant" }],
      ["PATCH", `people/${cleo.id}`, { role: "owner" }],
      ["PATCH", `people/${eva.id}`, { role: "editor" }],
      ["DELETE", `people/${cleo.id}`],
      ["POST", `people/${bot.id}/token`],
      ["POST", "invites", { person: eva.id }],
      ["GET", "export"],
      ["GET", "export?history=0&to=9"],
      ["POST", "import/token"],
      ["POST", "admin/lockdown", {}],
      ["POST", "passkeys/options", { purpose: "create" }],
      ["DELETE", `passkeys/${key.id}`],
    ];
    const before = ok(await t.api(t.owner, "GET", "people"));
    for (const [m, path, body] of guarded)
      says(await t.api(t.owner, m, path, m === "GET" ? undefined : body || {}), 403, "passkey_needed");
    assert.deepEqual(ok(await t.api(t.owner, "GET", "people")), before, "nothing changed");
    for (const [m, url] of [
      ["DELETE", `/api/trips/${t.id}`],
      ["POST", `/api/trips/${t.id}/owner-link`],
    ])
      says(await host.call(m, url, {}), 403, "passkey_needed");
    ok(await t.api(t.owner, "PATCH", "doc/trip/config", { city: "Porto" })); // everyday work goes on
    says(await confirm(t.owner, at, eva.key), 403, "forbidden"); // someone else's key
    ok(await confirm(t.owner, at, t.owner.key));
    ok(await confirm(host, "/api/host", host.key));
    ok(await t.api(t.owner, "GET", "export"));
    ok(await t.api(t.owner, "DELETE", `people/${cleo.id}`));
    says(await t.api(cleo, "GET", "docs"), 401, "unauthorized");
    ok(await host.call("DELETE", `/api/trips/${t.id}`));
  },
);

/* ---------- live ---------- */
test("sockets: changes to everyone, people only to those who show them, and out at once", async () => {
  const t = await newTrip(host, { name: "Live" });
  const cleo = await addPerson(t, "Cleo", "editor");
  const one = await socket(t.owner, t.id, { people: true });
  const two = await socket(cleo, t.id);
  const hello = await two.until((m) => m.type === "hello");
  assert.deepEqual([hello.me.name, hello.status, typeof hello.epoch, hello.seq], ["Cleo", "active", "string", 1]);
  assert.equal((await one.until((m) => m.type === "presence" && m.online.length === 2)).devices.length, 2);
  ok(await t.api(cleo, "PUT", "doc/places/cafe", { name: "Cafe", cat: "food" }, { "x-op-id": "op-cafe-0001" }));
  for (const s of [one, two]) {
    const m = await s.until((x) => x.type === "doc");
    assert.deepEqual([m.id, m.data.name, m.byId, m.seq], ["cafe", "Cafe", cleo.id, 2]);
  }
  const dan = await addPerson(t, "Dan", "viewer");
  await one.until((m) => m.type === "people");
  const joined = await two.until((m) => m.type === "joined");
  assert.deepEqual(joined.person, { id: dan.id, name: "Dan" }, "everybody hears the name of someone new");
  two.ws.send("ping");
  await two.until((m) => m.type === "pong");
  assert.ok(
    !two.got.some((m) => m.type === "people" || m.type === "presence"),
    "a phone that shows no people hears nothing else about them",
  );
  two.ws.send("people:on");
  await two.until((m) => m.type === "presence");
  const three = await socket(dan, t.id);
  three.ws.send("nonsense");
  assert.equal(await three.closed, 1008);

  ok(await t.api(t.owner, "POST", `people/${cleo.id}/signout`));
  await two.until((m) => m.type === "signedout");
  assert.equal(await two.closed, 4001);
  says(await t.api(cleo, "GET", "docs"), 401, "unauthorized");

  ok(await host.call("PATCH", `/api/trips/${t.id}`, { status: "archived" }));
  assert.equal((await one.until((m) => m.type === "status")).status, "archived");
  says(await t.api(t.owner, "PATCH", "doc/places/cafe", { done: true }), 403, "read_only");
  says(await t.api(t.owner, "POST", "people", { name: "Eva", role: "viewer" }), 403, "read_only");
  assert.equal(ok(await t.api(t.owner, "GET", "docs")).status, "archived");
  ok(await t.api(dan, "POST", "me", { lang: "de" })); // your own access still works
  ok(await t.api(dan, "POST", "me/%63ode", {})); // also when the path is written in another way
  says(await host.call("PATCH", `/api/trips/${t.id}`, { status: "deleted" }), 400, "invalid_argument"); // only DELETE, which asks for the passkey

  ok(await host.call("DELETE", `/api/trips/${t.id}`));
  ok(await host.call("DELETE", `/api/trips/${t.id}`));
  await one.until((m) => m.type === "deleted"); // (the close follows, locally only after some seconds)
  says(await t.api(t.owner, "GET", "docs"), 410, "trip_deleted");
  says(await t.owner.get(`/api/at/${t.slug}`), 410, "trip_deleted");
  assert.equal(ok(await t.owner.get("/api/me/trips")).trips[0].status, "deleted");
  says(await host.post(`/api/trips/${t.id}/owner-link`), 410, "trip_deleted");
  ok(await host.call("PATCH", `/api/trips/${t.id}`, { status: "active" }));
  assert.equal(ok(await t.api(t.owner, "GET", "docs")).docs.length, 2, "brought back whole");
});

test("no longer an owner: an editor at once, on the same socket", async () => {
  const t = await newTrip(host, { name: "Two owners" });
  const eva = await addPerson(t, "Eva", "owner");
  await createPasskey(eva, `/t/${t.id}/api`);
  const s = await socket(eva, t.id);
  ok(await t.api(t.owner, "PATCH", `people/${eva.id}`, { role: "editor" }));
  assert.equal(ok(await t.api(eva, "GET", "docs")).me.role, "editor");
  says(await t.api(eva, "PATCH", "doc/trip/config", { title: "Mine" }), 403, "owner_only");
  ok(await t.api(t.owner, "PATCH", "doc/trip/config", { title: "Ours" }));
  assert.equal((await s.until((m) => m.type === "doc")).data.title, "Ours");
});

/* ---------- limits (last: they use up this address's tries) ---------- */
test("too many changes a minute, by one device only", async () => {
  const cleo = await addPerson(B, "Cleo", "editor");
  let last;
  for (let i = 0; i < 31 && last !== 429; i++)
    last = (
      await Promise.all(Array.from({ length: 20 }, () => B.api(cleo, "PATCH", "doc/places/none", { done: true })))
    ).at(-1).status;
  says(await B.api(cleo, "PATCH", "doc/places/none", { done: true }), 429, "rate_limited");
  ok(await B.api(cleo, "GET", "docs"));
  says(await B.api(B.owner, "PATCH", "doc/places/none", { done: true }), 404, "not_found");
});

test("an assistant's calls count one by one, and searches of the history are limited", async () => {
  ok(await confirm(B.owner, `/t/${B.id}/api`, B.owner.key));
  const bot = await addPerson(B, "Helper", "assistant");
  const calls = (n) =>
    fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${bot.token}` },
      body: JSON.stringify(
        Array.from({ length: n }, (_, id) => ({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name: "get_trip_brief" },
        })),
      ),
    });
  assert.equal((await calls(21)).status, 400);
  const answers = [];
  for (let i = 0; i < 31; i++) {
    const r = await calls(20);
    answers.push(...(r.status === 200 ? (await r.json()).map((x) => (x.result.isError ? "no" : "yes")) : ["no"]));
  }
  assert.ok(
    answers.filter((x) => x === "yes").length <= 600 && answers.at(-1) === "no",
    `${answers.filter((x) => x === "yes").length} calls`,
  );
  const vic = await addPerson(B, "Vic", "viewer");
  const last = (await Promise.all(Array.from({ length: 61 }, () => B.api(vic, "GET", "activity?q=nothing")))).filter(
    (r) => r.status === 429,
  );
  assert.equal(last.length, 1);
  ok(await B.api(vic, "GET", "activity"));
});

test("guessing is limited", async () => {
  reopenSetup();
  for (const [url, body, right] of [
    ["/setup", { secret: "guess" }, { secret: SECRET }],
    ["/api/code", { code: "AAAAAAAA" }, null],
  ]) {
    const all = await Promise.all(Array.from({ length: 14 }, () => phone().post(url, body)));
    assert.ok(all.filter((r) => r.status === 401).length <= 10 && all.some((r) => r.status === 429), url);
    if (right) says(await phone().post(url, right), 429, "rate_limited");
  }
  ok(await host.get("/api/trips"));
});
