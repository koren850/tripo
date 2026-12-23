// The people of a trip and their access: roles, devices, invitations, connector tokens, and the history rows about them.
// Synchronous, no I/O besides db. The rules are in docs/CONTRACTS.md ("Roles", "Signing in"). Every function that
// changes something returns its result or a Failure, and does it all in one transaction or not at all.
import { LIMITS, PERSON_ID, ROLES, fail, isFresh } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { addBytes, byteLength, getMeta, setMeta } from "./db.js";
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Role} Role
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {{id: string, name: string, role: Role, token_hash: string | null, max_devices: number, lang: string, created_at: number, revoked_at: number | null, owner_until: number | null}} Person
 * @typedef {{id: string, token_hash: string, person_id: string, device: string | null, created_at: number, last_seen: number | null, revoked_at: number | null, passkey_at: number | null, enroll: number}} Session
 * @typedef {{id: string, token_hash: string, person_id: string | null, role: Role | null, enroll: number, created_at: number, expires_at: number, max_uses: number, uses: number, revoked_at: number | null}} Invite
 * @typedef {{id: string, name: string}} Who who did it, for the history
 */

const DAY = 86_400_000;
export const OWNER_MS = 7 * DAY; // how long someone who is to be an owner has to create the passkey
const ACCESS_DAYS = 90;          // how long sign-ins stay in the history
const GROUP_USES = { min: 1, max: 60, default: 20 };
/** Roles from less to more. An assistant is apart: nobody becomes one or stops being one. */
const RANK = { viewer: 0, member: 1, editor: 2, owner: 3 };
/** Who the history names when the host acts on a trip. */
export const HOST = { id: "host", name: "host" };

/** @param {DB} db @param {string} id @returns {Person | undefined} not a removed one */
export const personOf = (db, id) => /** @type {any} */ (db.all("SELECT * FROM people WHERE id = ? AND revoked_at IS NULL", id)[0]);
const everyone = (db) => /** @type {Person[]} */ (db.all("SELECT * FROM people ORDER BY created_at, id"));

/* ---------- history ---------- */
/** A history row about access. Never refused for the budget: nobody may be kept in because a trip is full.
 *  @param {DB} db @param {{now: number, by: Who, action: string, person: Who, changes?: Record<string, [unknown, unknown]>}} o */
export function logAccess(db, { now, by, action, person, changes = {} }) {
  const json = JSON.stringify(changes);
  db.run("INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes) VALUES (?, ?, ?, ?, 'people', ?, ?, ?)", now, by.id, by.name, action, person.id, person.name, json);
  addBytes(db, byteLength(json), { always: true });
}

/** Part of the object's daily purge: old sign-ins, and access that has ended or can't be used any more. @param {DB} db @param {number} now */
export function purgeAccess(db, now) {
  db.tx(() => {
    const old = "FROM activity WHERE col = 'people' AND action IN ('signin', 'signout', 'blocked') AND at < ?", before = now - ACCESS_DAYS * DAY;
    addBytes(db, -Number(/** @type {any} */ (db.all(`SELECT COALESCE(SUM(LENGTH(CAST(changes AS BLOB))), 0) n ${old}`, before)[0]).n));
    db.run(`DELETE ${old}`, before);
    db.run("DELETE FROM sessions WHERE revoked_at < ? OR COALESCE(last_seen, created_at) < ?", now - 30 * DAY, now - 400 * DAY); // no browser keeps a cookie longer than 400 days
    db.run("DELETE FROM invites WHERE revoked_at < ?1 OR expires_at < ?1", now - 30 * DAY);
    db.run("DELETE FROM challenges WHERE expires_at < ?", now);
    const token = getMeta(db, IMPORT);
    if (token && JSON.parse(token).until < now) setMeta(db, IMPORT, null);
  });
}

/* ---------- who may ---------- */
/**
 * For what only an owner may do. Call it in the same synchronous stretch as the change (after reading the request): it
 * looks again, so an owner signed out a moment ago can't finish a request that was held open. fresh: also ask for a
 * passkey check of the last few minutes. @param {DB} db @param {Actor} actor @param {number} now @returns {Failure | null}
 */
export function ownerCheck(db, actor, now, { fresh = false } = {}) {
  const s = /** @type {any} */ (actor.role === "owner" && actor.sessionId
    ? db.all("SELECT s.passkey_at FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.id = ? AND s.revoked_at IS NULL AND p.revoked_at IS NULL AND p.role = 'owner'", actor.sessionId)[0] : null);
  if (!s?.passkey_at) return fail("owner_only");
  return fresh && !isFresh(s, now) ? fail("passkey_needed") : null;
}

/** Whether the trip would still have an owner with a passkey without this one. @param {DB} db @param {string} id */
const otherOwner = (db, id) => db.all("SELECT 1 FROM people p WHERE p.id != ? AND p.role = 'owner' AND p.revoked_at IS NULL AND EXISTS (SELECT 1 FROM passkeys k WHERE k.person_id = p.id) LIMIT 1", id).length > 0;
const LAST_OWNER = "a trip needs an owner with a passkey: make someone else an owner first";

/* ---------- names ---------- */
const NAME = /^[\p{L}\p{M}\p{N} .'’-]{1,40}$/u; // \p{M}: combining marks (Hindi, Thai, Vietnamese…)
const RESERVED = ["import", "host", "assistant", "claude"]; // the history uses these for others than people
/** The name to store, or why not. @param {DB} db @param {unknown} name @param {{role?: string, except?: string}} [o] @returns {string | Failure} */
export function checkName(db, name, { role, except } = {}) {
  const n = typeof name === "string" ? name.normalize("NFC").trim().replace(/ +/g, " ") : "", low = n.toLowerCase();
  if (!NAME.test(n) || !/[\p{L}\p{N}]/u.test(n)) return fail("invalid_field", "name: 1 to 40 letters, numbers, spaces or . ' -");
  if (role !== "assistant" && RESERVED.includes(low)) return fail("invalid_field", "name: choose another one");
  if (everyone(db).some((p) => !p.revoked_at && p.id !== except && p.name.toLowerCase() === low)) return fail("exists", "someone here already has this name");
  return n;
}
const okDevices = (n) => Number.isInteger(n) && n >= LIMITS.devices.min && n <= LIMITS.devices.max;
const publicPerson = ({ id, name, role, lang }) => ({ id, name, role, lang });

/* ---------- people ---------- */
/** Everyone, for an owner: with devices, the waiting invitation and passkeys, and removed people. Others see names and
 *  roles of the people who are here. @param {DB} db @param {boolean} forOwner @param {number} now */
export function listPeople(db, forOwner, now) {
  const people = everyone(db);
  if (!forOwner) return people.filter((p) => !p.revoked_at && p.role !== "assistant").map(publicPerson);
  const sessions = /** @type {Session[]} */ (db.all("SELECT id, person_id, device, created_at, last_seen FROM sessions WHERE revoked_at IS NULL ORDER BY COALESCE(last_seen, created_at) DESC"));
  const invites = listInvites(db, now), keys = /** @type {any[]} */ (db.all("SELECT person_id, COUNT(*) n FROM passkeys GROUP BY person_id"));
  return people.map((p) => ({
    ...publicPerson(p), max_devices: p.max_devices, created_at: p.created_at, revoked_at: p.revoked_at,
    owner_until: p.owner_until, // set: is to be an owner, once the passkey is there
    passkeys: keys.find((k) => k.person_id === p.id)?.n || 0,
    connected: p.role === "assistant" ? !!p.token_hash : undefined,
    invite: invites.find((i) => i.person_id === p.id) || null,
    devices: sessions.filter((s) => s.person_id === p.id).map(({ person_id, ...s }) => s),
  }));
}

/**
 * Add someone. role "owner": a viewer who becomes an owner by creating a passkey. tokenHash: an assistant's.
 * @param {DB} db @param {{by: Who, now: number, name: unknown, role: unknown, lang?: unknown, maxDevices?: unknown, tokenHash?: string, action?: string, changes?: Record<string, [unknown, unknown]>}} o
 * @returns {Person | Failure}
 */
export function addPerson(db, { by, now, name, role, lang = "en", maxDevices = LIMITS.devices.default, tokenHash, action = "invite", changes = {} }) {
  if (typeof role !== "string" || !ROLES.includes(/** @type {Role} */ (role))) return fail("invalid_argument", `role: one of ${ROLES.join(", ")}`);
  if (!isLangCode(lang)) return fail("invalid_argument", "lang: a language code");
  if (!okDevices(maxDevices)) return fail("invalid_argument", `max_devices: ${LIMITS.devices.min} to ${LIMITS.devices.max}`);
  const good = checkName(db, name, { role });
  if (typeof good !== "string") return good;
  const id = crypto.randomUUID(), owner = role === "owner";
  return db.tx(() => {
    db.run("INSERT INTO people (id, name, role, token_hash, max_devices, lang, created_at, owner_until) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      id, good, owner ? "viewer" : role, tokenHash ?? null, /** @type {number} */ (maxDevices), /** @type {string} */ (lang), now, owner ? now + OWNER_MS : null);
    logAccess(db, { now, by: by.id ? by : { id, name: good }, action, person: { id, name: good }, changes: { role: [null, role], ...changes } });
    return /** @type {Person} */ (personOf(db, id));
  });
}

/** Whether a change of someone's access needs the passkey again. @param {DB} db @param {string} id @param {any} patch */
export function changeIsGuarded(db, id, patch) {
  const p = personOf(db, id);
  return !!p && patch?.role !== undefined && (p.role === "owner" || RANK[patch.role] > RANK[p.role]);
}

/**
 * Change someone: name, role, lang, max_devices. A new owner keeps the old role until the passkey is there (becomeOwner).
 * @param {DB} db @param {{by: Who, now: number, id: string, patch: any}} o @returns {{ok: true, sids: string[]} | Failure}
 */
export function changePerson(db, { by, now, id, patch }) {
  const p = personOf(db, id), known = ["name", "role", "lang", "max_devices"];
  if (!p) return fail("not_found");
  if (!patch || typeof patch !== "object" || Array.isArray(patch) || Object.keys(patch).some((k) => !known.includes(k))) return fail("invalid_argument", `send any of ${known.join(", ")}`);
  const name = patch.name === undefined ? p.name : checkName(db, patch.name, { role: p.role, except: p.id });
  if (typeof name !== "string") return name;
  const { role = p.role, lang = p.lang, max_devices: max = p.max_devices } = patch;
  if (!isLangCode(lang)) return fail("invalid_argument", "lang: a language code");
  if (!okDevices(max)) return fail("invalid_argument", `max_devices: ${LIMITS.devices.min} to ${LIMITS.devices.max}`);
  if (role !== p.role && (p.role === "assistant" || !Object.hasOwn(RANK, role))) return fail("invalid_argument", "role: one of owner, editor, member, viewer");
  const setsRole = patch.role !== undefined && (role !== p.role || (role !== "owner" && !!p.owner_until)); // the same role again: no longer to be an owner
  if (p.role === "owner" && role !== "owner" && !otherOwner(db, p.id)) return fail("invalid_argument", LAST_OWNER);
  return db.tx(() => {
    /** @type {string[]} */ let sids = [];
    const log = (action, changes) => logAccess(db, { now, by, action, person: { id: p.id, name }, changes });
    if (name !== p.name) log("rename", { name: [p.name, name] });
    if (max !== p.max_devices) log("update", { max_devices: [p.max_devices, max] });
    if (setsRole && role === "owner") {
      db.run("UPDATE people SET owner_until = ? WHERE id = ?", now + OWNER_MS, p.id);
      log("role", { role: [p.role, "owner"], waiting: [null, true] });
    } else if (setsRole) {
      db.run("UPDATE people SET role = ?, owner_until = NULL WHERE id = ?", role, p.id);
      if (p.role === "owner" || p.owner_until) endInvites(db, p.id, now); // they were an owner's
      if (p.role === "owner") sids = dropPasskeys(db, p.id);
      log("role", { role: [p.role, role] });
    }
    db.run("UPDATE people SET name = ?, lang = ?, max_devices = ? WHERE id = ?", name, lang, max, p.id);
    return { ok: true, sids };
  });
}

/** Someone who is no longer an owner: no passkeys, and sessions like anyone's. Returns the sessions, whose open sockets
 *  still have the old role. */
function dropPasskeys(db, id) {
  db.run("DELETE FROM passkeys WHERE person_id = ?", id);
  db.run("UPDATE sessions SET passkey_at = NULL, enroll = 0 WHERE person_id = ?", id);
  return db.all("SELECT id FROM sessions WHERE person_id = ? AND revoked_at IS NULL", id).map((s) => s.id);
}

/**
 * Remove someone: every way in ends now, their devices are forgotten, also in the history. What they wrote stays, with
 * their name. An owner who comes back later comes back as an editor.
 * @param {DB} db @param {{by: Who, now: number, id: string}} o @returns {{ok: true, sids: string[]} | Failure}
 */
export function removePerson(db, { by, now, id }) {
  const p = personOf(db, id);
  if (!p) return fail("not_found");
  if (p.id === by.id) return fail("invalid_argument", "you can't remove yourself: another owner can");
  if (p.role === "owner" && !otherOwner(db, p.id)) return fail("invalid_argument", LAST_OWNER);
  return db.tx(() => {
    const sids = db.all("SELECT id FROM sessions WHERE person_id = ?", p.id).map((s) => /** @type {string} */ (s.id));
    for (const table of ["sessions", "invites", "passkeys"]) db.run(`DELETE FROM ${table} WHERE person_id = ?`, p.id);
    db.run("UPDATE people SET revoked_at = ?, token_hash = NULL, owner_until = NULL, role = CASE role WHEN 'owner' THEN 'editor' ELSE role END WHERE id = ?", now, p.id);
    const rows = "col = 'people' AND doc_id = ? AND json_extract(changes, '$.device') IS NOT NULL", size = "SELECT COALESCE(SUM(LENGTH(CAST(changes AS BLOB)) - LENGTH(CAST(json_remove(changes, '$.device') AS BLOB))), 0) n FROM activity WHERE ";
    addBytes(db, -Number(/** @type {any} */ (db.all(size + rows, p.id)[0]).n));
    db.run(`UPDATE activity SET changes = json_remove(changes, '$.device') WHERE ${rows}`, p.id);
    logAccess(db, { now, by, action: "revoke", person: p });
    return { ok: true, sids };
  });
}

/** Bring back someone who was removed. They need a new invitation (an assistant: a new token).
 *  @param {DB} db @param {{by: Who, now: number, id: string}} o @returns {{ok: true} | Failure} */
export function restorePerson(db, { by, now, id }) {
  const p = everyone(db).find((x) => x.id === id && x.revoked_at);
  if (!p) return fail("not_found");
  if (everyone(db).some((x) => !x.revoked_at && x.name.toLowerCase() === p.name.toLowerCase())) return fail("exists", "someone here already has this name");
  return db.tx(() => {
    db.run("UPDATE people SET revoked_at = NULL WHERE id = ?", id);
    logAccess(db, { now, by, action: "unrevoke", person: p });
    return { ok: true };
  });
}

/** A new connector token for an assistant; the old one stops working. @param {DB} db @param {{by: Who, now: number, id: string, tokenHash: string}} o @returns {{ok: true} | Failure} */
export function renewAssistant(db, { by, now, id, tokenHash }) {
  const p = personOf(db, id);
  if (!p) return fail("not_found");
  if (p.role !== "assistant") return fail("invalid_argument", "not an assistant");
  return db.tx(() => {
    db.run("UPDATE people SET token_hash = ? WHERE id = ?", tokenHash, id);
    logAccess(db, { now, by, action: "new-link", person: p });
    return { ok: true };
  });
}

/* ---------- devices ---------- */
/** Sign out devices of a person: one (sessionId), or all but one (except). Returns their ids, for closing their sockets.
 *  @param {DB} db @param {string} personId @param {number} now @param {{sessionId?: string, except?: string}} [o] @returns {string[]} */
export function endSessions(db, personId, now, { sessionId = "", except = "" } = {}) {
  return db.all("UPDATE sessions SET revoked_at = ?1, enroll = 0 WHERE person_id = ?2 AND revoked_at IS NULL AND (?3 = '' OR id = ?3) AND id != ?4 RETURNING id", now, personId, sessionId, except)
    .map((s) => /** @type {string} */ (s.id));
}

/** An owner signs out one device of someone, or all of them but the owner's own one.
 *  @param {DB} db @param {{by: Who, now: number, id: string, device?: string, except?: string}} o @returns {{ok: true, sids: string[]} | Failure} */
export function signOutPerson(db, { by, now, id, device, except }) {
  const p = personOf(db, id);
  if (!p || (device !== undefined && typeof device !== "string")) return fail(p ? "invalid_argument" : "not_found");
  return db.tx(() => {
    const name = device && /** @type {any} */ (db.all("SELECT device FROM sessions WHERE id = ? AND person_id = ? AND revoked_at IS NULL", device, id)[0])?.device;
    const sids = endSessions(db, id, now, { sessionId: device, except });
    if (device && !sids.length) return fail("not_found");
    if (sids.length) logAccess(db, { now, by, action: "signout", person: p, changes: name ? { device: [name, null] } : {} });
    return { ok: true, sids };
  });
}

/**
 * Sign everyone out, for when a phone or link may be in the wrong hands: all devices but this one, all invitations, and
 * with assistants: true all connector tokens. Passkeys stay. (The route is admin.js, which asks for a fresh passkey.)
 * @param {DB} db @param {{by: Who, now: number, except?: string, assistants?: boolean}} o
 */
export function signOutEveryone(db, { by, now, except = "", assistants = false }) {
  return db.tx(() => {
    const sids = db.all("UPDATE sessions SET revoked_at = ?, enroll = 0 WHERE revoked_at IS NULL AND id != ? RETURNING id", now, except).map((s) => /** @type {string} */ (s.id));
    db.run("UPDATE invites SET revoked_at = ? WHERE revoked_at IS NULL", now);
    if (assistants) db.run("UPDATE people SET token_hash = NULL WHERE role = 'assistant'");
    setMeta(db, IMPORT, null);
    logAccess(db, { now, by, action: "lockdown", person: { id: "all", name: "everyone" }, changes: { devices: [null, sids.length] } });
    return { ok: true, sids };
  });
}

/* ---------- invitations ---------- */
const LIVE = "revoked_at IS NULL AND expires_at > ? AND uses < max_uses";
/** @param {DB} db @param {string} hash @param {number} now @returns {Invite | undefined} one that can be used now */
export function liveInvite(db, hash, now) {
  const i = /** @type {any} */ (db.all(`SELECT * FROM invites WHERE token_hash = ? AND ${LIVE}`, hash, now)[0]);
  return i && (!i.person_id || personOf(db, i.person_id)) ? i : undefined;
}
/** The invitations that still work, without their secrets (only a hash is kept). @param {DB} db @param {number} now */
export const listInvites = (db, now) => /** @type {any[]} */ (db.all(`SELECT id, person_id, role, created_at, expires_at, max_uses, uses FROM invites WHERE ${LIVE} ORDER BY created_at DESC`, now));
const endInvites = (db, personId, now) => db.run("UPDATE invites SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL", now, personId);

/** How long an invitation works. @param {unknown} days */
export function badDays(days = LIMITS.inviteDays.default) {
  const { min, max } = LIMITS.inviteDays;
  return Number.isInteger(days) && /** @type {number} */ (days) >= min && /** @type {number} */ (days) <= max ? null : fail("invalid_argument", `days: ${min} to ${max}`);
}

/** Whether an invitation for this person is an owner's, which needs the passkey again. @param {DB} db @param {string} id */
export const inviteIsGuarded = (db, id) => { const p = personOf(db, id); return p?.role === "owner" || !!p?.owner_until; };

/**
 * Make an invitation: for a person (once; their earlier one stops working), or the group link (role, max_uses; the
 * earlier one stops working). One for an owner, or for someone who is to be one, lets them create a passkey (enroll).
 * @param {DB} db @param {{by: Who, now: number, tokenHash: string, person?: unknown, role?: unknown, days?: unknown, max_uses?: unknown}} o
 * @returns {{id: string, person: Person | null, expires_at: number} | Failure}
 */
export function makeInvite(db, { by, now, tokenHash, person, role, days = LIMITS.inviteDays.default, max_uses: uses }) {
  const bad = badDays(days);
  if (bad) return bad;
  if ((person === undefined) === (role === undefined)) return fail("invalid_argument", "send person, or role for the group link");
  const id = crypto.randomUUID(), expires = now + /** @type {number} */ (days) * DAY;
  const add = (personId, groupRole, enroll, times) => db.run("INSERT INTO invites (id, token_hash, person_id, role, enroll, created_at, expires_at, max_uses) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    id, tokenHash, personId, groupRole, enroll, now, expires, times);
  if (role !== undefined) {
    const times = uses ?? GROUP_USES.default;
    if (typeof role !== "string" || !["editor", "member", "viewer"].includes(role)) return fail("invalid_argument", "role: editor, member or viewer");
    if (!Number.isInteger(times) || /** @type {number} */ (times) < GROUP_USES.min || /** @type {number} */ (times) > GROUP_USES.max) return fail("invalid_argument", `max_uses: ${GROUP_USES.min} to ${GROUP_USES.max}`);
    return db.tx(() => {
      db.run("UPDATE invites SET revoked_at = ? WHERE person_id IS NULL AND revoked_at IS NULL", now);
      add(null, role, 0, times);
      logAccess(db, { now, by, action: "new-link", person: { id: "group", name: "group" }, changes: { role: [null, role], max_uses: [null, times] } });
      return { id, person: null, expires_at: expires };
    });
  }
  const p = typeof person === "string" ? personOf(db, person) : undefined;
  if (!p) return fail("not_found");
  if (p.role === "assistant") return fail("invalid_argument", "an assistant has a connector token, not an invitation");
  return db.tx(() => {
    const owner = p.role === "owner" || !!p.owner_until;
    endInvites(db, p.id, now);
    add(p.id, null, owner ? 1 : 0, 1);
    if (p.owner_until) db.run("UPDATE people SET owner_until = ? WHERE id = ?", Math.max(now + OWNER_MS, expires), p.id);
    logAccess(db, { now, by, action: "new-link", person: p });
    return { id, person: p, expires_at: expires };
  });
}

/** @param {DB} db @param {{by: Who, now: number, id: string}} o @returns {{ok: true} | Failure} */
export function endInvite(db, { by, now, id }) {
  const i = /** @type {any} */ (db.all("SELECT i.person_id, p.name FROM invites i LEFT JOIN people p ON p.id = i.person_id WHERE i.id = ? AND i.revoked_at IS NULL", id)[0]);
  if (!i) return fail("not_found");
  return db.tx(() => {
    db.run("UPDATE invites SET revoked_at = ? WHERE id = ?", now, id);
    logAccess(db, { now, by, action: "end-link", person: i.person_id ? { id: i.person_id, name: i.name } : { id: "group", name: "group" } });
    return { ok: true };
  });
}

/* ---------- owners ---------- */
/** Why this session may create a passkey now, or null: "owner" (it makes them one), "enroll" (it replaces what they had),
 *  "add" (another one). @param {Person} p @param {Session} s @param {number} now */
export function mayCreatePasskey(p, s, now) {
  if (p.role !== "owner") return p.owner_until && p.owner_until > now ? "owner" : null;
  return s.enroll ? "enroll" : isFresh(s, now) ? "add" : null;
}

/** `me.passkey` in GET docs: what the app should ask of this person now. @param {DB} db @param {Actor} actor @param {number} now @returns {"create" | "confirm" | undefined} */
export function passkeyNeed(db, actor, now) {
  const at = actor.sessionId && sessionOf(db, actor.sessionId);
  if (!at) return undefined;
  const why = mayCreatePasskey(at.person, at.session, now);
  if (why === "owner" || why === "enroll") return "create";
  return at.person.role === "owner" && !at.session.passkey_at ? "confirm" : undefined;
}

/** A session that works, with its person. @param {DB} db @param {string} id @returns {{session: Session, person: Person} | null} */
export function sessionOf(db, id) {
  const session = /** @type {any} */ (db.all("SELECT * FROM sessions WHERE id = ? AND revoked_at IS NULL", id)[0]), person = session && personOf(db, session.person_id);
  return person ? { session, person } : null;
}

/** What a new passkey changes besides being saved (call it in the same transaction). Returns the sessions it ended.
 *  @param {DB} db @param {{person: Person, session: Session, why: "owner" | "enroll" | "add", now: number}} o */
export function passkeyCreated(db, { person: p, session, why, now }) {
  /** @type {string[]} */ let sids = [];
  if (why === "owner") db.run("UPDATE people SET role = 'owner', owner_until = NULL WHERE id = ?", p.id);
  if (why === "enroll") sids = endSessions(db, p.id, now, { except: session.id });
  if (why !== "add") endInvites(db, p.id, now);
  db.run("UPDATE sessions SET enroll = 0 WHERE person_id = ?", p.id);
  db.run("UPDATE sessions SET passkey_at = ? WHERE id = ?", now, session.id);
  logAccess(db, { now, by: p, person: p, ...(why === "owner" ? { action: "role", changes: { role: [p.role, "owner"] } } : { action: "passkey", changes: { [why === "enroll" ? "replaced" : "added"]: [null, true] } }) });
  return sids;
}

/** The first person of a new trip: a viewer who becomes its owner by creating a passkey, with an invitation. Called by
 *  POST /api/trips. @param {DB} db @param {{now: number, name: unknown, lang?: unknown, tokenHash: string, days?: number}} o */
export function firstOwner(db, { now, name, lang, tokenHash, days }) {
  return badDays(days) || db.tx(() => {
    const p = addPerson(db, { by: HOST, now, name, role: "owner", lang });
    if ("error" in p) return p;
    return makeInvite(db, { by: HOST, now, tokenHash, person: p.id, days });
  });
}

/** The host's way to give a trip back to its owner (POST /api/trips/:id/owner-link): the named one, or the first owner,
 *  or who is to be the first. The history shows it. @param {DB} db @param {{now: number, tokenHash: string, person?: string, days?: number}} o */
export function ownerInvite(db, { now, tokenHash, person, days }) {
  const owners = everyone(db).filter((p) => !p.revoked_at && (p.role === "owner" || p.owner_until)).sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
  const p = person === undefined ? owners[0] : owners.find((x) => x.id === person);
  return p ? makeInvite(db, { by: HOST, now, tokenHash, person: p.id, days }) : fail("not_found");
}

/* ---------- import ---------- */
const IMPORT = "import_token";
/** Keep the credential of scripts/import-trip.mjs; an earlier one stops working. The route (archive.js) checks that the
 *  trip has no places and asks for a fresh passkey. @param {DB} db @param {{now: number, tokenHash: string, person: string}} o */
export function saveImportToken(db, { now, tokenHash, person }) {
  const until = now + LIMITS.importMs;
  setMeta(db, IMPORT, JSON.stringify({ hash: tokenHash, person, until }));
  return { expires_at: until };
}
/** The owner an import token stands for, or null. @param {DB} db @param {string} hash @param {number} now @returns {Person | null} */
export function importOwner(db, hash, now) {
  const t = JSON.parse(getMeta(db, IMPORT) || "null"), p = t && t.hash === hash && t.until > now && personOf(db, t.person);
  return p?.role === "owner" ? p : null;
}
/** The import has ended. @param {DB} db */
export const endImportToken = (db) => setMeta(db, IMPORT, null);

/**
 * Import: the owner of this trip and the archive's owner are one person. They keep their devices and passkeys and get the
 * archive's id and name. Returns the id they have from now on. When the archive's owner is someone who already uses this
 * trip (importing over it), both stay who they are. Repeating it changes nothing. Call it in the import's transaction.
 * @param {DB} db @param {string} from the person's id now @param {{id: string, name: string, lang?: string}} to @returns {{ok: true, id: string} | Failure}
 */
export function takeIdentity(db, from, to) {
  const p = personOf(db, from);
  if (!p) return personOf(db, to.id)?.role === "owner" ? { ok: true, id: to.id } : fail("not_found");
  if (!PERSON_ID.test(to.id)) return fail("invalid_argument", "a person's id");
  if (to.id !== from && ["sessions", "passkeys"].some((t) => db.all(`SELECT 1 FROM ${t} WHERE person_id = ? LIMIT 1`, to.id).length)) return { ok: true, id: from };
  return db.tx(() => {
    if (to.id !== from) {
      db.run("DELETE FROM people WHERE id = ?", to.id); // the archive's own row, if it is already here
      db.run("UPDATE people SET id = ? WHERE id = ?", to.id, from);
      for (const table of ["sessions", "passkeys", "invites"]) db.run(`UPDATE ${table} SET person_id = ? WHERE person_id = ?`, to.id, from);
      db.run("UPDATE activity SET who_id = ? WHERE who_id = ?", to.id, from);
      db.run("UPDATE activity SET doc_id = ? WHERE col = 'people' AND doc_id = ?", to.id, from);
      const t = JSON.parse(getMeta(db, IMPORT) || "null");
      if (t?.person === from) setMeta(db, IMPORT, JSON.stringify({ ...t, person: to.id }));
    }
    db.run("UPDATE people SET name = ?, lang = ? WHERE id = ?", to.name, to.lang ?? p.lang, to.id);
    return { ok: true, id: to.id };
  });
}
