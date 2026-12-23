// For test/api/*.mjs: a phone (its cookies and headers), the host, and trips with an owner who has a passkey, all over HTTP
// as the app does it. Invented people only.
import assert from "node:assert/strict";
import { softPasskey } from "../unit/auth-helpers.mjs";

export const BASE = process.env.BASE || "http://localhost:8788";
const SECRET = process.env.SETUP_SECRET || "";

/** One device: keeps cookies, and sends what a browser sends from this site's own pages. */
export function phone(cookies = {}) {
  const jar = new Map(Object.entries(cookies));
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  /** body: an object (JSON), or anything fetch takes. Answers {status, body, headers, text}; body is null when it isn't JSON. */
  async function call(method, path, body, headers = {}) {
    const json = body !== undefined && Object.getPrototypeOf(body) === Object.prototype;
    const res = await fetch(BASE + path, {
      method, redirect: "manual", body: json ? JSON.stringify(body) : body,
      headers: { Cookie: cookie(), ...(method === "GET" ? {} : { Origin: BASE }), ...(json ? { "Content-Type": "application/json" } : {}), ...headers },
    });
    for (const c of res.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(c);
      if (/Max-Age=0/.test(c)) jar.delete(name); else jar.set(name, value);
    }
    const text = await res.text();
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* a page */ }
    return { status: res.status, body: parsed, headers: res.headers, text };
  }
  return { call, jar, cookie, get: (path, headers) => call("GET", path, undefined, headers), post: (path, body = {}, headers) => call("POST", path, body, headers) };
}
/** The body of an answer that must be a 200. */
export const ok = (r) => { assert.equal(r.status, 200, `${r.status} ${r.text.slice(0, 300)}`); return r.body; };
export const passkey = () => softPasskey({ origin: BASE });

/** Make a passkey on this phone. at: "/api/host" or "/t/<id>/api". */
export async function createPasskey(p, at, key = passkey()) {
  const options = ok(await p.post(`${at}/passkeys/options`, { purpose: "create" }));
  key.handle = options.user.id;
  ok(await p.post(`${at}/passkeys`, { response: key.create(options) }));
  return key;
}
/** Sign in with a passkey alone, as on a new device. */
export async function signIn(p, key) {
  const options = ok(await p.post("/api/passkey/options"));
  return p.post("/api/passkey", { response: key.get(options, { userHandle: key.handle }) });
}
/** The host's phone, signed in with the setup secret and a new passkey (which ends an earlier host's). */
export async function newHost() {
  const p = phone();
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
  return { id, slug, owner, link, api: (p, method, path, b, headers) => p.call(method, `/t/${id}/api/${path}`, b, headers) };
}
/** Someone the owner adds: their phone, signed in. An assistant gives {token} instead. */
export async function addPerson(trip, name, role) {
  const r = ok(await trip.api(trip.owner, "POST", "people", { name, role }));
  return role === "assistant" ? { id: r.person.id, token: r.token } : Object.assign(await join(phone(), r.join), { id: r.person.id });
}
const sockets = [];
/** Call it in after(): an open socket keeps the test running. */
export const closeSockets = () => { for (const ws of sockets) ws.close(); };
/** The live socket of a phone: what it got so far, and until(test) for the next message that fits. */
export async function socket(p, tripId, { people = false, origin = BASE } = {}) {
  const ws = new WebSocket(`${BASE.replace("http", "ws")}/t/${tripId}/api/live${people ? "?people=1" : ""}`, /** @type {any} */ ({ headers: { Cookie: p.cookie(), Origin: origin } }));
  sockets.push(ws);
  const got = [], waiting = [];
  ws.addEventListener("message", (e) => { got.push(e.data === "pong" ? { type: "pong" } : JSON.parse(e.data)); for (const w of [...waiting]) w(); });
  const closed = new Promise((r) => ws.addEventListener("close", (e) => r(e.code)));
  await new Promise((r, no) => { ws.addEventListener("open", r); ws.addEventListener("error", () => no(new Error("refused"))); });
  let seen = 0;
  const until = (fits) => new Promise((r, no) => {
    const look = () => { for (; seen < got.length; seen++) if (fits(got[seen])) { clearTimeout(late); waiting.splice(waiting.indexOf(look), 1); r(got[seen++]); return; } };
    const late = setTimeout(() => no(new Error(`no such message; got ${JSON.stringify(got).slice(0, 500)}`)), 5000);
    waiting.push(look); look();
  });
  return { ws, got, until, closed };
}
