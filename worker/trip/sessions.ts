// The signed-in devices of a trip's people: finding the session, opening and ending one, how many a person may have, and
// the "add this phone" codes, which end with the session that made them. Synchronous, no I/O besides db. Who is asking,
// from a cookie to a session: worker/auth.ts. The rules: docs/CONTRACTS.md, "Sessions and devices".
import { type Actor, type Ctx, type DB, type Failure, LIMITS, actingRole, fail } from "../../lib/schema.ts";
import { DAY_MS } from "../../lib/util.ts";
import { randomText } from "../tokens.ts";
import { type Who, ACCESS_DAYS, HOST, logAccess } from "./access-log.ts";
import { setMeta } from "./db.ts";
import { type Person, HOST_PERSON, IMPORT, personOf } from "./people.ts";

/** A signed-in device. */
export type Session = {
  id: string;
  token_hash: string;
  person_id: string;
  device: string | null;
  created_at: number;
  last_seen: number | null;
  revoked_at: number | null;
  passkey_at: number | null;
  enroll: number;
};
/** A session, with its person. */
export type SignedIn = { session: Session; person: Person };

/** A session that works, with its person. */
export function sessionOf(db: DB, id: string): SignedIn | null {
  const session = db.all("SELECT * FROM sessions WHERE id = ? AND revoked_at IS NULL", id)[0] as any;
  const person = session && (session.person_id === HOST.id ? HOST_PERSON : personOf(db, session.person_id));
  return person ? { session, person } : null;
}

/* ---------- opening one ---------- */
/** What a User-Agent says, most exact first: an iPad also says "Mac OS X", Edge also says "Chrome". */
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Mac OS X/, "Mac"],
  [/Windows/, "Windows"],
  [/Linux|CrOS/, "Linux"],
];
const BROWSERS: [RegExp, string][] = [
  [/EdgA?\/|EdgiOS\//, "Edge"],
  [/SamsungBrowser/, "Samsung Internet"],
  [/FxiOS|Firefox\//, "Firefox"],
  [/CriOS|Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];
/** What the owner's list calls a device, from its User-Agent: "iPhone · Safari". No address and no place. */
export function deviceName(userAgent?: string | null) {
  const nameIn = (list: [RegExp, string][]) => list.find(([pattern]) => pattern.test(userAgent || ""))?.[1];
  const system = nameIn(SYSTEMS) || "Device";
  const browser = nameIn(BROWSERS);
  return browser ? `${system} · ${browser}` : system;
}

/**
 * Sign this device in as `person`. The session that was here ends, after the new one exists. Call it in a transaction.
 *
 * @param o
 *   here: this device's session until now
 * @returns the sessions that ended
 */
export function openSession(
  db: DB,
  {
    person,
    hash,
    device,
    here,
    now,
    passkeyAt = null,
    enroll = 0,
  }: {
    person: Person;
    hash: string;
    device: string;
    here: SignedIn | null;
    now: number;
    passkeyAt?: number | null;
    enroll?: number;
  },
): string[] {
  insertSession(db, { person, hash, device, now, passkeyAt, enroll });
  logAccess(db, { now, by: person, action: "signin", person, changes: { device: [device, null] } });
  return here ? endSessions(db, here.person.id, now, { sessionId: here.session.id }) : [];
}
/** enroll 1: may create a passkey without having one. It replaces the older ones of this person, and ends their other sessions
 *  (whyCreatePasskey in people.ts, routes/passkeys.ts). */
type NewSession = {
  person: Person;
  hash: string;
  device: string;
  now: number;
  passkeyAt?: number | null;
  enroll?: number;
};
/** Write a new session down. */
function insertSession(db: DB, { person, hash, device, now, passkeyAt = null, enroll = 0 }: NewSession) {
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
}

/* ---------- the host, without being in the trip ---------- */
/** How long the host can look at a trip before the site asks again whether they still are its host. */
export const HOST_VISIT_MS = DAY_MS / 2;
/**
 * The host opens this trip on this device, without joining it: with an owner's rights, for HOST_VISIT_MS. Opened again,
 * the time starts again and the last passkey check is the newer one; the device keeps its session. Not in the trip's
 * history, because it changes nothing; the host's own log has it. What the host changes here stands in the history.
 *
 * manage: also on a device that is signed in as one of the trip's people who isn't an owner here. Their session becomes the
 * visit, and is theirs again when it ends (leaveVisits).
 *
 * @returns "person": this device is in the trip already, and stays that. inPlace: it is one of the trip's people again
 *   afterwards
 */
export function openHostVisit(
  db: DB,
  {
    here,
    hash,
    device,
    now,
    passkeyAt,
    manage = false,
  }: { here: SignedIn | null; hash: string; device: string; now: number; passkeyAt: number; manage?: boolean },
): { as: "person" | "host"; isNew: boolean; inPlace?: boolean } {
  if (!here) {
    insertSession(db, { person: HOST_PERSON, hash, device, now, passkeyAt });
    return { as: "host", isNew: true };
  }
  const { person, session } = here;
  const isVisit = person.id === HOST.id;
  if (!isVisit && (!manage || actingRole(person, session) === "owner")) return { as: "person", isNew: false };
  if (!isVisit) {
    db.run(
      "INSERT INTO challenges (challenge, purpose, session_id, expires_at) VALUES (?, ?, ?, ?)",
      randomText(),
      WAS + person.id,
      session.id,
      now + WAS_MS,
    );
    db.run("UPDATE sessions SET person_id = ? WHERE id = ?", HOST.id, session.id);
  }
  db.run(
    "UPDATE sessions SET passkey_at = ?, created_at = ?, last_seen = ? WHERE id = ?",
    passkeyAt,
    now,
    now,
    session.id,
  );
  return { as: "host", isNew: !isVisit, ...(visitorWas(db, session.id) ? { inPlace: true } : {}) };
}
/** Whose session a visit was before, noted among the challenges: they are cleared away by themselves, and end with a session. */
const WAS = "was:";
/** Who asks, as the app is told. was: whose device it is, while the host manages the trip on it. */
export function meOf(db: DB, { id, name, role, sessionId }: Actor) {
  const was = id === HOST.id && visitorWas(db, sessionId);
  return { id, name, role, ...(was ? { was: was.name } : {}) };
}
/** So long the session waits for its person, if nobody opens the trip after the visit. */
const WAS_MS = 30 * DAY_MS;
/** Who this device is when the host's visit on it ends; undefined: nobody, or not on a visit. */
export function visitorWas(db: DB, sessionId?: string): Person | undefined {
  const note = db.all(
    "SELECT purpose FROM challenges WHERE session_id = ? AND substr(purpose, 1, ?) = ?",
    sessionId ?? "",
    WAS.length,
    WAS,
  )[0] as any;
  return note && personOf(db, note.purpose.slice(WAS.length));
}

/**
 * End the host's visits: one (sessionId), those opened before a time, or all. Where one of the trip's people was signed in
 * before, they are again, as whoever they are by now. ended: the devices that are signed out; back: those that go on.
 */
export function leaveVisits(
  db: DB,
  now: number,
  { sessionId = "", openedBefore = Infinity }: { sessionId?: string; openedBefore?: number } = {},
): { ended: string[]; back: string[] } {
  const visits = db.all(
    "SELECT id, created_at FROM sessions WHERE person_id = ? AND revoked_at IS NULL AND (?2 = '' OR id = ?2)",
    HOST.id,
    sessionId,
  ) as any[];
  const ended: string[] = [];
  const back: string[] = [];
  for (const { id, created_at } of visits) {
    if (created_at >= openedBefore) continue;
    const person = visitorWas(db, id);
    if (person) {
      db.run("UPDATE sessions SET person_id = ?, passkey_at = NULL WHERE id = ?", person.id, id);
      back.push(id);
    } else ended.push(...endSessions(db, HOST.id, now, { sessionId: id }));
    db.run("DELETE FROM challenges WHERE session_id = ? AND substr(purpose, 1, ?) = ?", id, WAS.length, WAS);
  }
  return { ended, back };
}
/** End the host's visits that are over (HOST_VISIT_MS). */
export const endOldHostVisits = (db: DB, now: number) => leaveVisits(db, now, { openedBefore: now - HOST_VISIT_MS });

/**
 * Whether someone was signed in on this trip before. Sessions that ended are kept for some weeks and sign-ins in the
 * history for ACCESS_DAYS, so of someone who was added earlier than that nobody can tell: then it says yes.
 */
export const mayHaveBeenIn = (db: DB, { id, created_at }: Person, now: number) =>
  created_at < now - ACCESS_DAYS * DAY_MS ||
  db.all(
    `SELECT 1 FROM sessions WHERE person_id = ?1
     UNION ALL SELECT 1 FROM activity WHERE doc_id = ?1 AND col = 'people' AND action = 'signin'
     LIMIT 1`,
    id,
  ).length > 0;
/** The sessions of a person, the one unused longest first. (rowid: of two used at the same moment, the newer one
 *  stays.) */
export const devicesOf = (db: DB, personId: string) =>
  db.all(
    `SELECT id FROM sessions WHERE person_id = ? AND revoked_at IS NULL
       ORDER BY COALESCE(last_seen, created_at), rowid`,
    personId,
  ) as { id: string }[];
/** Whether the person can't add this device. One of their own that is being replaced doesn't count. */
export const isFull = (db: DB, person: Person, here: SignedIn | null) =>
  devicesOf(db, person.id).filter((device) => device.id !== here?.session.id).length >= person.max_devices;
/** Note a refused device for the owner, at most every ten minutes. */
export function logFull(db: DB, { person, device, now }: { person: Person; device: string; now: number }) {
  const noted = db.all(
    `SELECT 1 FROM activity
     WHERE doc_id = ? AND col = 'people' AND action = 'blocked' AND at > ? LIMIT 1`,
    person.id,
    now - 600_000,
  );
  if (noted.length) return;
  logAccess(db, { now, by: person, action: "blocked", person, changes: { device: [device, null] } });
}

/* ---------- ending them ---------- */
/**
 * Sign out devices of a person: one (sessionId), or all but one (except). Returns their ids, for closing their sockets.
 */
export function endSessions(
  db: DB,
  personId: string,
  now: number,
  { sessionId = "", except = "" }: { sessionId?: string; except?: string } = {},
): string[] {
  // (all of theirs: also one on which the host is on a visit doesn't become theirs again)
  if (!sessionId && personId !== HOST.id) db.run("DELETE FROM challenges WHERE purpose = ?", WAS + personId);
  const ended = db.all(
    `UPDATE sessions SET revoked_at = ?1, enroll = 0
     WHERE person_id = ?2 AND revoked_at IS NULL AND (?3 = '' OR id = ?3) AND id != ?4
     RETURNING id`,
    now,
    personId,
    sessionId,
    except,
  );
  return ended.map((session) => session.id as string);
}

/** After how many days without use this trip signs a device out (config.idleDays). 0: never. */
export function idleDaysOf(db: DB): number {
  const row = db.all(
    "SELECT json_extract(data, '$.idleDays') days FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0",
  )[0] as any;
  return row?.days ?? LIMITS.idleDays;
}
/** End the sessions of the trip's people that were left unused for longer. Returns their ids, for closing their sockets:
 *  one that stayed open asks for nothing, so nothing else would end it. */
export function endIdleSessions(db: DB, now: number): string[] {
  const days = idleDaysOf(db);
  if (!days) return [];
  const ended = db.all(
    `UPDATE sessions SET revoked_at = ?1, enroll = 0
     WHERE revoked_at IS NULL AND person_id != ?2 AND COALESCE(last_seen, created_at) < ?3
     RETURNING id`,
    now,
    HOST.id,
    now - days * DAY_MS,
  );
  return ended.map((session) => session.id as string);
}

/** An owner signs out one device of someone, or all of them but the owner's own one. */
export function signOutPerson(
  db: DB,
  { by, now, id, device, except }: { by: Who; now: number; id: string; device?: string; except?: string },
): { ok: true; sids: string[] } | Failure {
  const person = personOf(db, id);
  if (!person) return fail("not_found");
  if (device !== undefined && typeof device !== "string") return fail("invalid_argument");
  return db.tx(() => {
    const deviceName = device && nameOfDevice(db, id, device);
    const sids = endSessions(db, id, now, { sessionId: device, except });
    if (device && !sids.length) return fail("not_found");
    const changes: Record<string, [unknown, unknown]> = deviceName ? { device: [deviceName, null] } : {};
    if (sids.length) logAccess(db, { now, by, action: "signout", person, changes });
    return { ok: true, sids };
  });
}
/** What a signed-in device of someone is called. */
function nameOfDevice(db: DB, personId: string, sessionId: string) {
  const sql = "SELECT device FROM sessions WHERE id = ? AND person_id = ? AND revoked_at IS NULL";
  return (db.all(sql, sessionId, personId)[0] as any)?.device;
}

/**
 * Sign everyone out, for when a phone or link may be in the wrong hands: all devices but this one, all invitations, and
 * with assistants: true all connector tokens. Passkeys stay. (The route is admin.ts, which asks for a fresh passkey.)
 */
export function signOutEveryone(
  db: DB,
  { by, now, except = "", assistants = false }: { by: Who; now: number; except?: string; assistants?: boolean },
) {
  return db.tx(() => {
    const ended = db.all(
      "UPDATE sessions SET revoked_at = ?, enroll = 0 WHERE revoked_at IS NULL AND id != ? RETURNING id, person_id",
      now,
      except,
    );
    const sids = ended.map((session) => session.id as string);
    const signedOut = ended.filter((session) => session.person_id !== HOST.id).length; // nobody is told of the host's visit
    db.run("UPDATE invites SET revoked_at = ? WHERE revoked_at IS NULL", now);
    if (assistants) db.run("UPDATE people SET token_hash = NULL WHERE role = 'assistant'");
    setMeta(db, IMPORT, null);
    logAccess(db, {
      now,
      by,
      action: "lockdown",
      person: { id: "all", name: "everyone" },
      changes: { devices: [null, signedOut] },
    });
    return { ok: true, sids, signedOut };
  });
}

/**
 * Tell every open app the name of someone new. Without it each of them asks for all names again when that person first
 * marks something, and all at the same moment.
 */
export const introduce = (broadcast: Ctx["broadcast"] | undefined, { id, name }: { id: string; name: string }) =>
  broadcast?.({ type: "joined", person: { id, name } });

/** Close the sockets of the sessions that ended, and tell the apps that show people. */
export function announce(broadcast: Ctx["broadcast"] | undefined, endedSessions: string[]) {
  if (endedSessions.length) broadcast?.({ type: "kick", sids: endedSessions });
  broadcast?.({ type: "people" }, (client) => client.people);
}

/* ---------- "add this phone" codes ---------- */
/**
 * Note which session made someone's "add this phone" code (one at a time), so that the code ends with it: a phone that
 * was signed out must not bring itself back. The Registry has the code's hash and knows nothing of sessions.
 */
export function keepCode(
  db: DB,
  { personId, sessionId, expiresAt }: { personId: string; sessionId: string; expiresAt: number },
) {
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
/** Use up someone's code: who it signs in, or null when it ended. */
export function takeCode(db: DB, personId: string, now: number): Person | null {
  const code = db.all(
    "DELETE FROM challenges WHERE purpose = ? RETURNING session_id, expires_at",
    `code:${personId}`,
  )[0] as any;
  const madeBy = code && code.expires_at > now ? sessionOf(db, code.session_id) : null;
  return madeBy?.person.id === personId ? madeBy.person : null;
}
