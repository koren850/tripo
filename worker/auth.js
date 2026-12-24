// Who is asking, and getting in: device sessions, invitations (/join), "add this phone" codes, passkey sign-in, and the
// tokens of connectors and imports. Runs inside a trip's object. What keeps a person signed in is the session, never the
// way they got in; proving who you are with a passkey is worker/passkeys.js. Contract: docs/CONTRACTS.md, "Signing in".
import { BRAND } from "../lib/brand.js";
import { HEAD, STYLE, TRIPO } from "./look.js";
import { LIMITS, actingRole, cookieName, fail, parseToken } from "../lib/schema.js";
import { acceptedLangs, bestLang, isLangCode, isRtl } from "../lib/shared.js";
import { checkAnswer } from "./passkeys.js";
import { clearCookie, newToken, randomText, readCookie, sameSite, secretFrom, setCookie, sha256 } from "./tokens.js";
import { packOf } from "./packs.js";
import {
  OWNER_MS,
  addPerson,
  endSessions,
  importOwner,
  liveInvite,
  logAccess,
  personOf,
  sessionOf,
  takeCode,
} from "./trip/people.js";
/**
 * @typedef {import("../lib/schema.js").DB} DB
 * @typedef {import("../lib/schema.js").Actor} Actor
 * @typedef {import("../lib/schema.js").Failure} Failure
 * @typedef {import("../lib/schema.js").Ctx["broadcast"]} Broadcast
 * @typedef {import("./trip/people.js").Person} Person
 * @typedef {import("./trip/people.js").Session} Session
 */

const TOUCH_MS = 15 * 60_000; // how often a device's last use is written down

/* ---------- who is asking ---------- */
/**
 * The person behind a request, or null.
 * - /mcp and /mcp/<token>: an assistant's connector token, which works nowhere else; nothing else works there.
 * - POST /t/<id>/api/import with a Bearer token: the import credential. The actor has `importOnly` and no fresh passkey.
 * - everything else: this trip's session cookie. `renew` is set now and then: answer with renewCookie().
 * @param {DB} db @param {Request} req @param {{tripId: string, now: number}} o
 * @returns {Promise<(Actor & {renew?: boolean, importOnly?: boolean, tokenHash?: string}) | null>} tokenHash: an assistant's,
 *   for looking it up again (worker/mcp/common.js)
 */
export async function authenticate(db, req, { tripId, now }) {
  const { pathname } = new URL(req.url);
  const bearer = /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "")?.[1];
  const secretOf = (token) => {
    const t = parseToken(token);
    return t?.tripId === tripId ? t.secret : null;
  };
  if (/^\/mcp(\/|$)/.test(pathname)) {
    const secret = secretOf(bearer || pathname.split("/")[2]?.replace(/%7e/i, "~"));
    const tokenHash = secret && (await sha256(secret)); // some apps write ~ as %7E
    const p =
      tokenHash &&
      /** @type {any} */ (
        db.all(
          "SELECT id, name FROM people WHERE token_hash = ? AND role = 'assistant' AND revoked_at IS NULL",
          tokenHash,
        )[0]
      );
    return p ? { id: p.id, name: p.name, role: "assistant", tokenHash } : null;
  }
  if (bearer) {
    const secret = req.method === "POST" && pathname === `/t/${tripId}/api/import` && secretOf(bearer);
    const p = secret && importOwner(db, await sha256(secret), now);
    return p ? { id: p.id, name: p.name, role: "owner", passkeyAt: null, importOnly: true } : null;
  }
  const at = await deviceSession(db, req, { tripId, now });
  if (!at) return null;
  const { session: s, person: p } = at;
  const renew = (s.last_seen || 0) <= now - TOUCH_MS;
  if (renew) db.run("UPDATE sessions SET last_seen = ? WHERE id = ?", now, s.id);
  return {
    id: p.id,
    name: p.name,
    role: actingRole(p, s),
    sessionId: s.id,
    passkeyAt: s.passkey_at,
    ...(renew ? { renew } : {}),
  };
}

/** The Set-Cookie that keeps a used device signed in (a cookie lasts a year from its last renewal), or null.
 *  @param {Request} req @param {string} tripId */
export function renewCookie(req, tripId) {
  const name = cookieName(tripId);
  const token = readCookie(req, name);
  return token && parseToken(token)?.tripId === tripId ? setCookie(name, token) : null;
}
/** @param {string} tripId */
export const signOutCookie = (tripId) => clearCookie(cookieName(tripId));

/** This device's session here, if it works. One left unused longer than the trip allows (config.idleDays; 0 or absent:
 *  no limit) ends now. @param {DB} db @param {Request} req @param {{tripId: string, now: number}} o */
async function deviceSession(db, req, { tripId, now }) {
  const t = parseToken(readCookie(req, cookieName(tripId)));
  if (t?.tripId !== tripId) return null;
  const hash = await sha256(t.secret);
  const row = /** @type {any} */ (
    db.all("SELECT id FROM sessions WHERE token_hash = ? AND revoked_at IS NULL", hash)[0]
  );
  const at = row && sessionOf(db, row.id);
  if (!at) return null;
  const idle =
    /** @type {any} */ (
      db.all(
        "SELECT json_extract(data, '$.idleDays') n FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0",
      )[0]
    )?.n ?? LIMITS.idleDays;
  if (idle > 0 && (at.session.last_seen ?? at.session.created_at) < now - idle * 86_400_000) {
    endSessions(db, at.person.id, now, { sessionId: at.session.id });
    return null;
  }
  return at;
}

/* ---------- a new session ---------- */
/** A short description of the device, for the owner's list. No address and no place. */
export function deviceName(ua = "") {
  const os = /iPhone/.test(ua)
    ? "iPhone"
    : /iPad/.test(ua)
      ? "iPad"
      : /Android/.test(ua)
        ? "Android"
        : /Mac OS X/.test(ua)
          ? "Mac"
          : /Windows/.test(ua)
            ? "Windows"
            : /Linux|CrOS/.test(ua)
              ? "Linux"
              : "Device";
  const br = /EdgA?\/|EdgiOS\//.test(ua)
    ? "Edge"
    : /SamsungBrowser/.test(ua)
      ? "Samsung Internet"
      : /FxiOS|Firefox\//.test(ua)
        ? "Firefox"
        : /CriOS|Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "";
  return br ? `${os} · ${br}` : os;
}

/** Sign this device in as `person`. The session that was here ends, after the new one exists. Call it in a transaction.
 *  @returns {string[]} the sessions that ended */
function openSession(db, req, { person, hash, here, now, passkeyAt = null, enroll = 0 }) {
  const device = deviceName(req.headers.get("User-Agent") || "");
  db.run(
    "INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen, passkey_at, enroll) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    crypto.randomUUID(),
    hash,
    person.id,
    device,
    now,
    now,
    passkeyAt,
    enroll,
  );
  logAccess(db, { now, by: person, action: "signin", person, changes: { device: [device, null] } });
  return here ? endSessions(db, here.person.id, now, { sessionId: here.session.id }) : [];
}
const devicesOf = (db, id) =>
  /** @type {any[]} */ (
    db.all(
      "SELECT id FROM sessions WHERE person_id = ? AND revoked_at IS NULL ORDER BY COALESCE(last_seen, created_at), rowid",
      id,
    )
  ); // rowid: of two used at the same moment, the newer one stays
/** Whether the person can't add this device. One of their own that is being replaced doesn't count. */
const isFull = (db, person, here) =>
  devicesOf(db, person.id).filter((s) => s.id !== here?.session.id).length >= person.max_devices;
/** Note a refused device for the owner, at most every ten minutes. */
function logFull(db, req, person, now) {
  if (
    db.all(
      "SELECT 1 FROM activity WHERE doc_id = ? AND col = 'people' AND action = 'blocked' AND at > ? LIMIT 1",
      person.id,
      now - 600_000,
    ).length
  )
    return;
  logAccess(db, {
    now,
    by: person,
    action: "blocked",
    person,
    changes: { device: [deviceName(req.headers.get("User-Agent") || ""), null] },
  });
}
function announce(broadcast, sids) {
  if (sids.length) broadcast?.({ type: "kick", sids });
  broadcast?.({ type: "people" }, (c) => c.people);
}

/**
 * Sign in with an "add this phone" code, after the Registry has used it up. The device that made it must still be signed
 * in (so it is never an assistant's). Never brings an owner's rights: an owner
 * confirms with the passkey. @param {Request} req
 * @param {{db: DB, tripId: string, personId: string, now: number, broadcast?: Broadcast}} o @returns {Promise<{cookie: string} | Failure>}
 */
export async function signInWithCode(req, { db, tripId, personId, now, broadcast }) {
  const here = await deviceSession(db, req, { tripId, now });
  const { token, hash } = await newToken(tripId);
  const r = db.tx(() => {
    const p = takeCode(db, personId, now);
    if (!p) return fail("unauthorized");
    if (isFull(db, p, here)) {
      logFull(db, req, p, now);
      return fail("forbidden", "signed in on as many devices as allowed: sign one out, or ask an owner");
    }
    return openSession(db, req, { person: p, hash, here, now });
  });
  if ("error" in r) return r;
  announce(broadcast, r);
  return { cookie: setCookie(cookieName(tripId), token) };
}

/**
 * Sign in with a passkey alone. The Registry kept the challenge and has used it up (takeChallenge); the answer is checked
 * here. An owner is never locked out by the number of devices: the one unused longest is signed out instead. null: refused.
 * @param {Request} req @param {{db: DB, tripId: string, response: any, challenge: import("./passkeys.js").Challenge, now: number, broadcast?: Broadcast}} o
 * @returns {Promise<{cookie: string} | null>}
 */
export async function signInWithPasskey(req, { db, tripId, response, challenge, now, broadcast }) {
  const here = await deviceSession(db, req, { tripId, now });
  const { token, hash } = await newToken(tripId);
  const key = await checkAnswer(db, req, response, challenge, now);
  const sids =
    key &&
    db.tx(() => {
      const p = personOf(db, key.person_id);
      if (p?.role !== "owner") return null;
      const ended = openSession(db, req, { person: p, hash, here, now, passkeyAt: now });
      const devices = devicesOf(db, p.id);
      for (const s of devices.slice(0, Math.max(0, devices.length - p.max_devices)))
        ended.push(...endSessions(db, p.id, now, { sessionId: s.id }));
      return ended;
    });
  if (!sids) return null;
  announce(broadcast, sids);
  return { cookie: setCookie(cookieName(tripId), token) };
}

/* ---------- /join/<tripId>~<secret> ---------- */
/**
 * GET and HEAD show a page and change nothing, so a preview uses nothing up. POST (the page's button) counts the use and
 * makes the session in one transaction, then goes to the trip. `db: null` stands for a trip that doesn't exist, which
 * answers like any link that doesn't work.
 * Pressed twice, or sent again because the answer got lost, the form signs the same device in again: it holds a random
 * `once`, and the session's secret is made of that and the invitation's. @param {Request} req
 * @param {{db: DB | null, tripId: string, secret: string, now: number, broadcast?: Broadcast, env?: any}} o
 */
export async function join(req, { db, tripId, secret, now, broadcast, env }) {
  if (!["GET", "HEAD", "POST"].includes(req.method))
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  const hash = await sha256(secret);
  const show = async (kind, o) =>
    joinPage(req, db, kind, o, db && o.known !== false ? await packOf(env, visitorLang(db, req)) : {});
  const go = (cookie) =>
    new Response(null, {
      status: 303,
      headers: { Location: `/t/${tripId}/`, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) },
    });
  // People open the link in their chat again, as if it were the trip's address: on a device that is in already, it is.
  const dead = async () => {
    const i = /** @type {any} */ (db?.all("SELECT person_id FROM invites WHERE token_hash = ?", hash)[0]);
    const at = i && (await deviceSession(db, req, { tripId, now }));
    return at && (!i.person_id || i.person_id === at.person.id) ? go() : show("dead", { known: !!i });
  };
  if (!db) return dead();
  if (req.method !== "POST") {
    const invite = liveInvite(db, hash, now);
    return invite ? show("invite", { invite }) : dead();
  }
  if (!sameSite(req)) return Response.json(fail("bad_origin"), { status: 403 });
  if (!(Number(req.headers.get("Content-Length") || 0) <= 5000))
    return Response.json(fail("too_large"), { status: 413 });
  const form = await req.formData().catch(() => null);
  const name = form?.get("name");
  const once = form?.get("once");
  const here = await deviceSession(db, req, { tripId, now });
  const { token, hash: sessionHash } = await newToken(
    tripId,
    typeof once === "string" && /^[\w-]{32}$/.test(once) ? await secretFrom(`${secret} ${once}`) : undefined,
  );

  // From here nothing waits: the invitation is read again and used in one transaction.
  const r = db.tx(() => {
    const i = liveInvite(db, hash, now);
    const before = /** @type {any} */ (
      db.all("SELECT id, revoked_at FROM sessions WHERE token_hash = ?", sessionHash)[0]
    );
    if (before && sessionOf(db, before.id)) return { sids: null }; // this very form was sent before
    if (!i) return { page: "dead" };
    if (before) return { page: "invite", invite: i }; // …and signed out since: a new form
    if (here && (i.person_id ? i.person_id === here.person.id && !i.enroll : true)) return { already: true };
    /** @type {Person | Failure | undefined} */
    const p = i.person_id
      ? personOf(db, i.person_id)
      : addPerson(db, {
          by: { id: "", name: "" },
          now,
          name,
          role: i.role,
          lang: visitorLang(db, req),
          action: "joined",
        });
    if (!p) return { page: "dead" };
    if ("error" in p) return { page: "invite", invite: i, problem: p.error === "exists" ? TAKEN : BAD_NAME };
    // An owner's invitation is there for phones that were lost, so it is not stopped by the number of devices: the others
    // end when the new passkey is made.
    if (i.person_id && !i.enroll && isFull(db, p, here?.person.id === p.id ? here : null)) {
      logFull(db, req, p, now);
      return { page: "full" };
    }
    db.run("UPDATE invites SET uses = uses + 1 WHERE id = ?", i.id);
    if (i.enroll && p.owner_until)
      db.run("UPDATE people SET owner_until = ? WHERE id = ?", Math.max(p.owner_until, now + OWNER_MS), p.id);
    return { sids: openSession(db, req, { person: p, hash: sessionHash, here, now, enroll: i.enroll }) };
  });
  if (r.page === "dead") return dead();
  if (r.page) return show(r.page, { ...r, typed: name });
  if (r.already) return go();
  if (r.sids) announce(broadcast, r.sids);
  return go(setCookie(cookieName(tripId), token));
}

/** The languages a server-made page can speak: English and the trip's own. */
const tripLangs = (db) => [
  "en",
  ...db
    .all("SELECT id FROM docs WHERE col = 'i18n' AND deleted = 0")
    .map((r) => /** @type {string} */ (r.id))
    .filter((l) => isLangCode(l) && l !== "en"),
];
const visitorLang = (db, req) => {
  const header = req.headers.get("Accept-Language") || "";
  return acceptedLangs(header).length ? bestLang(header, tripLangs(db)) : "en";
};

/** The texts of these pages, for the list of what to translate (vite.config.ts reads such lists). */
export const SERVER_KEYS = [
  "Join the trip",
  "You’re invited, {name}",
  "You’re invited to a trip",
  "This signs in this device. The link works once.",
  "Your name",
  "The others on the trip will see it.",
  "Someone on the trip already has this name. Add a letter or a last name.",
  "Use 1 to 40 letters or numbers.",
  "This link doesn’t work any more",
  "An invitation works once and only for some days. If you already use the trip on another device, open it there and choose ⋯ → People → Add a phone. Otherwise ask the trip’s owner for a new invitation.",
  "Your trips",
  "You’re signed in on as many devices as allowed",
  "Sign out a device you no longer use, or ask the trip’s owner to allow one more. Then open this link again: it still works.",
];
const [JOIN, HELLO, INVITED, ONCE, YOUR_NAME, SEEN, TAKEN, BAD_NAME, DEAD, DEAD_HOW, TRIPS, FULL, FULL_HOW] =
  SERVER_KEYS;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** kind: "invite" (with the button), "full" or "dead". A dead link says the same whatever the reason; only one that was
 *  once real (known) speaks the trip's languages, so an address tells nobody whether a trip exists. */
function joinPage(req, db, kind, { invite, known = true, problem, typed } = /** @type {any} */ ({}), ready = {}) {
  const lang = db && known ? visitorLang(db, req) : "en";
  let strings = {};
  let config = {};
  if (lang !== "en")
    strings =
      JSON.parse(
        /** @type {any} */ (db.all("SELECT data FROM docs WHERE col = 'i18n' AND id = ? AND deleted = 0", lang)[0])
          ?.data || "{}",
      ).strings || {};
  const t = (s, v = {}) =>
    esc((Object.hasOwn(strings, s) && strings[s]) || ready[s] || s).replace(/\{(\w+)\}/g, (m, k) =>
      k in v ? esc(v[k]) : m,
    );
  let body = `<h1>${t(DEAD)}</h1><p>${t(DEAD_HOW)}</p><p style="text-align:center"><a href="/">${t(TRIPS)}</a></p>`; // (the same link for everyone: it says nothing about any trip)
  if (kind === "full") body = `<h1>${t(FULL)}</h1><p>${t(FULL_HOW)}</p>`;
  if (kind === "invite") {
    config = JSON.parse(
      /** @type {any} */ (db.all("SELECT data FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0")[0])
        ?.data || "{}",
    );
    const title = config.local?.[lang]?.title || config.title || config.local?.[lang]?.city || config.city;
    const p = invite.person_id && personOf(db, invite.person_id);
    body = `<h1>${p ? t(HELLO, { name: p.name }) : t(INVITED)}</h1><p>${title ? `<strong>${esc(title)}</strong><br>` : ""}${p ? t(ONCE) : ""}</p><form method="post"><input type="hidden" name="once" value="${randomText()}">${
      p
        ? ""
        : `<label for="name">${t(YOUR_NAME)}</label>
<input id="name" name="name" required maxlength="40" autocomplete="given-name" autofocus aria-describedby="hint" value="${esc(typeof typed === "string" ? typed.slice(0, 80) : "")}"${problem ? ' aria-invalid="true"' : ""}>
<p id="hint"${problem ? ' class="bad" role="alert"' : ""}>${t(problem || SEEN)}</p>`
    }<button>${t(JOIN)}</button></form>`;
  }
  const html = `<!doctype html><html lang="${lang}"${isRtl(lang) ? ' dir="rtl"' : ""}>${HEAD}<title>${esc(BRAND.name)}</title><style>${STYLE}h1,h1+p{text-align:center}</style><main>${TRIPO}<div class="card">${body}</div></main></html>`;
  return new Response(req.method === "HEAD" ? null : html, {
    status: kind === "dead" ? 404 : kind === "full" ? 403 : problem ? 400 : 200,
    // same-origin: the address holds the invitation, so no other site may get it, while the form still says where it comes from
    headers: {
      "content-type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "same-origin",
      "X-Robots-Tag": "noindex",
    },
  });
}
