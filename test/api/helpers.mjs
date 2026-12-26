// For test/api/*.mjs: a phone (its cookies and headers), the host, and trips with an owner who has a passkey, all over HTTP
// as the app does it. Invented people only.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join as path } from "node:path";
import { softPasskey } from "../unit/auth-helpers.mjs";

/** The address of the site under test (test/api.sh sets it). */
export const BASE = process.env.BASE || "http://localhost:8788";
const SECRET = process.env.SETUP_SECRET || "";

/** A database of the server on this computer. Loaded only here: Node.js warns that this part of it is new, and `npm run demo`,
 *  which uses this file too, needs none. */
const openDb = (file, options) => {
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  return new DatabaseSync(path(process.env.STATE, file), options);
};

/** One device: keeps cookies, and sends what a browser sends from this site's own pages. */
export function phone(cookies = {}) {
  const jar = new Map(Object.entries(cookies));
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  /** body: an object (JSON), or anything fetch takes. Answers {status, body, headers, text}; body is null when it isn't JSON. */
  async function call(method, path, body, headers = {}) {
    const json = body !== undefined && Object.getPrototypeOf(body) === Object.prototype;
    const res = await fetch(BASE + path, {
      method,
      redirect: "manual",
      body: json ? JSON.stringify(body) : body,
      headers: {
        Cookie: cookie(),
        ...(method === "GET" ? {} : { Origin: BASE }),
        ...(json ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
    });
    for (const c of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c);
      if (/Max-Age=0/.test(c)) jar.delete(name);
      else jar.set(name, value);
    }
    const text = await res.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      /* a page */
    }
    return { status: res.status, body: parsed, headers: res.headers, text };
  }
  return {
    call,
    jar,
    cookie,
    get: (path, headers) => call("GET", path, undefined, headers),
    post: (path, body = {}, headers) => call("POST", path, body, headers),
  };
}
/** The body of an answer that must be a 200. */
export const ok = (r) => {
  assert.equal(r.status, 200, `${r.status} ${r.text.slice(0, 300)}`);
  return r.body;
};
/** A passkey in software, for this site. */
export const passkey = () => softPasskey({ origin: BASE });

/** Make a passkey on this phone. at: "/api/host" or "/t/<id>/api". */
export async function createPasskey(p, at, key = passkey()) {
  const options = ok(await p.post(`${at}/passkeys/options`, { purpose: "create" }));
  key.handle = options.user.id;
  ok(await p.post(`${at}/passkeys`, { response: key.create(options) }));
  return key;
}
/** The passkey asked for again, before something only an owner or the host may do. */
export async function confirm(p, at, key) {
  const options = ok(await p.post(`${at}/passkeys/options`, { purpose: "confirm" }));
  return p.post(`${at}/passkeys/confirm`, { response: key.get(options, { userHandle: key.handle }) });
}
/** Every passkey check so far happened this much earlier: written straight into the local server's databases (STATE). */
export function ageChecks(ms) {
  let n = 0;
  for (const f of readdirSync(process.env.STATE, { recursive: true })
    .map(String)
    .filter((x) => /(Trip|Registry).*\.sqlite$/.test(x))) {
    const db = openDb(f, { timeout: 5000 });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'sessions'").get())
      n += Number(
        db.prepare("UPDATE sessions SET passkey_at = passkey_at - ? WHERE passkey_at IS NOT NULL").run(ms).changes,
      );
    db.close();
  }
  return n;
}
/** Sign in with a passkey alone, as on a new device. */
export async function signIn(p, key) {
  const options = ok(await p.post("/api/passkey/options"));
  return p.post("/api/passkey", { response: key.get(options, { userHandle: key.handle }) });
}
/** The setup secret makes one passkey. Here it may make another, as after a new secret: written straight into the local
 *  server's database. On a deployed Worker nobody can. */
export function reopenSetup() {
  if (!process.env.STATE) return;
  const files = readdirSync(process.env.STATE, { recursive: true }).map(String);
  for (const file of files.filter((name) => name.includes("Registry") && name.endsWith(".sqlite"))) {
    const db = openDb(file, { timeout: 10_000 });
    if (db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'meta'").get())
      db.exec("DELETE FROM meta WHERE k = 'setup_used'");
    db.close();
  }
}
/** The host's phone, signed in with the setup secret and a new passkey (which ends an earlier host's). */
export async function newHost() {
  const p = phone();
  reopenSetup();
  ok(await p.post("/setup", { secret: SECRET }));
  return Object.assign(p, { key: await createPasskey(p, "/api/host") });
}
/** Open an invitation and press Join. name: for the group link. */
export async function join(p, link, name) {
  const r = await p.call("POST", new URL(link).pathname, new URLSearchParams(name ? { name } : {}));
  assert.equal(r.status, 303, `join: ${r.status} ${r.text.slice(0, 200)}`);
  return p;
}
/** A trip with its owner on a phone: {id, slug, owner, api(phone, method, path, body?, headers?)}. */
export async function newTrip(host, body = {}) {
  const { id, slug, join: link } = ok(await host.post("/api/trips", { name: "Sample trip", owner: "Anna", ...body }));
  const owner = await join(phone(), link);
  owner.key = await createPasskey(owner, `/t/${id}/api`);
  return {
    id,
    slug,
    owner,
    link,
    api: (p, method, path, b, headers) => p.call(method, `/t/${id}/api/${path}`, b, headers),
  };
}
/** Someone the owner adds: their phone, signed in. An assistant gives {token} instead. */
export async function addPerson(trip, name, role) {
  const r = ok(await trip.api(trip.owner, "POST", "people", { name, role }));
  return role === "assistant"
    ? { id: r.person.id, token: r.token }
    : Object.assign(await join(phone(), r.join), { id: r.person.id });
}
const sockets = [];
/** Call it in after(): an open socket keeps the test running. */
export const closeSockets = () => {
  for (const ws of sockets) ws.close();
};
/** The live socket of a phone: what it got so far, and until(test) for the next message that fits. */
export async function socket(p, tripId, { people = false, origin = BASE } = {}) {
  const ws = new WebSocket(
    `${BASE.replace("http", "ws")}/t/${tripId}/api/live${people ? "?people=1" : ""}`,
    /** @type {any} */ ({ headers: { Cookie: p.cookie(), Origin: origin } }),
  );
  sockets.push(ws);
  const got = [];
  const waiting = [];
  ws.addEventListener("message", (e) => {
    got.push(e.data === "pong" ? { type: "pong" } : JSON.parse(e.data));
    for (const w of [...waiting]) w();
  });
  const closed = new Promise((r) => ws.addEventListener("close", (e) => r(e.code)));
  await new Promise((r, no) => {
    ws.addEventListener("open", r);
    ws.addEventListener("error", () => no(new Error("refused")));
  });
  let seen = 0;
  const until = (fits) =>
    new Promise((r, no) => {
      const look = () => {
        for (; seen < got.length; seen++)
          if (fits(got[seen])) {
            clearTimeout(late);
            waiting.splice(waiting.indexOf(look), 1);
            r(got[seen++]);
            return;
          }
      };
      const late = setTimeout(() => no(new Error(`no such message; got ${JSON.stringify(got).slice(0, 500)}`)), 5000);
      waiting.push(look);
      look();
    });
  return { ws, got, until, closed };
}
