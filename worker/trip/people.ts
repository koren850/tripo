// The people of a trip: roles, names, assistants, and owners with their passkeys. Beside it: sessions.ts (their devices),
// invites.ts, access-log.ts (the history rows). Synchronous, no I/O besides db. The rules are in docs/CONTRACTS.md
// ("Roles", "Signing in"). Every function that changes something returns its result or a Failure, and does it all in one
// transaction or not at all.
import { type Actor, type DB, type Failure, type Role, LIMITS, ROLES, fail, isFresh } from "../../lib/schema.ts";
import { isLangCode } from "../../lib/shared.ts";
import { DAY_MS, isObject } from "../../lib/util.ts";
import { type Who, HOST, forgetDevices, logAccess } from "./access-log.ts";
import { getMeta, setMeta } from "./db.ts";
import { endInvites, listInvites } from "./invites.ts";
import { type Session, endSessions, sessionOf } from "./sessions.ts";

export type Person = {
  id: string;
  name: string;
  role: Role;
  token_hash: string | null;
  max_devices: number;
  lang: string;
  created_at: number;
  revoked_at: number | null;
  owner_until: number | null;
};

export const OWNER_MS = 7 * DAY_MS; // how long someone who is to be an owner has to create the passkey
/** Roles from less to more. An assistant is apart: nobody becomes one or stops being one. */
const RANK: Record<string, number> = { viewer: 0, member: 1, editor: 2, owner: 3 };

/** A person who is on the trip (not a removed one). */
export const personOf = (db: DB, id: string): Person | undefined =>
  db.all("SELECT * FROM people WHERE id = ? AND revoked_at IS NULL", id)[0] as any;
/**
 * The host, looking at this trip without being in it: an owner's rights, and no row among the people, so no list shows
 * them and nothing about people can be done to them. Only sessions have this person (sessionOf in sessions.ts).
 */
export const HOST_PERSON: Person = Object.freeze({
  ...HOST,
  role: "owner",
  token_hash: null,
  max_devices: LIMITS.devices.max,
  lang: "en",
  created_at: 0,
  revoked_at: null,
  owner_until: null,
});
/** Whether this is the host, who isn't one of the trip's people. */
export const isHost = ({ id }: { id: string }) => id === HOST.id;
/** All people, also removed ones and assistants. */
export const everyone = (db: DB) => db.all<Person>("SELECT * FROM people ORDER BY created_at, id") as Person[];

/** Whether this assistant came through the site's own connector (worker/mcp/site.ts), which has no address in the
 *  trip. Its row is made by site-assistant.ts. */
export const isSiteAssistant = (id: string) => id.startsWith(SITE_ASSISTANT);
/** How the ids of those people begin; other ids are UUIDs. */
export const SITE_ASSISTANT = "site-";

/* ---------- who may ---------- */
/**
 * For what only an owner may do. Call it in the same synchronous stretch as the change (after reading the request): it
 * looks again, so an owner signed out a moment ago can't finish a request that was held open. fresh: also ask for a
 * passkey check of the last few minutes.
 */
export function ownerCheck(db: DB, actor: Actor, now: number, { fresh = false } = {}): Failure | null {
  if (actor.role !== "owner" || !actor.sessionId) return fail("owner_only");
  const signedIn = sessionOf(db, actor.sessionId);
  if (signedIn?.person.role !== "owner" || !signedIn.session.passkey_at) return fail("owner_only");
  return fresh && !isFresh(signedIn.session, now) ? fail("passkey_needed") : null;
}

/** Whether the trip would still have an owner with a passkey without this one. */
const otherOwner = (db: DB, id: string) =>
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
/** The language someone chose, "en" when nothing is known. */
export function langOf(db: DB, id: string) {
  if (id === HOST.id) return getMeta(db, HOST_LANG) || "en";
  return (db.all("SELECT lang FROM people WHERE id = ?", id)[0] as any)?.lang || "en";
}
/** Note the language someone chose. */
export function setLang(db: DB, id: string, lang: string) {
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
const asSeen = (name: string) => name.replace(/[\u200c\u200d\ufe0f]/g, "").toLowerCase();
const RESERVED = ["import", "host", "assistant", "claude"]; // the history uses these for others than people
/** The name to store, or why not. */
export function checkName(
  db: DB,
  name: unknown,
  { role, except }: { role?: string; except?: string } = {},
): { name: string } | Failure {
  const checked = tidyName(name, role);
  if ("error" in checked) return checked;
  return isNameTaken(db, checked.name, except) ? fail("exists", "someone here already has this name") : checked;
}
/** A name as it is stored, or why nobody can be called that. */
export function tidyName(name: unknown, role?: string): { name: string } | Failure {
  const tidy =
    typeof name === "string" ? name.normalize("NFC").replace(LOOSE_JOINERS, "").trim().replace(/ +/g, " ") : "";
  if (!NAME.test(tidy) || !/[\p{L}\p{N}]/u.test(tidy))
    return fail("invalid_field", "name: 1 to 40 letters, numbers, emoji, spaces or . & ' -");
  if (role !== "assistant" && RESERVED.includes(asSeen(tidy))) return fail("invalid_field", "name: choose another one");
  return { name: tidy };
}
/**
 * Whether someone on the trip has this name.
 * @param except not this person
 */
const isNameTaken = (db: DB, name: string, except?: string) =>
  everyone(db).some((p) => !p.revoked_at && p.id !== except && asSeen(p.name) === asSeen(name));

/** What is wrong with these settings of a person, or null. */
function badSettings(lang: unknown, maxDevices: unknown) {
  const { min, max } = LIMITS.devices;
  if (!isLangCode(lang)) return fail("invalid_argument", "lang: a language code");
  return isWhole(maxDevices, min, max) ? null : fail("invalid_argument", `max_devices: ${min} to ${max}`);
}
/** Whether it is a whole number from min to max. */
export const isWhole = (value: unknown, min: number, max: number) =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= max;

/* ---------- people ---------- */
/** What anyone on the trip may know of someone. */
const publicPerson = ({ id, name, role, lang }: Person) => ({ id, name, role, lang });
/**
 * Everyone, for an owner: with devices, the waiting invitation and passkeys, and removed people. Others see names and
 * roles of the people who are here.
 */
export function listPeople(db: DB, forOwner: boolean, now: number) {
  const people = everyone(db);
  if (!forOwner) return people.filter((p) => !p.revoked_at && p.role !== "assistant").map(publicPerson);
  const sessions = db.all(
    `SELECT id, person_id, device, created_at, last_seen FROM sessions
       WHERE revoked_at IS NULL ORDER BY COALESCE(last_seen, created_at) DESC`,
  ) as Session[];
  const invites = listInvites(db, now);
  const keys = db.all("SELECT person_id, COUNT(*) n FROM passkeys GROUP BY person_id") as any[];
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
 * Add someone. role "owner": a viewer who becomes an owner by creating a passkey. tokenHash: an assistant's. id: one
 * that is known already.
 */
export function addPerson(
  db: DB,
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
  }: {
    by: Who;
    now: number;
    name: unknown;
    role: unknown;
    lang?: unknown;
    maxDevices?: unknown;
    tokenHash?: string;
    action?: string;
    id?: string;
  },
): Person | Failure {
  if (typeof role !== "string" || !ROLES.includes(role as Role))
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
      maxDevices as number,
      lang as string,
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
    return personOf(db, id) as Person;
  });
}

/** Whether a change of someone's access needs the passkey again. */
export function changeIsGuarded(db: DB, id: string, patch: any) {
  const person = personOf(db, id);
  if (!person || patch?.role === undefined) return false;
  return person.role === "owner" || RANK[patch.role] > RANK[person.role];
}

/**
 * Change someone: name, role, lang, max_devices. A new owner keeps the old role until the passkey is there
 * (becomeOwner).
 */
export function changePerson(
  db: DB,
  { by, now, id, patch }: { by: Who; now: number; id: string; patch: any },
): { ok: true } | Failure {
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
    const log = (action: string, changes?: Record<string, [unknown, unknown]>) =>
      logAccess(db, { now, by, action, person: { id, name }, changes });
    if (name !== person.name) log("rename", { name: [person.name, name] });
    if (maxDevices !== person.max_devices) log("update", { max_devices: [person.max_devices, maxDevices] });
    if (patch.role !== undefined) setRole(db, person, role, now, log);
    db.run("UPDATE people SET name = ?, lang = ?, max_devices = ? WHERE id = ?", name, lang, maxDevices, id);
    return { ok: true };
  });
}
/** What changePerson takes. */
const CHANGEABLE = ["name", "role", "lang", "max_devices"];

/** Why this person can't get this role, or null. */
function badRoleChange(db: DB, person: Person, role: string) {
  if (role === person.role) return null;
  if (person.role === "assistant" || !Object.hasOwn(RANK, role))
    return fail("invalid_argument", "role: one of owner, editor, member, viewer");
  return person.role === "owner" && !otherOwner(db, person.id) ? fail("invalid_argument", LAST_OWNER) : null;
}
/**
 * The same role again means: no longer to be an owner.
 * @param person as they were
 */
function setRole(
  db: DB,
  person: Person,
  role: string,
  now: number,
  log: (action: string, changes: Record<string, [unknown, unknown]>) => void,
) {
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
function dropPasskeys(db: DB, id: string) {
  db.run("DELETE FROM passkeys WHERE person_id = ?", id);
  db.run("UPDATE sessions SET passkey_at = NULL, enroll = 0 WHERE person_id = ?", id);
}

/**
 * Remove someone: every way in ends now, their devices are forgotten, also in the history. What they wrote stays, with
 * their name. An owner who comes back later comes back as an editor.
 */
export function removePerson(
  db: DB,
  { by, now, id }: { by: Who; now: number; id: string },
): { ok: true; sids: string[] } | Failure {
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
    return { ok: true, sids: sessions.map((session) => session.id as string) };
  });
}

/** Bring back someone who was removed. They need a new invitation (an assistant: a new token). */
export function restorePerson(db: DB, { by, now, id }: { by: Who; now: number; id: string }): { ok: true } | Failure {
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
 * A new connector token for an assistant; the old one stops working. One that comes through the site's connector gets
 * no token here: it is let in again (after signing everyone out, or when it was removed and came back).
 */
export function renewAssistant(
  db: DB,
  { by, now, id, tokenHash }: { by: Who; now: number; id: string; tokenHash: string },
): { ok: true } | Failure {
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
/** When an assistant's address was used last, or null: never since it was made. */
export const assistantLastUsed = (db: DB, id: string) => Number(getMeta(db, `${USED}${id}`)) || null;
/** @param at null: forget it */
export const setAssistantLastUsed = (db: DB, id: string, at: number | null) => setMeta(db, `${USED}${id}`, at);

/* ---------- owners ---------- */
/**
 * Why this session may create a passkey now, or null: "owner" (it makes them one), "enroll" (it replaces what they
 * had), "add" (another one).
 */
export function whyCreatePasskey(person: Person, session: Session, now: number) {
  if (person.role !== "owner") return person.owner_until && person.owner_until > now ? "owner" : null;
  if (session.enroll) return "enroll";
  return isFresh(session, now) ? "add" : null;
}

/** `me.passkey` in GET docs: what the app should ask of this person now. */
export function passkeyNeed(db: DB, actor: Actor, now: number): "create" | "confirm" | undefined {
  const signedIn = actor.sessionId && sessionOf(db, actor.sessionId);
  if (!signedIn) return undefined;
  const { person, session } = signedIn;
  const why = whyCreatePasskey(person, session, now);
  if (why === "owner" || why === "enroll") return "create";
  return person.role === "owner" && !session.passkey_at ? "confirm" : undefined;
}

/** What a new passkey changes besides being saved (call it in the same transaction). Returns the sessions it ended. */
export function passkeyCreated(
  db: DB,
  { person, session, why, now }: { person: Person; session: Session; why: "owner" | "enroll" | "add"; now: number },
) {
  const log = (action: string, changes?: Record<string, [unknown, unknown]>) =>
    logAccess(db, { now, by: person, action, person, changes });
  let sids: string[] = [];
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
export const IMPORT = "import_token"; // {hash, person, until}; made and ended by worker/routes/import.ts, purged by archive.ts beside it
/** The owner an import token stands for, or null. */
export function importOwner(db: DB, hash: string, now: number): Person | null {
  const token = JSON.parse(getMeta(db, IMPORT) || "null");
  const person = token && token.hash === hash && token.until > now && personOf(db, token.person);
  return person?.role === "owner" ? person : null;
}
