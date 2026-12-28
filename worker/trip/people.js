// The people of a trip: roles, names, assistants, and owners with their passkeys. Beside it: sessions.js (their devices),
// invites.js, access-log.js (the history rows). Synchronous, no I/O besides db. The rules are in docs/CONTRACTS.md
// ("Roles", "Signing in"). Every function that changes something returns its result or a Failure, and does it all in one
// transaction or not at all.
import { LIMITS, ROLES, fail, isFresh } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { DAY_MS, isObject } from "../../lib/util.js";
import { HOST, forgetDevices, logAccess } from "./access-log.js";
import { getMeta, setMeta } from "./db.js";
import { endInvites, listInvites } from "./invites.js";
import { endSessions, sessionOf } from "./sessions.js";
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Role} Role
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {import("./access-log.js").Who} Who
 * @typedef {import("./sessions.js").Session} Session
 * @typedef {{id: string, name: string, role: Role, token_hash: string | null, max_devices: number, lang: string, created_at: number, revoked_at: number | null, owner_until: number | null}} Person
 */

export const OWNER_MS = 7 * DAY_MS; // how long someone who is to be an owner has to create the passkey
/** Roles from less to more. An assistant is apart: nobody becomes one or stops being one. */
const RANK = { viewer: 0, member: 1, editor: 2, owner: 3 };

/**
 * A person who is on the trip (not a removed one).
 * @param {DB} db @param {string} id
 * @returns {Person | undefined}
 */
export const personOf = (db, id) =>
  /** @type {any} */ (db.all("SELECT * FROM people WHERE id = ? AND revoked_at IS NULL", id)[0]);
/**
 * The host, looking at this trip without being in it: an owner's rights, and no row among the people, so no list shows
 * them and nothing about people can be done to them. Only sessions have this person (sessionOf in sessions.js).
 * @type {Person}
 */
export const HOST_PERSON = Object.freeze({
  ...HOST,
  role: "owner",
  token_hash: null,
  max_devices: LIMITS.devices.max,
  lang: "en",
  created_at: 0,
  revoked_at: null,
  owner_until: null,
});
/** Whether this is the host, who isn't one of the trip's people. @param {{id: string}} person */
export const isHost = ({ id }) => id === HOST.id;
/**
 * All people, also removed ones and assistants.
 * @param {DB} db
 */
export const everyone = (db) => /** @type {Person[]} */ (db.all("SELECT * FROM people ORDER BY created_at, id"));

/** Whether this assistant came through the site's own connector (worker/mcp/site.js), which has no address in the trip. Its
 *  row is made by site-assistant.js. @param {string} id */
export const isSiteAssistant = (id) => id.startsWith(SITE_ASSISTANT);
/** How the ids of those people begin; other ids are UUIDs. */
export const SITE_ASSISTANT = "site-";

/* ---------- who may ---------- */
/**
 * For what only an owner may do. Call it in the same synchronous stretch as the change (after reading the request): it
 * looks again, so an owner signed out a moment ago can't finish a request that was held open. fresh: also ask for a
 * passkey check of the last few minutes.
 * @param {DB} db @param {Actor} actor @param {number} now
 * @returns {Failure | null}
 */
export function ownerCheck(db, actor, now, { fresh = false } = {}) {
  if (actor.role !== "owner" || !actor.sessionId) return fail("owner_only");
  const signedIn = sessionOf(db, actor.sessionId);
  if (signedIn?.person.role !== "owner" || !signedIn.session.passkey_at) return fail("owner_only");
  return fresh && !isFresh(signedIn.session, now) ? fail("passkey_needed") : null;
}

/**
 * Whether the trip would still have an owner with a passkey without this one.
 * @param {DB} db @param {string} id
 */
const otherOwner = (db, id) =>
  db.all(
    `SELECT 1 FROM people p
     WHERE p.id != ? AND p.role = 'owner' AND p.revoked_at IS NULL
       AND EXISTS (SELECT 1 FROM passkeys k WHERE k.person_id = p.id)
     LIMIT 1`,
    id,
  ).length > 0;
const LAST_OWNER = "a trip needs an owner with a passkey: make someone else an owner first";

/* ---------- names and settings ---------- */
const HOST_LANG = "host_lang"; // meta: the host's language here, who has no row for it
/**
 * The language someone chose, "en" when nothing is known.
 * @param {DB} db @param {string} id
 */
export function langOf(db, id) {
  if (id === HOST.id) return getMeta(db, HOST_LANG) || "en";
  return /** @type {any} */ (db.all("SELECT lang FROM people WHERE id = ?", id)[0])?.lang || "en";
}
/**
 * Note the language someone chose.
 * @param {DB} db @param {string} id @param {string} lang
 */
export function setLang(db, id, lang) {
  if (id === HOST.id) setMeta(db, HOST_LANG, lang);
  else db.run("UPDATE people SET lang = ? WHERE id = ?", lang, id);
}

// \p{M}: combining marks (Hindi, Thai, Vietnamese…). ׳ and ״: the geresh and gershayim of Hebrew. Then emoji.
// \u200c and \u200d: the joiners, which Persian and many Indian names are written with, and which hold some emoji together.
const NAME = new RegExp(
  [
    "^[\\p{L}\\p{M}\\p{N} .&'’\\u05f3\\u05f4\\u200c\\u200d",
    "\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\p{Regional_Indicator}\\ufe0f-]{1,40}$",
  ].join(""),
  "u",
);
/** Joiners that join nothing: nobody sees them, so they don't stay in a name. */
const LOOSE_JOINERS =
  /(?<![\p{L}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])[\u200c\u200d]+|[\u200c\u200d]+(?![\p{L}\p{M}\p{Extended_Pictographic}])/gu;
/** A name as it is compared: two that look the same are the same. */
const asSeen = (name) => name.replace(/[\u200c\u200d\ufe0f]/g, "").toLowerCase();
const RESERVED = ["import", "host", "assistant", "claude"]; // the history uses these for others than people
/**
 * The name to store, or why not.
 * @param {DB} db @param {unknown} name @param {{role?: string, except?: string}} [o]
 * @returns {{name: string} | Failure}
 */
export function checkName(db, name, { role, except } = {}) {
  const checked = tidyName(name, role);
  if ("error" in checked) return checked;
  return isNameTaken(db, checked.name, except) ? fail("exists", "someone here already has this name") : checked;
}
/**
 * A name as it is stored, or why nobody can be called that.
 * @param {unknown} name @param {string} [role]
 * @returns {{name: string} | Failure}
 */
export function tidyName(name, role) {
  const tidy =
    typeof name === "string" ? name.normalize("NFC").replace(LOOSE_JOINERS, "").trim().replace(/ +/g, " ") : "";
  if (!NAME.test(tidy) || !/[\p{L}\p{N}]/u.test(tidy))
    return fail("invalid_field", "name: 1 to 40 letters, numbers, emoji, spaces or . & ' -");
  if (role !== "assistant" && RESERVED.includes(asSeen(tidy))) return fail("invalid_field", "name: choose another one");
  return { name: tidy };
}
/**
 * Whether someone on the trip has this name.
 * @param {DB} db @param {string} name @param {string} [except] not this person
 */
const isNameTaken = (db, name, except) =>
  everyone(db).some((p) => !p.revoked_at && p.id !== except && asSeen(p.name) === asSeen(name));

/** What is wrong with these settings of a person, or null. */
function badSettings(lang, maxDevices) {
  const { min, max } = LIMITS.devices;
  if (!isLangCode(lang)) return fail("invalid_argument", "lang: a language code");
  return isWhole(maxDevices, min, max) ? null : fail("invalid_argument", `max_devices: ${min} to ${max}`);
}
/**
 * Whether it is a whole number from min to max.
 * @param {unknown} value @param {number} min @param {number} max
 */
export const isWhole = (value, min, max) =>
  Number.isInteger(value) && /** @type {number} */ (value) >= min && /** @type {number} */ (value) <= max;

/* ---------- people ---------- */
/** What anyone on the trip may know of someone. */
const publicPerson = ({ id, name, role, lang }) => ({ id, name, role, lang });
/**
 * Everyone, for an owner: with devices, the waiting invitation and passkeys, and removed people. Others see names and
 * roles of the people who are here.
 * @param {DB} db @param {boolean} forOwner @param {number} now
 */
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
    ...(isSiteAssistant(p.id) ? { site: true } : {}), // comes through the site's connector
    invite: invites.find((i) => i.person_id === p.id) || null,
    devices: sessions.filter((s) => s.person_id === p.id).map(({ person_id, ...s }) => s),
  }));
}

/**
 * Add someone. role "owner": a viewer who becomes an owner by creating a passkey. tokenHash: an assistant's. id: one that is
 * known already.
 * @param {DB} db @param {{by: Who, now: number, name: unknown, role: unknown, lang?: unknown, maxDevices?: unknown, tokenHash?: string, action?: string, id?: string}} o
 * @returns {Person | Failure}
 */
export function addPerson(
  db,
  {
    by,
    now,
    name,
    role,
    lang = "en",
    maxDevices = LIMITS.devices.default,
    tokenHash,
    action = "invite",
    id = crypto.randomUUID(),
  },
) {
  if (typeof role !== "string" || !ROLES.includes(/** @type {Role} */ (role)))
    return fail("invalid_argument", `role: one of ${ROLES.join(", ")}`);
  const wrong = badSettings(lang, maxDevices);
  if (wrong) return wrong;
  const checked = checkName(db, name, { role });
  if ("error" in checked) return checked;
  const isOwner = role === "owner";
  return db.tx(() => {
    db.run(
      `INSERT INTO people (id, name, role, token_hash, max_devices, lang, created_at, owner_until)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      checked.name,
      isOwner ? "viewer" : role,
      tokenHash ?? null,
      /** @type {number} */ (maxDevices),
      /** @type {string} */ (lang),
      now,
      isOwner ? now + OWNER_MS : null,
    );
    const person = { id, name: checked.name };
    logAccess(db, {
      now,
      by: by.id ? by : person, // someone who joins by the group link does it themselves
      action,
      person,
      changes: { role: [null, role] },
    });
    return /** @type {Person} */ (personOf(db, id));
  });
}

/**
 * Whether a change of someone's access needs the passkey again.
 * @param {DB} db @param {string} id @param {any} patch
 */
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
  const checked = patch.name === undefined ? person : checkName(db, patch.name, { role: person.role, except: id });
  if ("error" in checked) return checked;
  const { name } = checked;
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

/**
 * Why this person can't get this role, or null.
 * @param {DB} db @param {Person} person @param {string} role
 */
function badRoleChange(db, person, role) {
  if (role === person.role) return null;
  if (person.role === "assistant" || !Object.hasOwn(RANK, role))
    return fail("invalid_argument", "role: one of owner, editor, member, viewer");
  return person.role === "owner" && !otherOwner(db, person.id) ? fail("invalid_argument", LAST_OWNER) : null;
}
/**
 * The same role again means: no longer to be an owner.
 * @param {DB} db @param {Person} person as they were
 * @param {string} role @param {number} now
 * @param {(action: string, changes: Record<string, [unknown, unknown]>) => void} log
 */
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

/**
 * Bring back someone who was removed. They need a new invitation (an assistant: a new token).
 * @param {DB} db @param {{by: Who, now: number, id: string}} o
 * @returns {{ok: true} | Failure}
 */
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

/* ---------- assistants ---------- */
/**
 * A new connector token for an assistant; the old one stops working. One that comes through the site's connector gets no
 * token here: it is let in again (after signing everyone out, or when it was removed and came back).
 * @param {DB} db @param {{by: Who, now: number, id: string, tokenHash: string}} o
 * @returns {{ok: true} | Failure}
 */
export function renewAssistant(db, { by, now, id, tokenHash }) {
  const person = personOf(db, id);
  if (!person) return fail("not_found");
  if (person.role !== "assistant") return fail("invalid_argument", "not an assistant");
  return db.tx(() => {
    db.run("UPDATE people SET token_hash = ? WHERE id = ?", isSiteAssistant(id) ? id : tokenHash, id);
    setAssistantLastUsed(db, id, null);
    logAccess(db, { now, by, action: "new-link", person });
    return { ok: true };
  });
}

const USED = "used:"; // + an assistant's id: when its address was used last
/**
 * When an assistant's address was used last, or null: never since it was made.
 * @param {DB} db @param {string} id
 */
export const assistantLastUsed = (db, id) => Number(getMeta(db, `${USED}${id}`)) || null;
/** @param {DB} db @param {string} id @param {number | null} at null: forget it */
export const setAssistantLastUsed = (db, id, at) => setMeta(db, `${USED}${id}`, at);

/* ---------- owners ---------- */
/**
 * Why this session may create a passkey now, or null: "owner" (it makes them one), "enroll" (it replaces what they
 * had), "add" (another one).
 * @param {Person} person @param {Session} session @param {number} now
 */
export function whyCreatePasskey(person, session, now) {
  if (person.role !== "owner") return person.owner_until && person.owner_until > now ? "owner" : null;
  if (session.enroll) return "enroll";
  return isFresh(session, now) ? "add" : null;
}

/**
 * `me.passkey` in GET docs: what the app should ask of this person now.
 * @param {DB} db @param {Actor} actor @param {number} now
 * @returns {"create" | "confirm" | undefined}
 */
export function passkeyNeed(db, actor, now) {
  const signedIn = actor.sessionId && sessionOf(db, actor.sessionId);
  if (!signedIn) return undefined;
  const { person, session } = signedIn;
  const why = whyCreatePasskey(person, session, now);
  if (why === "owner" || why === "enroll") return "create";
  return person.role === "owner" && !session.passkey_at ? "confirm" : undefined;
}

/**
 * What a new passkey changes besides being saved (call it in the same transaction). Returns the sessions it ended.
 * @param {DB} db @param {{person: Person, session: Session, why: "owner" | "enroll" | "add", now: number}} o
 */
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

/* ---------- import ---------- */
export const IMPORT = "import_token"; // {hash, person, until}; made and ended by worker/routes/import.js, purged by archive.js beside it
/**
 * The owner an import token stands for, or null.
 * @param {DB} db @param {string} hash @param {number} now
 * @returns {Person | null}
 */
export function importOwner(db, hash, now) {
  const token = JSON.parse(getMeta(db, IMPORT) || "null");
  const person = token && token.hash === hash && token.until > now && personOf(db, token.person);
  return person?.role === "owner" ? person : null;
}
