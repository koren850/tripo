// Signing in, people, invitations and owners' passkeys (worker/auth.ts, worker/join.ts, worker/passkeys.ts,
// worker/trip/ and their routes), against a database in memory and passkeys made in software. Invented people: node --test test/unit
import test from "node:test";
import assert from "node:assert/strict";
import { memoryDb, softPasskey } from "./auth-helpers.mjs";
import { CODE, LIMITS, REGISTRY_SQL, cookieName } from "../../lib/schema.ts";
import { authenticate, renewCookie, signInWithCode, signInWithPasskey } from "../../worker/auth.ts";
import { join } from "../../worker/join.ts";
import { SERVER_KEYS } from "../../worker/join-page.ts";
import { MAX_PASSKEYS, getOptions, passkeyHome, takeChallenge } from "../../worker/passkeys.ts";
import { readBody } from "../../worker/http.ts";
import { newToken, readCode } from "../../worker/tokens.ts";
import { countBytes, getMeta, setMeta } from "../../worker/trip/db.ts";
import * as accessLog from "../../worker/trip/access-log.ts";
import * as invitesOf from "../../worker/trip/invites.ts";
import * as peopleOf from "../../worker/trip/people.ts";
import * as sessionsOf from "../../worker/trip/sessions.ts";
import * as people from "../../worker/routes/people.ts";
import * as invites from "../../worker/routes/invites.ts";
import * as me from "../../worker/routes/me.ts";
import * as passkeys from "../../worker/routes/passkeys.ts";

/** What the files of worker/trip/ about people do. */
const P = { ...peopleOf, ...invitesOf, ...sessionsOf, ...accessLog };
const { deviceName } = P;
const SITE = "https://trips.example";
const TRIP = "trip01";
const DAY = 86_400_000;
const MIN = 60_000;
const TEST_COOKIE = "__Secure-tm_test=1";
const UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605 Version/26.0 Mobile Safari/604.1";
const ROUTES = Object.entries({ ...people.routes, ...invites.routes, ...me.routes, ...passkeys.routes }).map(
  ([k, handler]) => {
    const [method, path] = k.split(" ");
    return { method, handler, re: new RegExp(`^${path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`) };
  },
);

/** A small site: one trip, and devices with a cookie jar each. */
function site() {
  const db = memoryDb();
  const s = { db, now: 1_800_000_000_000, sent: [], codes: [] };
  const broadcast = (msg, filter) => s.sent.push({ ...msg, filtered: !!filter, filter });
  const all = (sql, ...a) => db.all(sql, ...a);
  s.person = (name) => all("SELECT * FROM people WHERE name = ?", name)[0];
  s.log = (action) =>
    all("SELECT * FROM activity WHERE col = 'people' AND action = ? ORDER BY id", action).map((r) => ({
      ...r,
      changes: JSON.parse(r.changes),
    }));
  s.device = (ua = UA) => {
    const d = { cookie: null, last: null, test: null }; // test: the cookie of an invitation's page
    const headers = (more) => {
      const cookies = [d.cookie, d.test].filter(Boolean);
      return { "User-Agent": ua, ...(cookies.length ? { Cookie: ["other=1", ...cookies].join("; ") } : {}), ...more };
    };
    const keep = (res) => {
      const c = res.headers?.get("Set-Cookie") || res.cookie;
      if (c?.startsWith(TEST_COOKIE)) d.test = c.split(";")[0];
      else if (c) {
        d.last = c;
        d.cookie = /Max-Age=0/.test(c) ? null : c.split(";")[0];
      }
      return res;
    };
    d.req = (path, o = {}) => new Request(SITE + path, { ...o, headers: headers(o.headers) });
    d.join = async (link, { method = "POST", name, once = "", cookies = "", headers: h } = {}) => {
      const [tripId, secret] = new URL(link).pathname.split("/")[2].split("~");
      return keep(
        await join(
          d.req(new URL(link).pathname, {
            method,
            headers: { Origin: SITE, ...h },
            ...(method === "POST"
              ? {
                  body: new URLSearchParams({
                    ...(name === undefined ? {} : { name }),
                    ...(once ? { once } : {}),
                    ...(cookies ? { cookies } : {}),
                  }),
                }
              : {}),
          }),
          { db, tripId, secret, now: s.now, broadcast },
        ),
      );
    };
    d.actor = () => authenticate(db, d.req(`/t/${TRIP}/api/docs`), { tripId: TRIP, now: s.now });
    d.api = async (method, path, body) => {
      const actor = await d.actor();
      if (!actor) return { status: 401 };
      const r = ROUTES.map((x) => x.method === method && [x, x.re.exec(path)]).find((x) => x && x[1]);
      const res = keep(
        await r[0].handler(
          d.req(`/t/${TRIP}/api/${path}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }),
          {
            db,
            actor,
            now: s.now,
            broadcast,
            params: { ...r[1].groups, tripId: TRIP },
            saveCode: async (c) => void s.codes.push(c),
          },
        ),
      );
      const data = await res.json();
      return Array.isArray(data) ? Object.assign(data, { status: res.status }) : { status: res.status, ...data };
    };
    d.create = async (key, o = {}) => {
      const options = await d.api("POST", "passkeys/options", { purpose: "create" });
      return options.challenge
        ? { options, ...(await d.api("POST", "passkeys", { response: key.create(options, o), label: "My key" })) }
        : options;
    };
    d.confirm = async (key, o = {}) =>
      d.api("POST", "passkeys/confirm", {
        response: key.get(await d.api("POST", "passkeys/options", { purpose: "confirm" }), o),
      });
    return d;
  };
  /** Make a code on device d; the result uses it on a new device, the way the Registry passes it on. */
  s.code = async (d) => {
    assert.equal((await d.api("POST", "me/code")).status, 200);
    const { personId } = s.codes.at(-1);
    const n = s.device();
    return async () => {
      const r = await signInWithCode(n.req("/api/code"), { db, tripId: TRIP, personId, now: s.now });
      if ("cookie" in r) n.cookie = r.cookie.split(";")[0];
      return { ...r, actor: await n.actor() };
    };
  };
  /** The trip's first owner, on a device with a passkey just checked. */
  s.owner = async (key = softPasskey()) => {
    const { token, hash } = await newToken(TRIP);
    const device = s.device();
    assert.ok(!("error" in P.addOwner(db, { now: s.now, name: "Olga", tokenHash: hash })));
    assert.equal((await device.join(`${SITE}/join/${token}`)).status, 303);
    assert.equal((await device.create(key)).status, 200);
    return device;
  };
  return s;
}
/** Someone with this role, signed in. */
async function guest(s, owner, name, role = "member") {
  const r = await owner.api("POST", "people", { name, role });
  const d = s.device();
  assert.equal(r.status, 200, JSON.stringify(r));
  assert.equal((await d.join(r.join)).status, 303);
  return d;
}

test("a new trip's first owner: a viewer until the passkey is made", async () => {
  const s = site();
  const { token, hash } = await newToken(TRIP);
  const d = s.device();
  const key = softPasskey();
  P.addOwner(s.db, { now: s.now, name: "Olga", tokenHash: hash });
  await d.join(`${SITE}/join/${token}`);
  assert.equal((await d.actor()).role, "viewer");
  assert.equal(P.passkeyNeed(s.db, await d.actor(), s.now), "create");
  assert.equal((await d.api("POST", "people", { name: "Ann", role: "member" })).error, "owner_only");
  const made = await d.create(key);
  assert.equal(made.status, 200);
  assert.deepEqual(made.options.authenticatorSelection, {
    residentKey: "required",
    requireResidentKey: true,
    userVerification: "required",
  });
  assert.equal(made.options.rp.id, "trips.example");
  assert.match(Buffer.from(made.options.user.id, "base64url").toString(), /^trip01~[\w-]{20,}$/);
  const a = await d.actor();
  assert.equal(a.role, "owner");
  assert.equal(P.passkeyNeed(s.db, a, s.now), undefined);
  assert.equal(s.person("Olga").owner_until, null);
  assert.deepEqual(s.log("role")[0].changes, { role: ["viewer", "owner"] });
});

test("only hashes are kept, and the byte count stays right", async () => {
  const s = site();
  const o = await s.owner();
  const secrets = [o.cookie.split("~")[1]];
  const p = await o.api("POST", "people", { name: "Ann", role: "editor" });
  const bot = await o.api("POST", "people", { name: "Helper", role: "assistant" });
  secrets.push(p.join.split("~")[1], bot.token.split("~")[1], (await o.api("POST", "me/code")).code);
  const dump =
    JSON.stringify(
      ["people", "sessions", "invites", "activity", "meta", "passkeys", "challenges"].map((t) =>
        s.db.all(`SELECT * FROM ${t}`),
      ),
    ) + JSON.stringify(s.codes);
  for (const x of secrets) {
    assert.ok(x.length >= 8);
    assert.ok(!dump.includes(x));
  }
  await guest(s, o, "Ben");
  await o.api("DELETE", `people/${s.person("Ben").id}`);
  s.now += 91 * DAY;
  P.purgeAccess(s.db, s.now);
  assert.equal(Number(getMeta(s.db, "bytes")), countBytes(s.db));
});

test("an invitation: looking uses nothing, joining uses it once", async () => {
  const s = site();
  const o = await s.owner();
  const { join: link } = await o.api("POST", "people", { name: "Ann <b>", role: "member" });
  assert.equal(link, undefined, "a name with markup is refused");
  const r = await o.api("POST", "people", { name: "Ann", role: "member" });
  const d = s.device();
  const before = s.db.all("SELECT * FROM sessions").length;
  for (const method of ["GET", "HEAD", "GET"]) {
    const page = await d.join(r.join, { method });
    assert.equal(page.status, 200);
    assert.equal(page.headers.get("Cache-Control"), "no-store");
    const html = await page.text();
    if (method === "GET") assert.match(html, /Ann, Olga invited you.*<form method="post">/s);
    else assert.equal(html, "");
  }
  assert.equal(s.db.all("SELECT * FROM sessions").length, before);
  assert.equal((await d.join(r.join, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await d.join(r.join, { headers: { Origin: "null" } })).status, 403);
  const ok = await d.join(r.join);
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get("Location"), `/t/${TRIP}/`);
  assert.match(
    d.last,
    new RegExp(`^${cookieName(TRIP)}=trip01~[\\w-]{32}; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Lax$`),
  );
  assert.equal((await d.actor()).name, "Ann");
  assert.equal((await d.api("GET", "people")).length, 2);
  assert.equal(P.passkeyNeed(s.db, await d.actor(), s.now), undefined, "nobody but owners is asked for a passkey");
  assert.equal((await s.device().join(r.join)).status, 404, "used");
});

/** The fields of an invitation's form, as the button sends them. */
async function formOf(page) {
  const html = await page.text();
  return Object.fromEntries([...html.matchAll(/type="hidden" name="(\w+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
}

test("a browser that keeps no cookies uses nothing up: the page says so, and the link still works", async () => {
  const s = site();
  const o = await s.owner();
  const personal = (await o.api("POST", "people", { name: "Ann", role: "member" })).join;
  const group = (await o.api("POST", "invites", { role: "member", max_uses: 1 })).join;
  const state = () =>
    JSON.stringify(["people", "sessions", "invites", "activity"].map((t) => s.db.all(`SELECT * FROM ${t}`)));
  for (const [link, name] of [
    [personal, undefined],
    [group, "Ben"],
  ]) {
    const before = state();
    const d = s.device();
    let page = await d.join(link, { method: "GET" });
    assert.equal(
      page.headers.get("Set-Cookie"),
      `${TEST_COOKIE}; Max-Age=86400; Path=/join; Secure; HttpOnly; SameSite=Lax`,
    );
    for (let press = 0; press < 3; press++) {
      d.test = null; // blocked
      page = await d.join(link, { name, ...(await formOf(page)) });
      const text = await page.clone().text();
      assert.equal(page.status, 400);
      assert.match(text, /role="alert">This browser doesn’t keep the sign-in\. Allow cookies.*The link still works\./);
      if (name) assert.match(text, /value="Ben">/, "what was typed stays");
      assert.ok(!text.includes("aria-invalid"), "nothing is wrong with the name");
    }
    assert.equal(state(), before);
    // cookies allowed: the page as it is now, without loading it again
    assert.equal((await d.join(link, { name, ...(await formOf(page)) })).status, 303);
    assert.equal((await d.actor()).name, name || "Ann");
    // a dead link is one, whatever the browser keeps
    assert.equal((await s.device().join(link, { name: "Cleo", cookies: "1" })).status, 404);
  }
});

test("an invitation opened, loaded again and pressed twice: one session, and only the page with the button sets its cookie", async () => {
  const s = site();
  const o = await s.owner();
  const link = (await o.api("POST", "people", { name: "Ann", role: "member" })).join;
  const d = s.device();
  assert.equal((await d.join(link, { method: "HEAD" })).headers.get("Set-Cookie"), null);
  await d.join(link, { method: "GET" });
  const form = await formOf(await d.join(link, { method: "GET" }));
  assert.equal(form.cookies, "1");
  const [first, second] = [await d.join(link, form), await d.join(link, form)];
  assert.deepEqual([first.status, second.status], [303, 303]);
  assert.equal(s.db.all("SELECT * FROM sessions WHERE person_id = ?", s.person("Ann").id).length, 1);
  assert.equal((await s.device().join(link, { method: "GET" })).headers.get("Set-Cookie"), null, "a dead link");
});

test("the form of an invitation is read up to its limit, also when it doesn't say how long it is", async () => {
  const s = site();
  const o = await s.owner();
  const link = (await o.api("POST", "invites", { role: "member" })).join;
  const [tripId, secret] = new URL(link).pathname.split("/")[2].split("~");
  const send = async (length) => {
    let read = 0;
    const body = new ReadableStream({
      pull(c) {
        if (read >= length) return c.close();
        const piece = new TextEncoder().encode(read ? "x".repeat(1000) : "name=Ben&x=".padEnd(1000, "x"));
        read += piece.length;
        c.enqueue(piece);
      },
    });
    const headers = { Origin: SITE, "Content-Type": "application/x-www-form-urlencoded" };
    const req = new Request(link, /** @type {any} */ ({ method: "POST", headers, body, duplex: "half" }));
    assert.equal(req.headers.get("Content-Length"), null);
    return { res: await join(req, { db: s.db, tripId, secret, now: s.now }), read };
  };
  const long = await send(5_000_000);
  assert.deepEqual([long.res.status, (await long.res.json()).error], [413, "too_large"]);
  assert.ok(long.read < 20_000, `${long.read} bytes were read`);
  assert.equal(s.person("Ben"), undefined);
  assert.equal((await send(4000)).res.status, 303);
});

test("small JSON bodies are read up to their limit, also when they don't say how long they are", async () => {
  const read = async (length, max) => {
    let sent = 0;
    const body = new ReadableStream({
      pull(c) {
        if (sent >= length) return c.close();
        const piece = new TextEncoder().encode(sent ? " ".repeat(1000) : '{"a":1}'.padEnd(1000));
        sent += piece.length;
        c.enqueue(piece);
      },
    });
    const req = new Request(SITE, /** @type {any} */ ({ method: "POST", body, duplex: "half" }));
    return { body: await readBody(req, max), sent };
  };
  assert.deepEqual((await read(10_000)).body, { a: 1 });
  const long = await read(5_000_000);
  assert.equal(long.body, null);
  assert.ok(long.sent < 30_000, `${long.sent} bytes were read`);
  assert.deepEqual((await read(20_000, 20_000)).body, { a: 1 });
  assert.equal((await read(21_000, 20_000)).body, null);
  const text = (body) => readBody(new Request(SITE, { method: "POST", body }));
  assert.deepEqual(
    [await text(""), await text("[1]"), await text("{"), await text('{"a":"é"}')],
    [{}, null, null, { a: "é" }],
  );
});

test("the trip opens in the language the invitation's page spoke: the first time, and only when nothing else was chosen", async () => {
  const s = site();
  const o = await s.owner();
  const he = { "Accept-Language": "he-IL,he;q=0.9,en;q=0.5" };
  const add = async (name, lang) => (await o.api("POST", "people", { name, role: "member", lang })).join;
  const invite = async (name) => (await o.api("POST", "invites", { person: s.person(name).id })).join;
  await s.device().join(await add("Zoe"), { headers: he });
  assert.equal(s.person("Zoe").lang, "en", "a language the trip doesn't have");
  s.db.run(
    "INSERT INTO docs (col, id, data, updated_at) VALUES ('i18n', 'he', '{\"name\":\"עברית\",\"strings\":{}}', 0)",
  );
  const link = await add("Ann");
  const d = s.device();
  await d.join(link, { method: "GET", headers: he });
  assert.equal(s.person("Ann").lang, "en", "looking changes nothing");
  await d.join(link, { headers: he });
  assert.equal(s.person("Ann").lang, "he");
  await d.api("POST", "me", { lang: "en" });
  await s.device().join(await invite("Ann"), { headers: he });
  assert.equal(s.person("Ann").lang, "en", "a later sign-in never changes it");
  s.now += 31 * DAY;
  s.db.run("UPDATE sessions SET revoked_at = 1 WHERE person_id = ?", s.person("Ann").id);
  P.purgeAccess(s.db, s.now);
  await s.device().join(await invite("Ann"), { headers: he });
  assert.equal(s.person("Ann").lang, "en", "nor when the first session is long gone");
  s.now += 100 * DAY;
  P.purgeAccess(s.db, s.now);
  assert.equal(s.db.all("SELECT 1 FROM sessions WHERE person_id = ?", s.person("Ann").id).length, 1);
  s.db.run("DELETE FROM sessions WHERE person_id = ?", s.person("Ann").id); // as a long time after signing out
  await s.device().join(await invite("Ann"), { headers: he });
  assert.equal(s.person("Ann").lang, "en", "nor when the history has forgotten it too");
  await s.device().join(await add("Dan", "sk"), { headers: he });
  assert.equal(s.person("Dan").lang, "sk", "what the owner chose stays");
  await s.device().join(await add("Eva"), { headers: { "Accept-Language": "en-GB" } });
  assert.equal(s.person("Eva").lang, "en");
});

test("two presses at once make one session", async () => {
  const s = site();
  const o = await s.owner();
  const r = await o.api("POST", "people", { name: "Ann", role: "member" });
  const [a, b] = [s.device(), s.device()];
  assert.deepEqual((await Promise.all([a.join(r.join), b.join(r.join)])).map((x) => x.status).sort(), [303, 404]);
  assert.equal(s.db.all("SELECT * FROM sessions WHERE person_id = ?", s.person("Ann").id).length, 1);
});

test("the same form sent twice, or again because the answer got lost, signs the same device in", async () => {
  const s = site();
  const o = await s.owner();
  const page = async (link) =>
    /name="once" value="([\w-]{32})"/.exec(await (await s.device().join(link, { method: "GET" })).text())[1];
  const personal = (await o.api("POST", "people", { name: "Ann", role: "member" })).join;
  const group = (await o.api("POST", "invites", { role: "member", max_uses: 5 })).join;
  for (const [link, name, who] of [
    [personal, undefined, "Ann"],
    [group, "Ben", "Ben"],
  ]) {
    const once = await page(link);
    const first = s.device();
    const again = s.device(); // the second one never got the first's cookie
    assert.notEqual(await page(link), once);
    assert.equal((await first.join(link, { name, once })).status, 303);
    assert.equal((await again.join(link, { name, once })).status, 303, `${who}: sent again`);
    assert.equal(again.cookie, first.cookie);
    assert.equal((await again.actor()).name, who);
    assert.equal(s.db.all("SELECT * FROM sessions WHERE person_id = ?", s.person(who).id).length, 1);
    assert.equal(s.log("signin").filter((e) => e.name === who).length, 1);
    assert.equal(
      (await s.device().join(link, { name, once: await page(group) })).status,
      who === "Ann" ? 404 : 400,
      "another form is someone else",
    );
    // Signed out: the old form brings nobody back.
    await first.api("DELETE", "me");
    assert.equal((await again.join(link, { name: "Cleo", once })).status, who === "Ann" ? 404 : 200);
    assert.equal(await again.actor(), null);
  }
  assert.equal((await o.api("GET", "invites"))[0].uses, 1);
});

test("the link in the chat, used up or ended, still leads someone who is in to the trip, and nobody else", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const a = s.device();
  const b = s.device();
  const personal = (await o.api("POST", "people", { name: "Ann", role: "member", days: 1 })).join;
  const group = (await o.api("POST", "invites", { role: "member", max_uses: 1 })).join;
  await a.join(personal);
  await b.join(group, { name: "Ben" });
  const all = s.db.all("SELECT * FROM sessions").length;
  const opened = async (d, link, method = "GET") => {
    const r = await d.join(link, { method });
    return [r.status, r.headers.get("Location"), r.headers.get("Set-Cookie")];
  };
  s.now += 2 * DAY;
  for (const method of ["GET", "HEAD", "POST"]) {
    assert.deepEqual(await opened(a, personal, method), [303, `/t/${TRIP}/`, null]);
    assert.deepEqual(await opened(b, group, method), [303, `/t/${TRIP}/`, null]);
    for (const [d, link] of [
      [b, personal],
      [s.device(), personal],
      [s.device(), group],
      [a, `${SITE}/join/${TRIP}~${"x".repeat(32)}`],
    ])
      assert.equal((await opened(d, link, method))[0], 404);
  }
  assert.equal(s.db.all("SELECT * FROM sessions").length, all);
  await o.confirm(key);
  await o.api("DELETE", `people/${s.person("Ann").id}`);
  assert.equal((await opened(a, personal))[0], 404, "removed: her old device is out");
});

test("a change of someone reaches their own phones too, also those that show no people", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const ann = await guest(s, o, "Ann");
  const id = s.person("Ann").id;
  const heard = (personId) => {
    const m = s.sent.filter((x) => x.type === "people").at(-1);
    return !!m.filter({ personId, role: "member", people: false });
  };
  await o.api("PATCH", `people/${id}`, { role: "viewer" });
  assert.ok(heard(id));
  assert.ok(!heard("someone else"));
  assert.ok(!heard((await o.actor()).id));
  await o.api("PATCH", `people/${id}`, { role: "owner" });
  s.sent.length = 0;
  await ann.create(softPasskey()); // her other phones now have to show it
  assert.ok(heard(id));
  assert.ok(!heard((await o.actor()).id));
});

test("an invitation that was just used, or has ended, can't be cancelled any more", async () => {
  const s = site();
  const o = await s.owner();
  const r = await o.api("POST", "people", { name: "Ann", role: "member", days: 1 });
  const [i] = await o.api("GET", "invites");
  await s.device().join(r.join);
  assert.equal((await o.api("DELETE", `invites/${i.id}`)).error, "not_found");
  await o.api("POST", "invites", { role: "member", days: 1 });
  const [g] = await o.api("GET", "invites");
  s.now += DAY;
  assert.equal((await o.api("DELETE", `invites/${g.id}`)).error, "not_found");
  assert.equal(s.log("end-link").length, 0);
});

test("another passkey: when the check gets too old while it is made, the same answer counts after a new check", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const second = softPasskey();
  s.now += 4 * MIN;
  const response = second.create(await o.api("POST", "passkeys/options", { purpose: "create" }));
  s.now += 2 * MIN;
  assert.equal((await o.api("POST", "passkeys", { response })).error, "passkey_needed");
  assert.equal((await o.confirm(key)).status, 200);
  assert.equal((await o.api("POST", "passkeys", { response })).status, 200);
  assert.equal((await o.api("POST", "passkeys", { response })).error, "invalid_argument", "used up");
  assert.equal((await o.api("GET", "passkeys")).length, 2);
});

test("a used, expired, revoked or unknown link, and a trip that doesn't exist, give the same page", async () => {
  const s = site();
  const o = await s.owner();
  const pages = [];
  const make = async (name) => (await o.api("POST", "people", { name, role: "member", days: 1 })).join;
  const used = await make("Ann");
  const revoked = await make("Ben");
  const replaced = await make("Cleo");
  const expired = await make("Dan");
  const d = s.device();
  await d.join(used);
  await o.api(
    "DELETE",
    `invites/${(await o.api("GET", "invites")).find((i) => i.person_id === s.person("Ben").id).id}`,
  );
  await o.api("POST", "invites", { person: s.person("Cleo").id });
  for (const l of [used, revoked, replaced, `${SITE}/join/${TRIP}~${"x".repeat(32)}`])
    for (const method of ["GET", "POST"]) pages.push(await s.device().join(l, { method }));
  s.now += DAY;
  pages.push(await s.device().join(expired, { method: "GET" }));
  pages.push(
    await join(new Request(`${SITE}/join/nosuchtrip~${"x".repeat(32)}`), {
      db: null,
      tripId: "nosuchtrip",
      secret: "x".repeat(32),
      now: s.now,
    }),
  );
  const [first, ...others] = await Promise.all(
    pages.map(async (p) => `${p.status} ${JSON.stringify([...p.headers])} ${await p.text()}`),
  );
  assert.match(first, /^404 .*doesn’t work any more.*Show a code/s);
  assert.match(first, /⋯ → People → Show a code/);
  assert.match(
    first,
    /<a class="go" href="\/#join">Enter a code<\/a>.*<a class="all" href="\/">To the front page<\/a>/,
  ); // which has their trips, if they are in any
  for (const x of others) assert.equal(x, first);
});

test("the join page speaks the trip's languages and escapes everything", async () => {
  const s = site();
  const o = await s.owner();
  const doc = (col, id, data) =>
    s.db.run("INSERT INTO docs (col, id, data, updated_at) VALUES (?, ?, ?, 0)", col, id, JSON.stringify(data));
  doc("i18n", "he", { name: "עברית", strings: { [SERVER_KEYS[0]]: "<i>הצטרפות" } });
  doc("trip", "config", { title: "Lisbon <script>", local: { he: { title: "ליסבון" } } });
  const { join: link } = await o.api("POST", "invites", { role: "member" });
  const he = await (
    await s.device().join(link, { method: "GET", headers: { "Accept-Language": "he-IL,he;q=0.9" } })
  ).text();
  const en = await (await s.device().join(link, { method: "GET" })).text();
  assert.match(he, /<html lang="he" dir="rtl"/);
  assert.match(he, /ליסבון/);
  assert.match(he, /&#60;i&#62;הצטרפות/);
  assert.ok(en.includes("Lisbon &#60;script&#62;") && !en.includes("<script"));
  const again = await s.device().join(link, { name: `"><script>` });
  assert.equal(again.status, 400);
  assert.ok(!(await again.text()).includes("<script"));
});

test("the join page: the trip, its place and days and who invites; a chat's preview names none of them", async () => {
  const s = site();
  const o = await s.owner();
  const config = {
    title: "Olives and hills",
    city: "Granada",
    start: "2027-04-10",
    end: "2027-04-15",
    preset: "nature",
    color: "#123456",
    local: { he: { city: "גרנדה" } },
  };
  s.db.run("INSERT INTO docs (col, id, data, updated_at) VALUES ('trip', 'config', ?, 0)", JSON.stringify(config));
  s.db.run("INSERT INTO docs (col, id, data, updated_at) VALUES ('i18n', 'he', '{\"name\":\"עברית\"}', 0)");
  const look = async (link, headers = {}) => (await s.device().join(link, { method: "GET", headers })).text();
  const { join: hers } = await o.api("POST", "people", { name: "Ann", role: "member" });
  const [head, body] = (await look(hers)).split("</head>");
  assert.match(body, /Ann, Olga invited you<\/p><h1 dir="auto">Olives and hills<\/h1>/);
  assert.match(body, /<bdi>Granada<\/bdi>, <bdi>April 10\s–\s15, 2027<\/bdi>/);
  assert.match(body, /--pic:#123456/);
  assert.match(body, /No account needed\./);
  assert.match(head, /<meta property="og:title" content="You’re invited to a trip map">/);
  assert.match(head, /<meta name="robots" content="noindex,nofollow">/);
  assert.doesNotMatch(head, /Ann|Olga|Olives|Granada|2027-|April|~/);
  assert.match(await look(hers, { "Accept-Language": "he" }), /dir="rtl" data-script="other".*גרנדה.*באפריל 2027/s);
  // the dates as in the visitor's region, if its language is the page's
  const datesFor = async (accept) => /10\s?–\s?15 April 2027/.test(await look(hers, { "Accept-Language": accept }));
  assert.ok(await datesFor("en-GB,en;q=0.9"));
  assert.ok(!(await datesFor("en-US,en;q=0.9")) && !(await datesFor("en-!!")));
  assert.ok(await datesFor("fr-FR,en-GB;q=0.8"), "their second language");
  const { join: everyone } = await o.api("POST", "invites", { role: "member" });
  assert.match(await look(everyone), /"hello">Olga invited you</);
  // used up, it says nothing of all that
  await s.device().join(hers);
  assert.doesNotMatch(await look(hers), /Ann|Olga|Olives|Granada|2027|#123456/);
  // who isn't on the trip any more is not named
  s.db.run("UPDATE people SET revoked_at = 1 WHERE name = 'Olga'");
  assert.match(await look(everyone), /"hello">You’re invited to a trip</);
});

test("devices: a limit per person, refused ones are logged, and nothing is used up", async () => {
  const s = site();
  const o = await s.owner();
  const ann = await guest(s, o, "Ann");
  const id = s.person("Ann").id;
  const annSession = (await ann.actor()).sessionId;
  const more = async () => {
    const d = s.device();
    const l = (await o.api("POST", "invites", { person: id })).join;
    return { d, l, r: await d.join(l) };
  };
  assert.equal(LIMITS.devices.default, 3);
  await more();
  await more();
  const full = await more();
  assert.equal(full.r.status, 403);
  assert.match(await full.r.text(), /as many devices as allowed/);
  await full.d.join(full.l);
  assert.equal(s.log("blocked").length, 1, "logged once in ten minutes");
  const listed = (await o.api("GET", "people")).find((p) => p.name === "Ann");
  assert.equal(listed.devices.length, 3);
  assert.equal(listed.devices[0].device, "iPhone · Safari");
  const other = listed.devices.find((x) => x.id !== annSession);
  assert.equal((await o.api("POST", `people/${id}/signout`, { device: other.id })).status, 200);
  assert.equal((await full.d.join(full.l)).status, 303, "the same link still works");
  assert.equal((await o.api("PATCH", `people/${id}`, { max_devices: 9 })).status, 400);
  assert.equal((await o.api("PATCH", `people/${id}`, { max_devices: 1 })).status, 200);
  assert.equal((await ann.api("DELETE", "me")).status, 200);
  assert.equal(ann.cookie, null);
  assert.equal(await ann.actor(), null);
});

test("someone else's invitation ends the session that was there, only once the new one exists", async () => {
  const s = site();
  const o = await s.owner();
  const d = await guest(s, o, "Ann");
  const old = d.cookie;
  const ben = await o.api("POST", "people", { name: "Ben", role: "viewer" });
  await d.join(ben.join, { method: "GET" });
  await d.join(`${SITE}/join/${TRIP}~${"y".repeat(32)}`);
  assert.equal((await d.actor()).name, "Ann", "neither looking nor a dead link signs anyone out");
  const [annSession] = s.db.all("SELECT id FROM sessions WHERE person_id = ?", s.person("Ann").id);
  await d.join(ben.join);
  assert.equal((await d.actor()).name, "Ben");
  d.cookie = old;
  assert.equal(await d.actor(), null);
  assert.ok(s.sent.some((m) => m.type === "kick" && m.sids.includes(annSession.id)));
  // your own invitation on a device that is already yours changes nothing, and opens the trip without its page
  const e = await guest(s, o, "Cleo");
  const l = (await o.api("POST", "invites", { person: s.person("Cleo").id })).join;
  const cookie = e.cookie;
  assert.equal((await e.join(l, { method: "GET" })).status, 303);
  assert.equal((await e.join(l)).status, 303);
  assert.equal(e.cookie, cookie);
  assert.equal((await o.join(l, { method: "GET" })).status, 200, "someone else's is a question");
  assert.equal((await s.device().join(l)).status, 303);
});

test("the group link: off until made, a role, a name, a cap, an expiry", async () => {
  const s = site();
  const o = await s.owner();
  assert.equal((await o.api("GET", "invites")).length, 0);
  for (const bad of [
    { role: "owner" },
    { role: "assistant" },
    { role: "member", max_uses: 0 },
    { role: "member", max_uses: 1e6 },
    { role: "member", days: 31 },
    { role: "member", days: 1.5 },
    {},
    { role: "member", person: "x" },
  ])
    assert.equal((await o.api("POST", "invites", bad)).status, 400, JSON.stringify(bad));
  const first = await o.api("POST", "invites", { role: "member" });
  const l = (await o.api("POST", "invites", { role: "editor", max_uses: 2, days: 2 })).join;
  assert.equal(
    (await s.device().join(first.join, { name: "Ann" })).status,
    404,
    "a new group link replaces the old one",
  );
  const a = s.device();
  const b = s.device();
  for (const name of [undefined, " ", "<b>", "host", "x".repeat(41), "olga"])
    assert.equal((await a.join(l, { name })).status, 400, name);
  assert.equal((await a.join(l, { name: " Ann  Lee " })).status, 303);
  assert.equal((await a.actor()).role, "editor");
  assert.equal((await a.actor()).name, "Ann Lee");
  await a.join(l, { name: "Again" });
  assert.equal((await a.actor()).name, "Ann Lee", "someone already in stays who they are");
  const before = JSON.stringify(
    ["people", "sessions", "invites", "activity"].map((x) => s.db.all(`SELECT * FROM ${x}`)),
  );
  const opened = await a.join(l, { method: "GET" });
  assert.deepEqual(
    [opened.status, opened.headers.get("location")],
    [303, `/t/${TRIP}/`],
    "and goes straight to the trip",
  );
  const after = JSON.stringify(
    ["people", "sessions", "invites", "activity"].map((x) => s.db.all(`SELECT * FROM ${x}`)),
  );
  assert.equal(after, before, "opening it changes nothing");
  assert.equal((await b.join(l, { method: "GET" })).status, 200, "anyone else sees the page");
  assert.equal((await b.join(l, { name: "Ben" })).status, 303);
  assert.equal((await s.device().join(l, { name: "Cleo" })).status, 404, "the cap");
  assert.equal(s.db.all("SELECT * FROM people").length, 3);
  const late = (await o.api("POST", "invites", { role: "viewer", days: 2 })).join;
  s.now += 2 * DAY;
  assert.equal((await s.device().join(late, { name: "Dan" })).status, 404);
});

test("sessions: this trip's cookie only, renewed while used, idle expiry off unless the trip sets it", async () => {
  const s = site();
  const o = await s.owner();
  const d = await guest(s, o, "Ann");
  assert.equal((await d.actor()).renew, undefined);
  s.now += 16 * MIN;
  assert.equal((await d.actor()).renew, true);
  assert.equal((await d.actor()).renew, undefined, "written down at most every 15 minutes");
  assert.equal(renewCookie(d.req("/"), TRIP), d.last);
  assert.equal(renewCookie(d.req("/"), "trip02"), null);
  const as = (cookie, tripId = TRIP) =>
    authenticate(s.db, new Request(`${SITE}/t/${tripId}/api/docs`, { headers: { Cookie: cookie } }), {
      tripId,
      now: s.now,
    });
  const token = d.cookie.split("=")[1];
  assert.equal(await as(`${cookieName("trip02")}=${token}`, "trip02"), null);
  assert.equal(await as(`${cookieName(TRIP)}=${token.replace("trip01", "trip02")}`), null);
  assert.equal(await as(`${cookieName(TRIP)}=${token}x`), null);
  const invite = await o.api("POST", "people", { name: "Ben", role: "editor" });
  assert.equal(
    await as(`${cookieName(TRIP)}=${invite.join.split("/join/")[1]}`),
    null,
    "an invitation is not a session",
  );
  s.now += 364 * DAY;
  assert.ok(await d.actor(), "a year later");
  s.db.run("INSERT INTO docs (col, id, data, updated_at) VALUES ('trip', 'config', '{\"idleDays\":10}', 0)");
  s.now += 9 * DAY;
  assert.ok(await d.actor());
  s.now += 11 * DAY;
  assert.equal(await d.actor(), null);
});

test("connector tokens work on /mcp only, and nothing else works there", async () => {
  const s = site();
  const o = await s.owner();
  const { token, person } = await o.api("POST", "people", { name: "Claude", role: "assistant" });
  const ask = (path, headers = {}) =>
    authenticate(s.db, new Request(SITE + path, { headers }), { tripId: TRIP, now: s.now });
  const { tokenHash, ...bot } = await ask(`/mcp/${token}`);
  assert.deepEqual(bot, { id: person.id, name: "Claude", role: "assistant" });
  assert.equal(s.db.all("SELECT token_hash h FROM people WHERE id = ?", person.id)[0].h, tokenHash);
  assert.equal((await ask(`/mcp/${token.replace("~", "%7E")}`)).id, person.id, "a link whose ~ an app rewrote");
  assert.equal((await ask("/mcp", { Authorization: `Bearer ${token}` })).role, "assistant");
  assert.equal(await ask(`/t/${TRIP}/api/docs`, { Authorization: `Bearer ${token}` }), null);
  assert.equal(await ask(`/t/${TRIP}/api/docs`, { Cookie: `${cookieName(TRIP)}=${token}` }), null);
  assert.equal((await s.device().join(`${SITE}/join/${token}`)).status, 404);
  assert.equal(await ask("/mcp", { Cookie: o.cookie }), null);
  assert.equal(await ask(`/mcp/${o.cookie.split("=")[1]}`), null);
  assert.equal((await o.api("POST", "invites", { person: person.id })).status, 400);
  assert.equal((await o.api("PATCH", `people/${person.id}`, { role: "owner" })).status, 400);
  const next = await o.api("POST", `people/${person.id}/token`);
  assert.equal(await ask(`/mcp/${token}`), null);
  assert.ok(await ask(`/mcp/${next.token}`));
  assert.ok(!(await (await guest(s, o, "Ann")).api("GET", "people")).some((p) => p.role === "assistant"));
  await o.api("DELETE", `people/${person.id}`);
  assert.equal(await ask(`/mcp/${next.token}`), null);
});

test("an owner sees when an assistant's address was used last, noted at most every 15 minutes", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const { token, person } = await o.api("POST", "people", { name: "Helper", role: "assistant" });
  const use = (t = token) => authenticate(s.db, new Request(`${SITE}/mcp/${t}`), { tripId: TRIP, now: s.now });
  const listed = async (d = o) => (await d.api("GET", "people")).find((p) => p.id === person.id);
  assert.equal((await listed()).last_used, null, "never");
  await use(`${token}x`);
  assert.equal((await listed()).last_used, null, "a wrong address is no use of it");
  const first = s.now;
  await use();
  s.now += 14 * MIN;
  await use();
  assert.equal((await listed()).last_used, first);
  s.now += MIN;
  await use();
  assert.equal((await listed()).last_used, s.now);
  await o.confirm(key);
  const { token: next } = await o.api("POST", `people/${person.id}/token`);
  assert.equal((await listed()).last_used, null, "a new address was never used");
  await use();
  assert.equal((await listed()).last_used, null, "nor is it used by the old one");
  await use(next);
  assert.equal((await listed()).last_used, s.now);
  assert.ok(!("last_used" in (await o.api("GET", "people")).find((p) => p.name === "Olga")));
  await o.api("DELETE", `people/${person.id}`);
  assert.equal((await listed()).last_used, null);
  assert.equal(s.db.all("SELECT 1 FROM meta WHERE k LIKE 'used:%'").length, 0);
});

test("only an owner manages people, and what matters asks for the passkey again", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const ann = await guest(s, o, "Ann", "editor");
  const id = s.person("Ann").id;
  const bot = await o.api("POST", "people", { name: "Helper", role: "assistant" });
  const all = [
    ["POST", "people", { name: "X", role: "viewer" }],
    ["PATCH", `people/${id}`, { role: "owner" }],
    ["DELETE", `people/${id}`],
    ["POST", `people/${id}/signout`, {}],
    ["POST", `people/${id}/restore`],
    ["POST", `people/${id}/token`],
    ["GET", "invites"],
    ["POST", "invites", { role: "editor" }],
    ["DELETE", "invites/x"],
    ["GET", "passkeys"],
    ["DELETE", "passkeys/x"],
  ];
  for (const [m, p, b] of all) assert.equal((await ann.api(m, p, b)).error, "owner_only", `${m} ${p}`);
  assert.equal((await ann.api("POST", "passkeys/options", { purpose: "create" })).error, "forbidden");
  s.now += LIMITS.freshMs + 1;
  const olga = s.person("Olga").id;
  const guarded = [
    ["POST", "people", { name: "Bob", role: "owner" }],
    ["POST", "people", { name: "Bot", role: "assistant" }],
    ["PATCH", `people/${id}`, { role: "owner" }],
    ["DELETE", `people/${id}`],
    ["POST", `people/${bot.person.id}/token`],
    ["POST", "invites", { person: olga }],
    ["DELETE", "passkeys/x"],
    ["POST", "passkeys/options", { purpose: "create" }],
  ];
  for (const [m, p, b] of guarded) assert.equal((await o.api(m, p, b)).error, "passkey_needed", `${m} ${p}`);
  assert.equal((await o.api("PATCH", `people/${id}`, { role: "viewer" })).status, 200, "lowering a role does not");
  assert.equal((await o.api("PATCH", `people/${id}`, { role: "member" })).error, "passkey_needed", "raising it does");
  assert.equal((await o.confirm(key)).status, 200);
  assert.equal((await o.api("PATCH", `people/${id}`, { role: "member" })).status, 200);
  assert.equal((await ann.actor()).role, "member");
});

test("a request held open while its owner is signed out changes nothing", async () => {
  const s = site();
  const o = await s.owner();
  const actor = await o.actor();
  s.db.run("UPDATE sessions SET revoked_at = 1");
  const res = await people.routes["POST people"](
    new Request(SITE, { method: "POST", body: '{"name":"X","role":"viewer"}' }),
    { db: s.db, actor, now: s.now, params: { tripId: TRIP }, broadcast() {} },
  );
  assert.equal(res.status, 403);
  // …nor does someone's choice of a language
  const own = await me.routes["POST me"](new Request(SITE, { method: "POST", body: '{"lang":"he"}' }), {
    db: s.db,
    actor,
    now: s.now,
    params: { tripId: TRIP },
    broadcast() {},
  });
  assert.deepEqual([own.status, s.person("Olga").lang], [401, "en"]);
});

test("rename changes one row and keeps names unique", async () => {
  const s = site();
  const o = await s.owner();
  const d = await guest(s, o, "Ann");
  const id = s.person("Ann").id;
  await guest(s, o, "Ünal");
  assert.equal((await o.api("PATCH", `people/${id}`, { name: "ünal" })).error, "exists");
  const places = JSON.stringify(s.db.all("SELECT * FROM docs"));
  assert.equal((await o.api("PATCH", `people/${id}`, { name: "Anna" })).status, 200);
  assert.equal(JSON.stringify(s.db.all("SELECT * FROM docs")), places);
  assert.deepEqual([(await d.actor()).id, (await d.actor()).name], [id, "Anna"]);
  assert.deepEqual(s.log("rename")[0].changes, { name: ["Ann", "Anna"] });
  assert.equal((await o.api("PATCH", `people/${id}`, { token_hash: "x" })).status, 400);
  assert.ok(
    s.sent.filter((m) => m.type === "people").every((m) => m.filtered),
    "only to those who show people",
  );
});

test("a Hebrew name with a geresh or gershayim is a name", async () => {
  const s = site();
  const o = await s.owner();
  for (const name of ["ג׳ורג׳", "צ׳רלי", "רמב״ם"]) {
    await guest(s, o, name);
    assert.equal(s.person(name)?.name, name);
  }
});

test("names with an emoji, an & or the joiners of Persian; two that look the same are the same", async () => {
  const s = site();
  const o = await s.owner();
  const named = async (name) => (await o.api("POST", "people", { name, role: "member" })).status;
  for (const name of ["Dana 🦛", "Ann & Ben", "علی\u200cرضا", "Mum 👩\u200d🍳", "Lee 👍🏽", "Zoe ❤\ufe0f"]) {
    assert.equal(await named(name), 200, name);
    assert.ok(s.person(name), `${name} is kept as it was typed`);
  }
  assert.equal(await named("علیرضا"), 409, "the same but for what nobody sees");
  assert.equal(await named("Da\u200dna 🦛"), 409);
  assert.equal(await named("Kim\u200d"), 200);
  assert.ok(s.person("Kim"), "a joiner that joins nothing doesn't stay");
  for (const name of ["🦛", "\u200d", "clau\u200dde", "<b>Ann</b>", "Ann\u202eneB"])
    assert.equal(await named(name), 400, name);
});

test("an archived trip: its group link brings nobody in until it is active again; who is on the trip still gets in", async () => {
  const s = site();
  const o = await s.owner();
  const group = (await o.api("POST", "invites", { role: "member", max_uses: 5 })).join;
  const personal = (await o.api("POST", "people", { name: "Ann", role: "member" })).join;
  const ben = s.device();
  const form = { name: "Ben", once: "b".repeat(32) };
  assert.equal((await ben.join(group, form)).status, 303);
  setMeta(s.db, "status", "archived");
  for (const method of ["GET", "POST"]) {
    const page = await s.device().join(group, { method, name: "Cleo" });
    assert.equal(page.status, 403, method);
    const text = await page.text();
    assert.match(text, /is archived/);
    assert.doesNotMatch(text, /<form/);
  }
  assert.equal(s.person("Cleo"), undefined);
  assert.equal((await ben.join(group, form)).status, 303, "someone who came in before goes to the trip");
  assert.equal((await s.device().join(personal)).status, 303);
  setMeta(s.db, "status", "active");
  assert.equal((await s.device().join(group, { name: "Cleo" })).status, 303, "the link has waited");
});

test("removing someone ends every way in and forgets their devices", async () => {
  const s = site();
  const o = await s.owner();
  const d = await guest(s, o, "Ann");
  const id = s.person("Ann").id;
  const l = (await o.api("POST", "invites", { person: id })).join;
  s.db.run(
    "INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (1, ?, 'Ann', 'signin', 'people', ?, 'Ann', '{\"device\":[\"iPhone, Sampletown\",null]}')",
    id,
    id,
  ); // as older versions wrote it
  assert.equal((await o.api("DELETE", `people/${id}`)).status, 200);
  assert.equal(await d.actor(), null);
  assert.equal((await s.device().join(l)).status, 404);
  assert.equal(s.db.all("SELECT * FROM sessions WHERE person_id = ?", id).length, 0);
  assert.ok(
    s
      .log("signin")
      .filter((r) => r.doc_id === id)
      .every((r) => !("device" in r.changes)),
  );
  assert.ok(
    s.log("signin").some((r) => r.changes.device),
    "others' stay",
  );
  assert.equal((await o.api("DELETE", `people/${s.person("Olga").id}`)).status, 400);
  assert.equal((await o.api("POST", `people/${id}/restore`)).status, 200);
  assert.equal(await d.actor(), null, "back, but not signed in");
  assert.equal((await o.api("POST", "invites", { person: id })).status, 200);
});

test("the daily purge: sign-ins after 90 days, other access rows stay", async () => {
  const s = site();
  const o = await s.owner();
  await guest(s, o, "Ann");
  s.now += 89 * DAY;
  P.purgeAccess(s.db, s.now);
  assert.equal(s.log("signin").length, 2);
  s.now += 2 * DAY;
  P.purgeAccess(s.db, s.now);
  assert.equal(s.log("signin").length, 0);
  assert.ok(s.log("invite").length && s.log("role").length);
  assert.ok(await o.actor());
});

test("a new owner: the old role until the passkey is there; the last owner stays", async () => {
  const s = site();
  const o = await s.owner();
  const ann = await guest(s, o, "Ann", "editor");
  const id = s.person("Ann").id;
  const olga = s.person("Olga").id;
  assert.equal((await o.api("PATCH", `people/${olga}`, { role: "editor" })).status, 400);
  await o.api("PATCH", `people/${id}`, { role: "owner" });
  assert.equal((await ann.actor()).role, "editor");
  assert.equal(P.passkeyNeed(s.db, await ann.actor(), s.now), "create");
  assert.equal(
    (await o.api("PATCH", `people/${olga}`, { role: "editor" })).status,
    400,
    "someone waiting is not an owner",
  );
  s.now += 8 * DAY;
  assert.equal((await ann.create(softPasskey())).error, "forbidden", "too late");
  s.db.run("UPDATE sessions SET passkey_at = ? WHERE person_id = ?", s.now, olga);
  const l = (await o.api("POST", "invites", { person: id })).join;
  const d2 = s.device();
  assert.ok(s.person("Ann").owner_until > s.now, "an invitation gives them time again");
  await d2.join(l);
  assert.equal((await d2.create(softPasskey())).status, 200);
  assert.equal((await d2.actor()).role, "owner");
  assert.equal((await ann.actor()).role, "viewer", "their other device has not checked the passkey");
  assert.equal(P.passkeyNeed(s.db, await ann.actor(), s.now), "confirm");
  assert.equal((await d2.api("PATCH", `people/${olga}`, { role: "editor" })).status, 200);
  assert.equal((await o.actor()).role, "editor", "still signed in, without an owner's rights");
  assert.equal((await o.api("GET", "invites")).error, "owner_only");
  assert.equal(s.db.all("SELECT * FROM passkeys WHERE person_id = ?", olga).length, 0);
});

test("a wait to become an owner can be called off", async () => {
  const s = site();
  const o = await s.owner();
  const ann = await guest(s, o, "Ann", "editor");
  const id = s.person("Ann").id;
  await o.api("PATCH", `people/${id}`, { role: "owner" });
  const options = await ann.api("POST", "passkeys/options", { purpose: "create" });
  await o.api("PATCH", `people/${id}`, { role: "editor" });
  assert.equal((await ann.api("POST", "passkeys", { response: softPasskey().create(options) })).error, "forbidden");
  assert.equal((await ann.actor()).role, "editor");
});

test("an owner's invitation replaces lost passkeys, once; a code or an ordinary session does not", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const olga = s.person("Olga").id;
  const two = await (async () => {
    const { hash, token } = await newToken(TRIP);
    P.ownerInvite(s.db, { now: s.now, tokenHash: hash });
    return `${SITE}/join/${token}`;
  })();
  assert.equal(s.log("new-link").at(-1).who, "host", "the history shows it");
  s.now += 10 * MIN;
  const d = s.device();
  const { code } = await o.api("POST", "me/code");
  assert.equal(s.codes[0].personId, olga);
  assert.equal(readCode(` ${code.slice(0, 4).toLowerCase()}-${code.slice(4)} `), code);
  assert.equal(readCode("0".repeat(CODE.length)), null);
  const byCode = await signInWithCode(d.req("/api/code"), { db: s.db, tripId: TRIP, personId: olga, now: s.now });
  d.cookie = byCode.cookie.split(";")[0];
  assert.equal((await d.actor()).role, "viewer");
  assert.equal((await d.create(softPasskey())).error, "passkey_needed");
  const n = s.device();
  const fresh = softPasskey();
  await n.join(two);
  assert.equal((await n.actor()).role, "viewer");
  assert.equal(P.passkeyNeed(s.db, await n.actor(), s.now), "create");
  assert.ok(await o.actor(), "until then nothing ends");
  assert.equal((await n.create(fresh)).status, 200);
  assert.equal((await n.actor()).role, "owner");
  assert.equal(await o.actor(), null);
  assert.equal(await d.actor(), null);
  assert.deepEqual(
    s.db.all("SELECT id FROM passkeys").map((k) => k.id),
    [fresh.id],
  );
  s.now += 10 * MIN;
  assert.equal((await n.create(softPasskey())).error, "passkey_needed", "it works once");
});

test("an 'add this phone' code: once, for ten minutes, and only while the device that made it is signed in", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const ann = await guest(s, o, "Ann", "editor");
  const id = s.person("Ann").id;
  const use = await s.code(ann);
  const first = await use();
  assert.deepEqual([first.actor.name, first.actor.role], ["Ann", "editor"]);
  assert.equal((await use()).error, "unauthorized", "once");
  const late = await s.code(ann);
  s.now += CODE.ttlMs;
  assert.equal((await late()).error, "unauthorized", "expired");
  assert.equal((await o.confirm(key)).status, 200);
  const by = await o.actor();
  const endings = {
    "sign everyone out": () =>
      sessionsOf.signOutEveryone(s.db, { by, now: s.now, except: by.sessionId, assistants: true }),
    "signed out by an owner": () => o.api("POST", `people/${id}/signout`, {}),
    "signed out by themselves": (d) => d.api("DELETE", "me"),
    "removed and brought back": async () => {
      await o.api("DELETE", `people/${id}`);
      return o.api("POST", `people/${id}/restore`);
    },
  };
  for (const [name, end] of Object.entries(endings)) {
    const d = s.device();
    assert.equal((await d.join((await o.api("POST", "invites", { person: id })).join)).status, 303, name);
    const code = await s.code(d);
    await end(d);
    assert.equal(await d.actor(), null, name);
    const r = await code();
    assert.deepEqual([r.error, r.actor], ["unauthorized", null], name);
  }
  const bot = await o.api("POST", "people", { name: "Helper", role: "assistant" });
  const res = await me.routes["POST me/code"](new Request(SITE, { method: "POST" }), {
    db: s.db,
    actor: bot.person,
    now: s.now,
    params: { tripId: TRIP },
    saveCode: () => assert.fail("saved"),
  });
  assert.equal(res.status, 403, "an assistant has no device to make one on");
});

test("a code does not get past the device limit; an owner's invitation does", async () => {
  const s = site();
  const o = await s.owner();
  const ann = await guest(s, o, "Ann");
  const id = s.person("Ann").id;
  const olga = s.person("Olga").id;
  const sessions = (who) => s.db.all("SELECT id FROM sessions WHERE person_id = ? AND revoked_at IS NULL", who).length;
  await o.api("PATCH", `people/${id}`, { max_devices: 1 });
  const r = await (await s.code(ann))();
  assert.deepEqual([r.error, r.status, r.actor, sessions(id)], ["forbidden", 403, null, 1]);
  assert.equal(s.log("blocked").length, 1);
  await o.api("PATCH", `people/${olga}`, { max_devices: 1 });
  const l = (await o.api("POST", "invites", { person: olga })).join;
  const d = s.device();
  assert.equal((await d.join(l)).status, 303);
  assert.equal((await d.create(softPasskey())).status, 200);
  assert.equal(sessions(olga), 1);
});

test("an owner's invitation: options exclude no passkey, and confirming the old one ends the right to replace it", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const l = (await o.api("POST", "invites", { person: s.person("Olga").id })).join;
  const d = s.device();
  const options = (x) => x.api("POST", "passkeys/options", { purpose: "create" });
  await d.join(l);
  assert.deepEqual((await options(d)).excludeCredentials, [], "the device may still have the old one");
  assert.deepEqual(
    (await options(o)).excludeCredentials.map((k) => k.id),
    [key.id],
    "adding one",
  );
  assert.equal((await d.confirm(key)).status, 200);
  assert.deepEqual(
    (await options(d)).excludeCredentials.map((k) => k.id),
    [key.id],
    "now it is adding one, too",
  );
  s.now += LIMITS.freshMs + 1;
  assert.equal((await d.create(softPasskey())).error, "passkey_needed");
  assert.equal(P.passkeyNeed(s.db, await d.actor(), s.now), undefined);
});

/** A second owner, Bob, with his own passkey. */
async function second(s, o, key = softPasskey()) {
  const r = await o.api("POST", "people", { name: "Bob", role: "owner" });
  const d = s.device();
  await d.join(r.join);
  assert.equal((await d.create(key)).status, 200);
  return { d, key, id: r.person.id };
}

test("two owners: each has their own passkey, and one who was removed comes back as an editor", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const bob = await second(s, o);
  s.now += 10 * MIN;
  assert.equal((await o.confirm(bob.key)).status, 403, "another owner's passkey");
  assert.equal((await o.api("DELETE", `people/${bob.id}`)).error, "passkey_needed");
  assert.equal((await o.confirm(key)).status, 200);
  assert.equal(
    (await o.api("DELETE", `people/${s.person("Olga").id}`)).status,
    400,
    "not yourself, though there is another owner",
  );
  assert.ok(await o.actor());
  assert.equal((await o.api("DELETE", `people/${bob.id}`)).status, 200);
  assert.equal(await bob.d.actor(), null);
  assert.equal((await o.api("POST", `people/${bob.id}/restore`)).status, 200);
  const d = s.device();
  await d.join((await o.api("POST", "invites", { person: bob.id })).join);
  assert.equal((await d.actor()).role, "editor");
  assert.equal((await d.create(softPasskey())).error, "forbidden");
});

test("an owner whose role is lowered: a request held open, their invitation and their import token end", async () => {
  const s = site();
  const o = await s.owner();
  const bob = await second(s, o);
  const actor = await bob.d.actor();
  const { token, hash } = await newToken(TRIP);
  const importing = () =>
    authenticate(
      s.db,
      new Request(`${SITE}/t/${TRIP}/api/import`, { method: "POST", headers: { Authorization: `Bearer ${token}` } }),
      { tripId: TRIP, now: s.now },
    );
  const held = () => P.ownerCheck(s.db, actor, s.now)?.error;
  const set = (sql) => s.db.run(`UPDATE people SET ${sql} WHERE id = ?`, bob.id);
  const l = (await o.api("POST", "invites", { person: bob.id })).join;
  setMeta(s.db, "import_token", JSON.stringify({ hash, person: bob.id, until: s.now + LIMITS.importMs }));
  assert.ok(await importing());
  assert.equal(held(), undefined);
  // the role and the removal each count alone, whatever the session says
  set("role = 'editor'");
  assert.equal(held(), "owner_only");
  set("role = 'owner'");
  set("revoked_at = 1");
  assert.equal(held(), "owner_only");
  set("revoked_at = NULL");
  assert.equal((await o.api("PATCH", `people/${bob.id}`, { role: "editor" })).status, 200);
  assert.equal(held(), "owner_only");
  assert.equal(await importing(), null);
  assert.equal((await s.device().join(l)).status, 404);
});

test("someone who is to be an owner: joining gives them time again, and the passkey ends their other invitation", async () => {
  const s = site();
  const o = await s.owner();
  const r = await o.api("POST", "people", { name: "Bob", role: "owner" });
  const d = s.device();
  s.now += 6 * DAY;
  await d.join(r.join);
  s.now += 3 * DAY;
  s.db.run("UPDATE sessions SET passkey_at = ? WHERE person_id = ?", s.now, s.person("Olga").id);
  const { hash, token } = await newToken(TRIP);
  s.db.run(
    "INSERT INTO invites (id, token_hash, person_id, enroll, created_at, expires_at, max_uses) VALUES ('spare', ?, ?, 1, ?, ?, 1)",
    hash,
    r.person.id,
    s.now,
    s.now + DAY,
  );
  assert.equal((await d.create(softPasskey())).status, 200, "nine days after the invitation, three after joining");
  assert.equal((await s.device().join(`${SITE}/join/${token}`)).status, 404);
});

test("at most ten passkeys", async () => {
  const s = site();
  const o = await s.owner();
  for (let n = 1; n < MAX_PASSKEYS; n++) assert.equal((await o.create(softPasskey())).status, 200);
  assert.equal((await o.create(softPasskey())).status, 400);
  assert.equal(s.db.all("SELECT id FROM passkeys").length, MAX_PASSKEYS);
});

test("several passkeys, never without the last one", async () => {
  const s = site();
  const a = softPasskey();
  const b = softPasskey({ alg: -257 });
  const o = await s.owner(a);
  assert.equal((await o.api("DELETE", `passkeys/${a.id}`)).status, 400);
  const made = await o.create(b);
  assert.equal(made.status, 200);
  assert.deepEqual(made.options.excludeCredentials, [{ type: "public-key", id: a.id }]);
  assert.equal(new Set(s.db.all("SELECT handle FROM passkeys").map((k) => k.handle)).size, 1);
  assert.deepEqual(
    s.db.all("SELECT alg FROM passkeys ORDER BY alg").map((k) => k.alg),
    [-257, -7],
  );
  const listed = await o.api("GET", "passkeys");
  assert.deepEqual(Object.keys(listed[0]), ["id", "label", "created_at", "last_used"]);
  const session = s.db.all("SELECT * FROM sessions WHERE passkey_at IS NOT NULL")[0];
  s.db.run(
    "INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen, passkey_at, enroll) VALUES ('lost', 'lost', ?, 'x', ?, ?, ?, 0)",
    session.person_id,
    s.now,
    s.now,
    s.now,
  );
  assert.equal((await o.api("DELETE", `passkeys/${a.id}`)).status, 200);
  const other = s.db.all("SELECT passkey_at, revoked_at FROM sessions WHERE id = 'lost'")[0];
  assert.deepEqual({ ...other }, { passkey_at: null, revoked_at: null }, "there they can only look until a new check");
  assert.equal((await o.api("GET", "passkeys")).length, 1, "the device that asked keeps an owner's rights");
  assert.equal((await o.confirm(b)).status, 200);
  assert.equal((await o.confirm(a)).status, 403);
});

for (const alg of [-7, -257])
  test(`a passkey answer (${alg === -7 ? "ES256" : "RS256"}): tampered, replayed, foreign or unverified ones are refused`, async () => {
    const s = site();
    const key = softPasskey({ alg, counter: 5 });
    const o = await s.owner(key);
    const options = () => o.api("POST", "passkeys/options", { purpose: "confirm" });
    const send = (response) => o.api("POST", "passkeys/confirm", { response });
    const flip = (text, at = 40) => {
      const b = Buffer.from(text, "base64url");
      b[at] ^= 1;
      return b.toString("base64url");
    };
    const change = async (f) => {
      const r = key.get(await options(), { counter: 50 });
      f(r.response, r);
      return send(r);
    };
    s.now += 10 * MIN;
    const before = s.db.all("SELECT passkey_at FROM sessions")[0].passkey_at;
    const wrong = {
      signature: () =>
        change((r) => {
          r.signature = flip(r.signature);
        }),
      "authenticator data": () =>
        change((r) => {
          r.authenticatorData = flip(r.authenticatorData, 36);
        }),
      "client data": () =>
        change((r) => {
          r.clientDataJSON = Buffer.from(
            Buffer.from(r.clientDataJSON, "base64url").toString().replace("false", "true"),
          ).toString("base64url");
        }),
      "another key's id": () =>
        change((r, all) => {
          all.id = all.rawId = softPasskey().id;
        }),
      "another key": async () => {
        const other = softPasskey({ alg });
        const r = other.get(await options(), { counter: 50 });
        r.id = r.rawId = key.id;
        return send(r);
      },
      origin: async () => send(key.get(await options(), { counter: 50, origin: "https://evil.example" })),
      "another port": async () => send(key.get(await options(), { counter: 50, origin: `${SITE}:444` })),
      "RP ID": async () => send(key.get(await options(), { counter: 50, rpId: "evil.example" })),
      type: async () => send(key.get(await options(), { counter: 50, type: "webauthn.create" })),
      "not verified": async () => send(key.get(await options(), { counter: 50, uv: false })),
      "not present": async () => send(key.get(await options(), { counter: 50, up: false })),
      "counter goes back": async () => send(key.get(await options(), { counter: 5 })),
      "own challenge": async () => send(key.get({ challenge: "A".repeat(43) }, { counter: 50 })),
      "a create challenge": async () => {
        s.db.run("UPDATE sessions SET passkey_at = ?", s.now);
        const c = await o.api("POST", "passkeys/options", { purpose: "create" });
        s.db.run("UPDATE sessions SET passkey_at = ?", before);
        return send(key.get(c, { counter: 50 }));
      },
      expired: async () => {
        const c = await options();
        s.now += LIMITS.challengeMs + 1;
        return send(key.get(c, { counter: 50 }));
      },
      nonsense: () => send({ response: { clientDataJSON: "!!" } }),
    };
    for (const [name, f] of Object.entries(wrong)) assert.equal((await f()).status, 403, name);
    assert.equal(s.db.all("SELECT passkey_at FROM sessions")[0].passkey_at, before);
    const good = key.get(await options(), { counter: 51 });
    assert.equal((await send(good)).status, 200);
    assert.equal((await send(good)).status, 403, "replayed");
    // a wrong answer uses the challenge up too
    const c = await options();
    assert.equal((await send(key.get(c, { counter: 60, uv: false }))).status, 403);
    assert.equal((await send(key.get(c, { counter: 61 }))).status, 403);
  });

test("a new passkey must be verified, from this site, for this session", async () => {
  const s = site();
  const o = await s.owner();
  const ann = await guest(s, o, "Ann");
  const ben = await guest(s, o, "Ben");
  for (const n of ["Ann", "Ben"]) await o.api("PATCH", `people/${s.person(n).id}`, { role: "owner" });
  for (const bad of [
    { uv: false },
    { up: false },
    { origin: "https://evil.example" },
    { rpId: "evil.example" },
    { type: "webauthn.get" },
  ])
    assert.equal((await ann.create(softPasskey(), bad)).status, 400, JSON.stringify(bad));
  const options = await ann.api("POST", "passkeys/options", { purpose: "create" });
  const response = softPasskey().create(options);
  assert.equal((await ben.api("POST", "passkeys", { response })).status, 400, "another session's challenge");
  assert.equal((await ann.actor()).role, "member");
  assert.equal(s.db.all("SELECT * FROM passkeys").length, 1);
});

test("signing in on a new device with the passkey alone", async () => {
  const s = site();
  const key = softPasskey();
  const o = await s.owner(key);
  const registry = memoryDb(REGISTRY_SQL);
  const handle = s.db.all("SELECT handle FROM passkeys")[0].handle;
  const userHandle = Buffer.from(handle).toString("base64url");
  const signIn = async (k, d = s.device(), req = {}) => {
    const options = getOptions(registry, d.req("/api/passkey/options"), { now: s.now });
    const response = k.get(options, { userHandle, ...req });
    assert.deepEqual(options.allowCredentials, []);
    assert.equal(passkeyHome(response), TRIP);
    const challenge = takeChallenge(registry, response, { purpose: "signin", now: s.now });
    assert.equal(takeChallenge(registry, response, { purpose: "signin", now: s.now }), null, "once");
    const r = await signInWithPasskey(d.req("/api/passkey"), {
      db: s.db,
      tripId: TRIP,
      response,
      challenge,
      now: s.now,
    });
    if (r) d.cookie = r.cookie.split(";")[0];
    return { d, r };
  };
  const { d } = await signIn(key);
  assert.equal((await d.actor()).role, "owner");
  assert.equal(
    (await d.api("POST", "people", { name: "Eve", role: "assistant" })).status,
    200,
    "counts as just checked",
  );
  assert.equal((await signIn(softPasskey())).r, null);
  assert.equal((await signIn(key, s.device(), { uv: false })).r, null);
  s.now += 1000;
  await signIn(key);
  s.now += 1000;
  const last = await signIn(key);
  assert.ok(await last.d.actor());
  assert.equal(await o.actor(), null, "never locked out by the number of devices: the oldest one makes room");
  assert.equal(s.db.all("SELECT * FROM sessions WHERE revoked_at IS NULL").length, 3);
  for (const h of ["", "host", "trip01", "TRIP~x", "é~x"])
    assert.equal(passkeyHome({ response: { userHandle: Buffer.from(h).toString("base64url") } }), null, h);
  assert.equal(passkeyHome({ response: { userHandle: Buffer.from("host~abc").toString("base64url") } }), "host");
});

test("sign everyone out: other devices, all invitations, and tokens when asked", async () => {
  const s = site();
  const o = await s.owner();
  const ann = await guest(s, o, "Ann");
  const bot = await o.api("POST", "people", { name: "Helper", role: "assistant" });
  const l = (await o.api("POST", "invites", { role: "member" })).join;
  const by = await o.actor();
  const mcp = () => authenticate(s.db, new Request(`${SITE}/mcp/${bot.token}`), { tripId: TRIP, now: s.now });
  setMeta(s.db, "import_token", JSON.stringify({ hash: "x", person: by.id, until: s.now + LIMITS.importMs }));
  assert.equal(sessionsOf.signOutEveryone(s.db, { by, now: s.now, except: by.sessionId }).sids.length, 1);
  assert.equal(await ann.actor(), null);
  assert.ok(await o.actor());
  assert.ok(await mcp());
  assert.equal(getMeta(s.db, "import_token") ?? null, null);
  assert.equal((await s.device().join(l, { name: "Eve" })).status, 404);
  sessionsOf.signOutEveryone(s.db, { by, now: s.now, except: by.sessionId, assistants: true });
  assert.equal(await mcp(), null);
});

test("the import token (made by archive.ts): POST import of this trip only, until it expires", async () => {
  const s = site();
  const o = await s.owner();
  const { token, hash } = await newToken(TRIP);
  const olga = s.person("Olga").id;
  const IMPORT = `/t/${TRIP}/api/import`;
  setMeta(s.db, "import_token", JSON.stringify({ hash, person: olga, until: s.now + LIMITS.importMs }));
  const ask = (path, { method = "POST", tripId = TRIP, t = token } = {}) =>
    authenticate(
      s.db,
      new Request(SITE + path, { method, headers: { Authorization: `Bearer ${t}`, Cookie: o.cookie } }),
      { tripId, now: s.now },
    );
  assert.deepEqual(await ask(IMPORT), { id: olga, name: "Olga", role: "owner", passkeyAt: null, importOnly: true });
  for (const path of [`/t/${TRIP}/api/docs`, `/t/${TRIP}/api/importx`, `${IMPORT}/token`, `${IMPORT}/`, "/mcp"])
    assert.equal(await ask(path), null, path);
  assert.equal(await ask(IMPORT, { method: "GET" }), null);
  assert.equal(await ask("/t/trip02/api/import", { tripId: "trip02" }), null);
  assert.equal(await ask(IMPORT, { t: `${token}x` }), null);
  assert.equal(P.ownerCheck(s.db, await ask(IMPORT), s.now).error, "owner_only", "no rights over people");
  s.now += LIMITS.importMs;
  assert.equal(await ask(IMPORT), null);
});

test("device names say the kind of device and browser, nothing more", () => {
  assert.equal(deviceName(UA), "iPhone · Safari");
  assert.equal(
    deviceName("Mozilla/5.0 (Linux; Android 16; Pixel 10 Build/X) Chrome/140 Mobile Safari/537"),
    "Android · Chrome",
  );
  assert.equal(deviceName(""), "Device");
});
