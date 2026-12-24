// Who is asking, and getting in: device sessions, invitations (/join), "add this phone" codes, passkey sign-in, and the
// tokens of connectors and imports. Runs inside a trip's object. What keeps a person signed in is the session, never the
// way they got in; proving who you are with a passkey is worker/passkeys.js. Contract: docs/CONTRACTS.md, "Signing in".
import { LIMITS, actingRole, cookieName, fail, parseToken } from "../lib/schema.js";
import { DAY_MS } from "../lib/util.js";
import { readForm } from "./http.js";
import { COOKIES_BLOCKED, NAME_PROBLEMS, joinPage, keepsNoCookies, visitorLang } from "./join-page.js";
import { checkAnswer } from "./passkeys.js";
import { bearerOf, clearCookie, newToken, readCookie, sameSite, secretFrom, setCookie, sha256 } from "./tokens.js";
import { packOf } from "./packs.js";
import {
  OWNER_MS,
  addPerson,
  assistantLastUsed,
  endSessions,
  importOwner,
  liveInvite,
  logAccess,
  personOf,
  sessionOf,
  setAssistantLastUsed,
  takeCode,
} from "./trip/people.js";
/**
 * @typedef {import("../lib/schema.js").DB} DB
 * @typedef {import("../lib/schema.js").Actor} Actor
 * @typedef {import("../lib/schema.js").Failure} Failure
 * @typedef {import("../lib/schema.js").Ctx["broadcast"]} Broadcast
 * @typedef {import("./trip/people.js").Person} Person
 * @typedef {import("./trip/people.js").Session} Session
 * @typedef {import("./trip/people.js").Invite} Invite
 * @typedef {{session: Session, person: Person}} SignedIn a session of a device, with its person
 */

const MAX_FORM = 5000; // bytes, of the form of /join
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
  const bearer = bearerOf(req);
  const secretOf = (token) => {
    const parsed = parseToken(token);
    return parsed?.tripId === tripId ? parsed.secret : null;
  };
  if (/^\/mcp(\/|$)/.test(pathname)) {
    const inAddress = pathname.split("/")[2]?.replace(/%7e/i, "~"); // some apps write ~ as %7E
    return assistantWith(db, secretOf(bearer || inAddress), now);
  }
  if (bearer) {
    const isImport = req.method === "POST" && pathname === `/t/${tripId}/api/import`;
    return isImport ? importerWith(db, secretOf(bearer), now) : null;
  }
  return personOnDevice(db, req, { tripId, now });
}
/** The assistant with this secret. Notes now and then that its address is in use, for the owner's list.
 *  @param {DB} db @param {string | null} secret @param {number} now */
async function assistantWith(db, secret, now) {
  if (!secret) return null;
  const tokenHash = await sha256(secret);
  const sql = "SELECT id, name FROM people WHERE token_hash = ? AND role = 'assistant' AND revoked_at IS NULL";
  const person = /** @type {any} */ (db.all(sql, tokenHash)[0]);
  if (!person) return null;
  if ((assistantLastUsed(db, person.id) || 0) <= now - TOUCH_MS) setAssistantLastUsed(db, person.id, now);
  return { id: person.id, name: person.name, role: /** @type {const} */ ("assistant"), tokenHash };
}
/** The owner that an import token stands for. @param {DB} db @param {string | null} secret @param {number} now */
async function importerWith(db, secret, now) {
  const person = secret && importOwner(db, await sha256(secret), now);
  if (!person) return null;
  return {
    id: person.id,
    name: person.name,
    role: /** @type {const} */ ("owner"),
    passkeyAt: null,
    importOnly: true,
  };
}
/** The person signed in on this device. Notes now and then that it is in use. @param {DB} db @param {Request} req @param {{tripId: string, now: number}} o */
async function personOnDevice(db, req, { tripId, now }) {
  const signedIn = await deviceSession(db, req, { tripId, now });
  if (!signedIn) return null;
  const { session, person } = signedIn;
  const shouldRenew = (session.last_seen || 0) <= now - TOUCH_MS;
  if (shouldRenew) db.run("UPDATE sessions SET last_seen = ? WHERE id = ?", now, session.id);
  return {
    id: person.id,
    name: person.name,
    role: actingRole(person, session),
    sessionId: session.id,
    passkeyAt: session.passkey_at,
    ...(shouldRenew ? { renew: true } : {}),
  };
}

/** The Set-Cookie that keeps a used device signed in (a cookie lasts a year from its last renewal), or null.
 *  @param {Request} req @param {string} tripId */
export function renewCookie(req, tripId) {
  const name = cookieName(tripId);
  const token = readCookie(req, name);
  return token && parseToken(token)?.tripId === tripId ? setCookie(name, token) : null;
}
/** The Set-Cookie that signs this device out. @param {string} tripId */
export const signOutCookie = (tripId) => clearCookie(cookieName(tripId));

/** This device's session here, if it works. One left unused longer than the trip allows (config.idleDays; 0 or absent:
 *  no limit) ends now. @param {DB} db @param {Request} req @param {{tripId: string, now: number}} o */
async function deviceSession(db, req, { tripId, now }) {
  const token = parseToken(readCookie(req, cookieName(tripId)));
  if (token?.tripId !== tripId) return null;
  const hash = await sha256(token.secret);
  const row = /** @type {any} */ (
    db.all("SELECT id FROM sessions WHERE token_hash = ? AND revoked_at IS NULL", hash)[0]
  );
  const signedIn = row && sessionOf(db, row.id);
  if (!signedIn) return null;
  const { session, person } = signedIn;
  const idleDays = idleDaysOf(db);
  if (idleDays > 0 && (session.last_seen ?? session.created_at) < now - idleDays * DAY_MS) {
    endSessions(db, person.id, now, { sessionId: session.id });
    return null;
  }
  return signedIn;
}
/** After how many days without use this trip signs a device out. 0: never. @param {DB} db */
function idleDaysOf(db) {
  const row = /** @type {any} */ (
    db.all(
      "SELECT json_extract(data, '$.idleDays') days FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0",
    )[0]
  );
  return row?.days ?? LIMITS.idleDays;
}

/* ---------- a new session ---------- */
/** What a User-Agent says, most exact first: an iPad also says "Mac OS X", Edge also says "Chrome". */
const SYSTEMS = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux|CrOS/, "Linux"],
];
const BROWSERS = [
  [/EdgA?\/|EdgiOS\//, "Edge"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/FxiOS|Firefox\//, "Firefox"],
  [/CriOS|Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
/** A short description of the device, for the owner's list. No address and no place. */
export function deviceName(userAgent = "") {
  const nameIn = (list) => list.find(([pattern]) => pattern.test(userAgent))?.[1];
  const system = nameIn(SYSTEMS) || "Device";
  const browser = nameIn(BROWSERS);
  return browser ? `${system} · ${browser}` : system;
}
const deviceOf = (req) => deviceName(req.headers.get("User-Agent") || "");

/** Sign this device in as `person`. The session that was here ends, after the new one exists. Call it in a transaction.
 *  @param {DB} db @param {Request} req
 *  @param {{person: Person, hash: string, here: SignedIn | null, now: number, passkeyAt?: number | null, enroll?: number}} o
 *  @returns {string[]} the sessions that ended */
function openSession(db, req, { person, hash, here, now, passkeyAt = null, enroll = 0 }) {
  const device = deviceOf(req);
  db.run(
    `INSERT INTO sessions (id, token_hash, person_id, device, created_at, last_seen, passkey_at, enroll)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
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
/** Whether someone was signed in on this trip before. Sessions that ended are kept for some weeks, sign-ins in the history
 *  longer. @param {DB} db @param {string} personId */
const wasEverIn = (db, personId) =>
  db.all(
    `SELECT 1 FROM sessions WHERE person_id = ?1
     UNION ALL SELECT 1 FROM activity WHERE doc_id = ?1 AND col = 'people' AND action = 'signin'
     LIMIT 1`,
    personId,
  ).length > 0;
/** The sessions of a person, the one unused longest first. (rowid: of two used at the same moment, the newer one stays.) */
const devicesOf = (db, personId) =>
  /** @type {{id: string}[]} */ (
    db.all(
      `SELECT id FROM sessions WHERE person_id = ? AND revoked_at IS NULL
       ORDER BY COALESCE(last_seen, created_at), rowid`,
      personId,
    )
  );
/** Whether the person can't add this device. One of their own that is being replaced doesn't count. */
const isFull = (db, person, here) =>
  devicesOf(db, person.id).filter((device) => device.id !== here?.session.id).length >= person.max_devices;
/** Note a refused device for the owner, at most every ten minutes. */
function logFull(db, req, person, now) {
  const noted = db.all(
    `SELECT 1 FROM activity
     WHERE doc_id = ? AND col = 'people' AND action = 'blocked' AND at > ? LIMIT 1`,
    person.id,
    now - 600_000,
  );
  if (noted.length) return;
  logAccess(db, { now, by: person, action: "blocked", person, changes: { device: [deviceOf(req), null] } });
}
/** Close the sockets of the sessions that ended, and tell the apps that show people. */
function announce(broadcast, endedSessions) {
  if (endedSessions.length) broadcast?.({ type: "kick", sids: endedSessions });
  broadcast?.({ type: "people" }, (client) => client.people);
}

/**
 * Sign in with an "add this phone" code, after the Registry has used it up. The device that made it must still be signed
 * in (so it is never an assistant's). Never brings an owner's rights: an owner confirms with the passkey.
 * @param {Request} req @param {{db: DB, tripId: string, personId: string, now: number, broadcast?: Broadcast}} o @returns {Promise<{cookie: string} | Failure>}
 */
export async function signInWithCode(req, { db, tripId, personId, now, broadcast }) {
  const here = await deviceSession(db, req, { tripId, now });
  const { token, hash } = await newToken(tripId);
  const ended = db.tx(() => {
    const person = takeCode(db, personId, now);
    if (!person) return fail("unauthorized");
    if (isFull(db, person, here)) {
      logFull(db, req, person, now);
      return fail("forbidden", "signed in on as many devices as allowed: sign one out, or ask an owner");
    }
    return openSession(db, req, { person, hash, here, now });
  });
  if ("error" in ended) return ended;
  announce(broadcast, ended);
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
  if (!key) return null;
  const ended = db.tx(() => {
    const person = personOf(db, key.person_id);
    if (person?.role !== "owner") return null;
    const sids = openSession(db, req, { person, hash, here, now, passkeyAt: now });
    const devices = devicesOf(db, person.id);
    const tooMany = Math.max(0, devices.length - person.max_devices);
    for (const device of devices.slice(0, tooMany))
      sids.push(...endSessions(db, person.id, now, { sessionId: device.id }));
    return sids;
  });
  if (!ended) return null;
  announce(broadcast, ended);
  return { cookie: setCookie(cookieName(tripId), token) };
}

/* ---------- /join/<tripId>~<secret> ---------- */
/**
 * GET and HEAD show a page and change nothing, so a preview uses nothing up. POST (the page's button) counts the use and
 * makes the session in one transaction, then goes to the trip. `db: null` stands for a trip that doesn't exist, which
 * answers like any link that doesn't work.
 * Pressed twice, or sent again because the answer got lost, the form signs the same device in again: it holds a random
 * `once`, and the session's secret is made of that and the invitation's.
 * @param {Request} req @param {{db: DB | null, tripId: string, secret: string, now: number, broadcast?: Broadcast, env?: any}} o
 */
export async function join(req, { db, tripId, secret, now, broadcast, env }) {
  if (!["GET", "HEAD", "POST"].includes(req.method))
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  const inviteHash = await sha256(secret);
  const show = async (kind, o) => {
    const isTranslated = db && o.known !== false;
    return joinPage(req, db, kind, o, isTranslated ? await packOf(env, visitorLang(db, req)) : {});
  };
  // People open the link in their chat again, as if it were the trip's address: on a device that is in already, it is.
  const deadLink = async () => {
    const invite = /** @type {any} */ (db?.all("SELECT person_id FROM invites WHERE token_hash = ?", inviteHash)[0]);
    const signedIn = invite && (await deviceSession(db, req, { tripId, now }));
    const isTheirs = signedIn && (!invite.person_id || invite.person_id === signedIn.person.id);
    return isTheirs ? toTrip(tripId) : show("dead", { known: !!invite });
  };
  if (!db) return deadLink();
  if (req.method !== "POST") {
    const invite = liveInvite(db, inviteHash, now);
    return invite ? show("invite", { invite }) : deadLink();
  }

  if (!sameSite(req)) return Response.json(fail("bad_origin"), { status: 403 });
  const form = await readForm(req, MAX_FORM);
  if (form === "too large") return Response.json(fail("too_large"), { status: 413 });
  const name = form?.get("name");
  const once = form?.get("once");
  if (keepsNoCookies(req, form)) {
    const invite = liveInvite(db, inviteHash, now);
    return invite ? show("invite", { invite, problem: COOKIES_BLOCKED, typed: name }) : deadLink();
  }
  const here = await deviceSession(db, req, { tripId, now });
  const isOnce = typeof once === "string" && /^[\w-]{32}$/.test(once);
  const { token, hash: sessionHash } = await newToken(
    tripId,
    isOnce ? await secretFrom(`${secret} ${once}`) : undefined,
  );

  // From here nothing waits: the invitation is read again and used in one transaction.
  const used = db.tx(() => useInvite(db, req, { inviteHash, sessionHash, here, name, now }));
  switch (used.outcome) {
    case "dead":
      return deadLink();
    case "full":
      return show("full", {});
    case "again":
      return show("invite", { invite: used.invite, problem: used.problem, typed: name });
    case "already":
      return toTrip(tripId);
  }
  if (used.ended) announce(broadcast, used.ended);
  return toTrip(tripId, setCookie(cookieName(tripId), token));
}
/** On to the trip, with the cookie of a new session if there is one. @param {string} tripId @param {string} [cookie] */
const toTrip = (tripId, cookie) =>
  new Response(null, {
    status: 303,
    headers: { Location: `/t/${tripId}/`, "Cache-Control": "no-store", ...(cookie ? { "Set-Cookie": cookie } : {}) },
  });

/**
 * The button was pressed: use the invitation and make the session. Call it in a transaction. What came of it:
 * - "in": this device is signed in. ended: the sessions that ended; not there when this very form was sent before.
 * - "already": the device was in, and nothing was used.
 * - "again": show the page with the button once more. problem: what is wrong with the name.
 * - "full": no more devices for this person. "dead": the invitation doesn't work any more.
 * @param {DB} db @param {Request} req
 * @param {{inviteHash: string, sessionHash: string, here: SignedIn | null, name: unknown, now: number}} o
 * @returns {{outcome: "in" | "already" | "again" | "full" | "dead", ended?: string[], invite?: Invite, problem?: string}}
 */
function useInvite(db, req, { inviteHash, sessionHash, here, name, now }) {
  const invite = liveInvite(db, inviteHash, now);
  const before = /** @type {any} */ (db.all("SELECT id FROM sessions WHERE token_hash = ?", sessionHash)[0]);
  if (before && sessionOf(db, before.id)) return { outcome: "in" }; // this very form was sent before
  if (!invite) return { outcome: "dead" };
  if (before) return { outcome: "again", invite }; // …and signed out since: a new form
  const isForSomeone = !!invite.person_id;
  if (here && (!isForSomeone || (invite.person_id === here.person.id && !invite.enroll))) return { outcome: "already" };

  const lang = visitorLang(db, req);
  const person = isForSomeone
    ? personOf(db, invite.person_id)
    : addPerson(db, {
        by: { id: "", name: "" },
        now,
        name,
        role: invite.role,
        lang,
        action: "joined",
      });
  if (!person) return { outcome: "dead" };
  if ("error" in person) {
    const problem = person.error === "exists" ? NAME_PROBLEMS.taken : NAME_PROBLEMS.bad;
    return { outcome: "again", invite, problem };
  }
  // An owner's invitation is there for phones that were lost, so it is not stopped by the number of devices: the others
  // end when the new passkey is made.
  const replaced = here?.person.id === person.id ? here : null;
  if (isForSomeone && !invite.enroll && isFull(db, person, replaced)) {
    logFull(db, req, person, now);
    return { outcome: "full" };
  }
  // The page of the invitation spoke the browser's language, so the trip does too when they come in for the first time,
  // unless the owner chose another one for them than English. Later the choice is theirs.
  if (person.lang === "en" && lang !== "en" && !wasEverIn(db, person.id))
    db.run("UPDATE people SET lang = ? WHERE id = ?", lang, person.id);
  db.run("UPDATE invites SET uses = uses + 1 WHERE id = ?", invite.id);
  if (invite.enroll && person.owner_until)
    db.run("UPDATE people SET owner_until = ? WHERE id = ?", Math.max(person.owner_until, now + OWNER_MS), person.id);
  return {
    outcome: "in",
    ended: openSession(db, req, { person, hash: sessionHash, here, now, enroll: invite.enroll }),
  };
}
