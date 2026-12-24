// The people of a trip and their access: roles, devices, invitations, connector tokens, and the history rows about them.
// Synchronous, no I/O besides db. The rules are in docs/CONTRACTS.md ("Roles", "Signing in"). Every function that
// changes something returns its result or a Failure, and does it all in one transaction or not at all.
import { LIMITS, ROLES, fail, isFresh } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { DAY_MS, isObject } from "../../lib/util.js";
import { randomText } from "../tokens.js";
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

export const OWNER_MS = 7 * DAY_MS; // how long someone who is to be an owner has to create the passkey
const ACCESS_DAYS = 90; // how long sign-ins stay in the history
const ENDED_DAYS = 30; // how long sessions and invitations that ended are kept
const COOKIE_DAYS = 400; // no browser keeps a cookie longer
/** How many people can join with the group link. */
const GROUP_USES = { min: 1, max: 60, default: 20 };
/** Roles from less to more. An assistant is apart: nobody becomes one or stops being one. */
const RANK = { viewer: 0, member: 1, editor: 2, owner: 3 };
/** Who the history names when the host acts on a trip. */
export const HOST = { id: "host", name: "host" };

/** A person who is on the trip (not a removed one). @param {DB} db @param {string} id @returns {Person | undefined} */
export const personOf = (db, id) =>
  /** @type {any} */ (db.all("SELECT * FROM people WHERE id = ? AND revoked_at IS NULL", id)[0]);
/** All people, also removed ones and assistants. @param {DB} db */
const everyone = (db) => /** @type {Person[]} */ (db.all("SELECT * FROM people ORDER BY created_at, id"));

/* ---------- history ---------- */
/** A history row about access. Never refused for the budget: nobody may be kept in because a trip is full.
 *  @param {DB} db @param {{now: number, by: Who, action: string, person: Who, changes?: Record<string, [unknown, unknown]>}} o */
export function logAccess(db, { now, by, action, person, changes = {} }) {
  const json = JSON.stringify(changes);
  db.run(
    `INSERT INTO activity (at, who_id, who, action, col, doc_id, name, changes)
     VALUES (?, ?, ?, ?, 'people', ?, ?, ?)`,
    now,
    by.id,
    by.name,
    action,
    person.id,
    person.name,
    json,
  );
  addBytes(db, byteLength(json), { always: true });
}

/** Part of the object's daily purge: old sign-ins, and access that has ended or can't be used any more. @param {DB} db @param {number} now */
export function purgeAccess(db, now) {
  db.tx(() => {
    const oldRows = "FROM activity WHERE col = 'people' AND action IN ('signin', 'signout', 'blocked') AND at < ?";
    const before = now - ACCESS_DAYS * DAY_MS;
    const size = /** @type {any} */ (
      db.all(`SELECT COALESCE(SUM(LENGTH(CAST(changes AS BLOB))), 0) n ${oldRows}`, before)[0]
    );
    addBytes(db, -Number(size.n));
    db.run(`DELETE ${oldRows}`, before);
    db.run(
      "DELETE FROM sessions WHERE revoked_at < ? OR COALESCE(last_seen, created_at) < ?",
      now - ENDED_DAYS * DAY_MS,
      now - COOKIE_DAYS * DAY_MS,
    );
    db.run("DELETE FROM invites WHERE revoked_at < ?1 OR expires_at < ?1", now - ENDED_DAYS * DAY_MS);
    db.run("DELETE FROM challenges WHERE expires_at < ?", now);
  });
}

/* ---------- who may ---------- */
/**
 * For what only an owner may do. Call it in the same synchronous stretch as the change (after reading the request): it
 * looks again, so an owner signed out a moment ago can't finish a request that was held open. fresh: also ask for a
 * passkey check of the last few minutes. @param {DB} db @param {Actor} actor @param {number} now @returns {Failure | null}
 */
export function ownerCheck(db, actor, now, { fresh = false } = {}) {
  if (actor.role !== "owner" || !actor.sessionId) return fail("owner_only");
  const session = /** @type {any} */ (
    db.all(
      `SELECT s.passkey_at FROM sessions s JOIN people p ON p.id = s.person_id
       WHERE s.id = ? AND s.revoked_at IS NULL AND p.revoked_at IS NULL AND p.role = 'owner'`,
      actor.sessionId,
    )[0]
  );
  if (!session?.passkey_at) return fail("owner_only");
  return fresh && !isFresh(session, now) ? fail("passkey_needed") : null;
}

/** Whether the trip would still have an owner with a passkey without this one. @param {DB} db @param {string} id */
const otherOwner = (db, id) =>
  db.all(
    `SELECT 1 FROM people p
     WHERE p.id != ? AND p.role = 'owner' AND p.revoked_at IS NULL
       AND EXISTS (SELECT 1 FROM passkeys k WHERE k.person_id = p.id)
     LIMIT 1`,
    id,
  ).length > 0;
const LAST_OWNER = "a trip needs an owner with a passkey: make someone else an owner first";

/* ---------- names ---------- */
const NAME = /^[\p{L}\p{M}\p{N} .'’-]{1,40}$/u; // \p{M}: combining marks (Hindi, Thai, Vietnamese…)
const RESERVED = ["import", "host", "assistant", "claude"]; // the history uses these for others than people
/** The name to store, or why not. @param {DB} db @param {unknown} name @param {{role?: string, except?: string}} [o] @returns {string | Failure} */
export function checkName(db, name, { role, except } = {}) {
  const tidy = typeof name === "string" ? name.normalize("NFC").trim().replace(/ +/g, " ") : "";
  if (!NAME.test(tidy) || !/[\p{L}\p{N}]/u.test(tidy))
    return fail("invalid_field", "name: 1 to 40 letters, numbers, spaces or . ' -");
  if (role !== "assistant" && RESERVED.includes(tidy.toLowerCase()))
    return fail("invalid_field", "name: choose another one");
  return isNameTaken(db, tidy, except) ? fail("exists", "someone here already has this name") : tidy;
}
/** Whether someone on the trip has this name. @param {DB} db @param {string} name @param {string} [except] not this person */
const isNameTaken = (db, name, except) =>
  everyone(db).some((p) => !p.revoked_at && p.id !== except && p.name.toLowerCase() === name.toLowerCase());

/** What is wrong with these settings of a person, or null. */
function badSettings(lang, maxDevices) {
  const { min, max } = LIMITS.devices;
  if (!isLangCode(lang)) return fail("invalid_argument", "lang: a language code");
  return isWhole(maxDevices, min, max) ? null : fail("invalid_argument", `max_devices: ${min} to ${max}`);
}
const USED = "used:"; // + an assistant's id: when its address was used last
/** When an assistant's address was used last, or null: never since it was made. @param {DB} db @param {string} id */
export const assistantLastUsed = (db, id) => Number(getMeta(db, `${USED}${id}`)) || null;
/** @param {DB} db @param {string} id @param {number | null} at null: forget it */
export const setAssistantLastUsed = (db, id, at) => setMeta(db, `${USED}${id}`, at);

/** What anyone on the trip may know of someone. */
const publicPerson = ({ id, name, role, lang }) => ({ id, name, role, lang });

/* ---------- people ---------- */
/** Everyone, for an owner: with devices, the waiting invitation and passkeys, and removed people. Others see names and
 *  roles of the people who are here. @param {DB} db @param {boolean} forOwner @param {number} now */
export function listPeople(db, forOwner, now) {
  const people = everyone(db);
  if (!forOwner) return people.filter((p) => !p.revoked_at && p.role !== "assistant").map(publicPerson);
  const sessions = /** @type {Session[]} */ (
    db.all(
      `SELECT id, person_id, device, created_at, last_seen FROM sessions
       WHERE revoked_at IS NULL ORDER BY COALESCE(last_seen, created_at) DESC`,
    )
  );
  const invites = listInvites(db, now);
  const keys = /** @type {any[]} */ (db.all("SELECT person_id, COUNT(*) n FROM passkeys GROUP BY person_id"));
  return people.map((p) => ({
    ...publicPerson(p),
    max_devices: p.max_devices,
    created_at: p.created_at,
    revoked_at: p.revoked_at,
    owner_until: p.owner_until, // set: is to be an owner, once the passkey is there
    passkeys: keys.find((k) => k.person_id === p.id)?.n || 0,
    ...(p.role === "assistant" ? { connected: !!p.token_hash, last_used: assistantLastUsed(db, p.id) } : {}),
    invite: invites.find((i) => i.person_id === p.id) || null,
    devices: sessions.filter((s) => s.person_id === p.id).map(({ person_id, ...s }) => s),
  }));
}

/**
 * Add someone. role "owner": a viewer who becomes an owner by creating a passkey. tokenHash: an assistant's.
 * @param {DB} db @param {{by: Who, now: number, name: unknown, role: unknown, lang?: unknown, maxDevices?: unknown, tokenHash?: string, action?: string, changes?: Record<string, [unknown, unknown]>}} o
 * @returns {Person | Failure}
 */
export function addPerson(
  db,
  { by, now, name, role, lang = "en", maxDevices = LIMITS.devices.default, tokenHash, action = "invite", changes = {} },
) {
  if (typeof role !== "string" || !ROLES.includes(/** @type {Role} */ (role)))
    return fail("invalid_argument", `role: one of ${ROLES.join(", ")}`);
  const wrong = badSettings(lang, maxDevices);
  if (wrong) return wrong;
  const checkedName = checkName(db, name, { role });
  if (typeof checkedName !== "string") return checkedName;
  const id = crypto.randomUUID();
  const isOwner = role === "owner";
  return db.tx(() => {
    db.run(
      `INSERT INTO people (id, name, role, token_hash, max_devices, lang, created_at, owner_until)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      checkedName,
      isOwner ? "viewer" : role,
      tokenHash ?? null,
      /** @type {number} */ (maxDevices),
      /** @type {string} */ (lang),
      now,
      isOwner ? now + OWNER_MS : null,
    );
    const person = { id, name: checkedName };
    logAccess(db, {
      now,
      by: by.id ? by : person, // someone who joins by the group link does it themselves
      action,
      person,
      changes: { role: [null, role], ...changes },
    });
    return /** @type {Person} */ (personOf(db, id));
  });
}

/** Whether a change of someone's access needs the passkey again. @param {DB} db @param {string} id @param {any} patch */
export function changeIsGuarded(db, id, patch) {
  const person = personOf(db, id);
  if (!person || patch?.role === undefined) return false;
  return person.role === "owner" || RANK[patch.role] > RANK[person.role];
}

/**
 * Change someone: name, role, lang, max_devices. A new owner keeps the old role until the passkey is there (becomeOwner).
 * @param {DB} db @param {{by: Who, now: number, id: string, patch: any}} o @returns {{ok: true} | Failure}
 */
export function changePerson(db, { by, now, id, patch }) {
  const person = personOf(db, id);
  if (!person) return fail("not_found");
  if (!isObject(patch) || Object.keys(patch).some((key) => !CHANGEABLE.includes(key)))
    return fail("invalid_argument", `send any of ${CHANGEABLE.join(", ")}`);
  const name = patch.name === undefined ? person.name : checkName(db, patch.name, { role: person.role, except: id });
  if (typeof name !== "string") return name;
  const { role = person.role, lang = person.lang, max_devices: maxDevices = person.max_devices } = patch;
  const wrong = badSettings(lang, maxDevices) || badRoleChange(db, person, role);
  if (wrong) return wrong;
  return db.tx(() => {
    const log = (action, changes) => logAccess(db, { now, by, action, person: { id, name }, changes });
    if (name !== person.name) log("rename", { name: [person.name, name] });
    if (maxDevices !== person.max_devices) log("update", { max_devices: [person.max_devices, maxDevices] });
    if (patch.role !== undefined) setRole(db, person, role, now, log);
    db.run("UPDATE people SET name = ?, lang = ?, max_devices = ? WHERE id = ?", name, lang, maxDevices, id);
    return { ok: true };
  });
}
/** What changePerson takes. */
const CHANGEABLE = ["name", "role", "lang", "max_devices"];

/** Why this person can't get this role, or null. @param {DB} db @param {Person} person @param {string} role */
function badRoleChange(db, person, role) {
  if (role === person.role) return null;
  if (person.role === "assistant" || !Object.hasOwn(RANK, role))
    return fail("invalid_argument", "role: one of owner, editor, member, viewer");
  return person.role === "owner" && !otherOwner(db, person.id) ? fail("invalid_argument", LAST_OWNER) : null;
}
/** The same role again means: no longer to be an owner. @param {DB} db @param {Person} person as they were
 *  @param {string} role @param {number} now @param {(action: string, changes: Record<string, [unknown, unknown]>) => void} log */
function setRole(db, person, role, now, log) {
  const isOwner = person.role === "owner";
  const wasToBeOwner = !!person.owner_until;
  if (role === person.role && (isOwner || !wasToBeOwner)) return;
  if (role === "owner") {
    db.run("UPDATE people SET owner_until = ? WHERE id = ?", now + OWNER_MS, person.id);
    log("role", { role: [person.role, "owner"], waiting: [null, true] });
    return;
  }
  db.run("UPDATE people SET role = ?, owner_until = NULL WHERE id = ?", role, person.id);
  if (isOwner || wasToBeOwner) endInvites(db, person.id, now); // they were an owner's
  if (isOwner) dropPasskeys(db, person.id);
  log("role", { role: [person.role, role] });
}

/** Someone who is no longer an owner: no passkeys, and sessions like anyone's, which go on. */
function dropPasskeys(db, id) {
  db.run("DELETE FROM passkeys WHERE person_id = ?", id);
  db.run("UPDATE sessions SET passkey_at = NULL, enroll = 0 WHERE person_id = ?", id);
}

/**
 * Remove someone: every way in ends now, their devices are forgotten, also in the history. What they wrote stays, with
 * their name. An owner who comes back later comes back as an editor.
 * @param {DB} db @param {{by: Who, now: number, id: string}} o @returns {{ok: true, sids: string[]} | Failure}
 */
export function removePerson(db, { by, now, id }) {
  const person = personOf(db, id);
  if (!person) return fail("not_found");
  if (id === by.id) return fail("invalid_argument", "you can't remove yourself: another owner can");
  if (person.role === "owner" && !otherOwner(db, id)) return fail("invalid_argument", LAST_OWNER);
  return db.tx(() => {
    const sessions = db.all("SELECT id FROM sessions WHERE person_id = ?", id);
    for (const table of ["sessions", "invites", "passkeys"]) db.run(`DELETE FROM ${table} WHERE person_id = ?`, id);
    db.run(
      `UPDATE people SET revoked_at = ?, token_hash = NULL, owner_until = NULL,
         role = CASE role WHEN 'owner' THEN 'editor' ELSE role END
       WHERE id = ?`,
      now,
      id,
    );
    forgetDevices(db, id);
    setAssistantLastUsed(db, id, null);
    logAccess(db, { now, by, action: "revoke", person });
    return { ok: true, sids: sessions.map((session) => /** @type {string} */ (session.id)) };
  });
}
/** Take the names of someone's devices out of the history. @param {DB} db @param {string} personId */
function forgetDevices(db, personId) {
  const rows = "col = 'people' AND doc_id = ? AND json_extract(changes, '$.device') IS NOT NULL";
  const size = /** @type {any} */ (
    db.all(
      `SELECT COALESCE(SUM(
         LENGTH(CAST(changes AS BLOB)) - LENGTH(CAST(json_remove(changes, '$.device') AS BLOB))
       ), 0) n FROM activity WHERE ${rows}`,
      personId,
    )[0]
  );
  addBytes(db, -Number(size.n));
  db.run(`UPDATE activity SET changes = json_remove(changes, '$.device') WHERE ${rows}`, personId);
}

/** Bring back someone who was removed. They need a new invitation (an assistant: a new token).
 *  @param {DB} db @param {{by: Who, now: number, id: string}} o @returns {{ok: true} | Failure} */
export function restorePerson(db, { by, now, id }) {
  const person = everyone(db).find((p) => p.id === id && p.revoked_at);
  if (!person) return fail("not_found");
  if (isNameTaken(db, person.name)) return fail("exists", "someone here already has this name");
  return db.tx(() => {
    db.run("UPDATE people SET revoked_at = NULL WHERE id = ?", id);
    logAccess(db, { now, by, action: "unrevoke", person });
    return { ok: true };
  });
}

/** A new connector token for an assistant; the old one stops working.
 *  @param {DB} db @param {{by: Who, now: number, id: string, tokenHash: string}} o @returns {{ok: true} | Failure} */
export function renewAssistant(db, { by, now, id, tokenHash }) {
  const person = personOf(db, id);
  if (!person) return fail("not_found");
  if (person.role !== "assistant") return fail("invalid_argument", "not an assistant");
  return db.tx(() => {
    db.run("UPDATE people SET token_hash = ? WHERE id = ?", tokenHash, id);
    setAssistantLastUsed(db, id, null);
    logAccess(db, { now, by, action: "new-link", person });
    return { ok: true };
  });
}

/* ---------- devices ---------- */
/** Sign out devices of a person: one (sessionId), or all but one (except). Returns their ids, for closing their sockets.
 *  @param {DB} db @param {string} personId @param {number} now @param {{sessionId?: string, except?: string}} [o] @returns {string[]} */
export function endSessions(db, personId, now, { sessionId = "", except = "" } = {}) {
  const ended = db.all(
    `UPDATE sessions SET revoked_at = ?1, enroll = 0
     WHERE person_id = ?2 AND revoked_at IS NULL AND (?3 = '' OR id = ?3) AND id != ?4
     RETURNING id`,
    now,
    personId,
    sessionId,
    except,
  );
  return ended.map((session) => /** @type {string} */ (session.id));
}

/**
 * Note which session made someone's "add this phone" code (one at a time), so that the code ends with it: a phone that was
 * signed out must not bring itself back. The Registry has the code's hash and knows nothing of sessions.
 * @param {DB} db @param {{personId: string, sessionId: string, expiresAt: number}} o
 */
export function keepCode(db, { personId, sessionId, expiresAt }) {
  db.tx(() => {
    db.run("DELETE FROM challenges WHERE purpose = ?", `code:${personId}`);
    db.run(
      "INSERT INTO challenges (challenge, purpose, session_id, expires_at) VALUES (?, ?, ?, ?)",
      randomText(),
      `code:${personId}`,
      sessionId,
      expiresAt,
    );
  });
}
/** Use up someone's code: who it signs in, or null when it ended.
 *  @param {DB} db @param {string} personId @param {number} now @returns {Person | null} */
export function takeCode(db, personId, now) {
  const code = /** @type {any} */ (
    db.all("DELETE FROM challenges WHERE purpose = ? RETURNING session_id, expires_at", `code:${personId}`)[0]
  );
  const madeBy = code && code.expires_at > now ? sessionOf(db, code.session_id) : null;
  return madeBy?.person.id === personId ? madeBy.person : null;
}

/** An owner signs out one device of someone, or all of them but the owner's own one.
 *  @param {DB} db @param {{by: Who, now: number, id: string, device?: string, except?: string}} o @returns {{ok: true, sids: string[]} | Failure} */
export function signOutPerson(db, { by, now, id, device, except }) {
  const person = personOf(db, id);
  if (!person) return fail("not_found");
  if (device !== undefined && typeof device !== "string") return fail("invalid_argument");
  return db.tx(() => {
    const deviceName = device && nameOfDevice(db, id, device);
    const sids = endSessions(db, id, now, { sessionId: device, except });
    if (device && !sids.length) return fail("not_found");
    /** @type {Record<string, [unknown, unknown]>} */
    const changes = deviceName ? { device: [deviceName, null] } : {};
    if (sids.length) logAccess(db, { now, by, action: "signout", person, changes });
    return { ok: true, sids };
  });
}
/** What a signed-in device of someone is called. @param {DB} db @param {string} personId @param {string} sessionId */
function nameOfDevice(db, personId, sessionId) {
  const sql = "SELECT device FROM sessions WHERE id = ? AND person_id = ? AND revoked_at IS NULL";
  return /** @type {any} */ (db.all(sql, sessionId, personId)[0])?.device;
}

/**
 * Sign everyone out, for when a phone or link may be in the wrong hands: all devices but this one, all invitations, and
 * with assistants: true all connector tokens. Passkeys stay. (The route is admin.js, which asks for a fresh passkey.)
 * @param {DB} db @param {{by: Who, now: number, except?: string, assistants?: boolean}} o
 */
export function signOutEveryone(db, { by, now, except = "", assistants = false }) {
  return db.tx(() => {
    const ended = db.all(
      "UPDATE sessions SET revoked_at = ?, enroll = 0 WHERE revoked_at IS NULL AND id != ? RETURNING id",
      now,
      except,
    );
    const sids = ended.map((session) => /** @type {string} */ (session.id));
    db.run("UPDATE invites SET revoked_at = ? WHERE revoked_at IS NULL", now);
    if (assistants) db.run("UPDATE people SET token_hash = NULL WHERE role = 'assistant'");
    setMeta(db, IMPORT, null);
    logAccess(db, {
      now,
      by,
      action: "lockdown",
      person: { id: "all", name: "everyone" },
      changes: { devices: [null, sids.length] },
    });
    return { ok: true, sids };
  });
}

/* ---------- invitations ---------- */
/** As part of a query: an invitation that still works at the moment given. */
const LIVE = "revoked_at IS NULL AND expires_at > ? AND uses < max_uses";
/** The invitation with this secret, if it can be used now. @param {DB} db @param {string} hash @param {number} now @returns {Invite | undefined} */
export function liveInvite(db, hash, now) {
  const invite = /** @type {any} */ (db.all(`SELECT * FROM invites WHERE token_hash = ? AND ${LIVE}`, hash, now)[0]);
  return invite && (!invite.person_id || personOf(db, invite.person_id)) ? invite : undefined;
}
/** The invitations that still work, without their secrets (only a hash is kept). @param {DB} db @param {number} now */
export const listInvites = (db, now) =>
  /** @type {any[]} */ (
    db.all(
      `SELECT id, person_id, role, created_at, expires_at, max_uses, uses FROM invites
       WHERE ${LIVE} ORDER BY created_at DESC`,
      now,
    )
  );
const endInvites = (db, personId, now) =>
  db.run("UPDATE invites SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL", now, personId);

/** What is wrong with how long an invitation is to work, or null. @param {unknown} days */
export function badDays(days = LIMITS.inviteDays.default) {
  const { min, max } = LIMITS.inviteDays;
  return isWhole(days, min, max) ? null : fail("invalid_argument", `days: ${min} to ${max}`);
}
/** Whether it is a whole number from min to max. @param {unknown} value @param {number} min @param {number} max */
const isWhole = (value, min, max) =>
  Number.isInteger(value) && /** @type {number} */ (value) >= min && /** @type {number} */ (value) <= max;

/** Whether an invitation for this person is an owner's, which needs the passkey again. @param {DB} db @param {string} id */
export const inviteIsGuarded = (db, id) => {
  const person = personOf(db, id);
  return person?.role === "owner" || !!person?.owner_until;
};

/**
 * Make an invitation: for a person (once; their earlier one stops working), or the group link (role, max_uses; the
 * earlier one stops working). One for an owner, or for someone who is to be one, lets them create a passkey (enroll).
 * @param {DB} db @param {{by: Who, now: number, tokenHash: string, person?: unknown, role?: unknown, days?: unknown, max_uses?: unknown}} o
 * @returns {{id: string, person: Person | null, expires_at: number} | Failure}
 */
export function makeInvite(db, { by, now, tokenHash, person, role, days = LIMITS.inviteDays.default, max_uses }) {
  const wrongDays = badDays(days);
  if (wrongDays) return wrongDays;
  if ((person === undefined) === (role === undefined))
    return fail("invalid_argument", "send person, or role for the group link");
  const invite = { by, now, tokenHash, expiresAt: now + /** @type {number} */ (days) * DAY_MS };
  return role === undefined ? invitePerson(db, person, invite) : inviteGroup(db, role, max_uses, invite);
}
/** What both kinds of invitation need. @typedef {{by: Who, now: number, tokenHash: string, expiresAt: number}} NewInvite */
/** The group link: whoever has it joins with this role. The one before it ends.
 *  @param {DB} db @param {unknown} role @param {unknown} maxUses @param {NewInvite} invite */
function inviteGroup(db, role, maxUses, invite) {
  const { by, now, expiresAt } = invite;
  const uses = maxUses ?? GROUP_USES.default;
  if (typeof role !== "string" || !["editor", "member", "viewer"].includes(role))
    return fail("invalid_argument", "role: editor, member or viewer");
  if (!isWhole(uses, GROUP_USES.min, GROUP_USES.max))
    return fail("invalid_argument", `max_uses: ${GROUP_USES.min} to ${GROUP_USES.max}`);
  return db.tx(() => {
    db.run("UPDATE invites SET revoked_at = ? WHERE person_id IS NULL AND revoked_at IS NULL", now);
    const id = saveInvite(db, invite, { role, uses: /** @type {number} */ (uses) });
    logAccess(db, {
      now,
      by,
      action: "new-link",
      person: GROUP,
      changes: { role: [null, role], max_uses: [null, uses] },
    });
    return { id, person: null, expires_at: expiresAt };
  });
}
/** Who the history names for the group link. */
const GROUP = { id: "group", name: "group" };

/** An invitation for one person, once. The one they had ends. @param {DB} db @param {unknown} personId @param {NewInvite} invite */
function invitePerson(db, personId, invite) {
  const { by, now, expiresAt } = invite;
  const person = typeof personId === "string" ? personOf(db, personId) : undefined;
  if (!person) return fail("not_found");
  if (person.role === "assistant")
    return fail("invalid_argument", "an assistant has a connector token, not an invitation");
  return db.tx(() => {
    const isOwners = person.role === "owner" || !!person.owner_until;
    endInvites(db, person.id, now);
    const id = saveInvite(db, invite, { personId: person.id, enroll: isOwners ? 1 : 0, uses: 1 });
    if (person.owner_until)
      db.run("UPDATE people SET owner_until = ? WHERE id = ?", Math.max(now + OWNER_MS, expiresAt), person.id);
    logAccess(db, { now, by, action: "new-link", person });
    return { id, person, expires_at: expiresAt };
  });
}
/** Write an invitation down. personId, or role for the group link. enroll: 1 for an owner's.
 *  @param {DB} db @param {NewInvite} invite @param {{personId?: string | null, role?: string | null, enroll?: number, uses: number}} o
 *  @returns {string} its id */
function saveInvite(db, { now, tokenHash, expiresAt }, { personId = null, role = null, enroll = 0, uses }) {
  const id = crypto.randomUUID();
  db.run(
    `INSERT INTO invites (id, token_hash, person_id, role, enroll, created_at, expires_at, max_uses)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tokenHash,
    personId,
    role,
    enroll,
    now,
    expiresAt,
    uses,
  );
  return id;
}

/** End an invitation that still works. One that was just used lets nobody in any more, and cancelling it would say that
 *  nobody came in. @param {DB} db @param {{by: Who, now: number, id: string}} o @returns {{ok: true} | Failure} */
export function endInvite(db, { by, now, id }) {
  const invite = /** @type {any} */ (
    db.all(
      `SELECT i.person_id, p.name FROM invites i LEFT JOIN people p ON p.id = i.person_id
       WHERE i.id = ? AND i.revoked_at IS NULL AND i.expires_at > ? AND i.uses < i.max_uses`,
      id,
      now,
    )[0]
  );
  if (!invite) return fail("not_found");
  const person = invite.person_id ? { id: invite.person_id, name: invite.name } : GROUP;
  return db.tx(() => {
    db.run("UPDATE invites SET revoked_at = ? WHERE id = ?", now, id);
    logAccess(db, { now, by, action: "end-link", person });
    return { ok: true };
  });
}

/* ---------- owners ---------- */
/** Why this session may create a passkey now, or null: "owner" (it makes them one), "enroll" (it replaces what they had),
 *  "add" (another one). @param {Person} person @param {Session} session @param {number} now */
export function mayCreatePasskey(person, session, now) {
  if (person.role !== "owner") return person.owner_until && person.owner_until > now ? "owner" : null;
  if (session.enroll) return "enroll";
  return isFresh(session, now) ? "add" : null;
}

/** `me.passkey` in GET docs: what the app should ask of this person now.
 *  @param {DB} db @param {Actor} actor @param {number} now @returns {"create" | "confirm" | undefined} */
export function passkeyNeed(db, actor, now) {
  const signedIn = actor.sessionId && sessionOf(db, actor.sessionId);
  if (!signedIn) return undefined;
  const { person, session } = signedIn;
  const why = mayCreatePasskey(person, session, now);
  if (why === "owner" || why === "enroll") return "create";
  return person.role === "owner" && !session.passkey_at ? "confirm" : undefined;
}

/** A session that works, with its person. @param {DB} db @param {string} id @returns {{session: Session, person: Person} | null} */
export function sessionOf(db, id) {
  const session = /** @type {any} */ (db.all("SELECT * FROM sessions WHERE id = ? AND revoked_at IS NULL", id)[0]);
  const person = session && personOf(db, session.person_id);
  return person ? { session, person } : null;
}

/** What a new passkey changes besides being saved (call it in the same transaction). Returns the sessions it ended.
 *  @param {DB} db @param {{person: Person, session: Session, why: "owner" | "enroll" | "add", now: number}} o */
export function passkeyCreated(db, { person, session, why, now }) {
  const log = (action, changes) => logAccess(db, { now, by: person, action, person, changes });
  /** @type {string[]} */
  let sids = [];
  if (why === "owner") db.run("UPDATE people SET role = 'owner', owner_until = NULL WHERE id = ?", person.id);
  if (why === "enroll") sids = endSessions(db, person.id, now, { except: session.id });
  if (why !== "add") endInvites(db, person.id, now);
  db.run("UPDATE sessions SET enroll = 0 WHERE person_id = ?", person.id);
  db.run("UPDATE sessions SET passkey_at = ? WHERE id = ?", now, session.id);
  if (why === "owner") log("role", { role: [person.role, "owner"] });
  else log("passkey", { [why === "enroll" ? "replaced" : "added"]: [null, true] });
  return sids;
}

/** The first person of a new trip: a viewer who becomes its owner by creating a passkey, with an invitation. Called by
 *  POST /api/trips. @param {DB} db @param {{now: number, name: unknown, lang?: unknown, tokenHash: string, days?: number}} o */
export function firstOwner(db, { now, name, lang, tokenHash, days }) {
  const wrongDays = badDays(days);
  if (wrongDays) return wrongDays;
  return db.tx(() => {
    const person = addPerson(db, { by: HOST, now, name, role: "owner", lang });
    if ("error" in person) return person;
    return makeInvite(db, { by: HOST, now, tokenHash, person: person.id, days });
  });
}

/** The host's way to give a trip back to its owner (POST /api/trips/:id/owner-link): the named one, or the first owner,
 *  or who is to be the first. The history shows it.
 *  @param {DB} db @param {{now: number, tokenHash: string, person?: string, days?: number}} o */
export function ownerInvite(db, { now, tokenHash, person: personId, days }) {
  const owners = everyone(db)
    .filter((p) => !p.revoked_at && (p.role === "owner" || p.owner_until))
    .sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
  const owner = personId === undefined ? owners[0] : owners.find((p) => p.id === personId);
  return owner ? makeInvite(db, { by: HOST, now, tokenHash, person: owner.id, days }) : fail("not_found");
}

/* ---------- import ---------- */
const IMPORT = "import_token"; // {hash, person, until}; made, ended and purged by worker/routes/archive.js
/** The owner an import token stands for, or null. @param {DB} db @param {string} hash @param {number} now @returns {Person | null} */
export function importOwner(db, hash, now) {
  const token = JSON.parse(getMeta(db, IMPORT) || "null");
  const person = token && token.hash === hash && token.until > now && personOf(db, token.person);
  return person?.role === "owner" ? person : null;
}
