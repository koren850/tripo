// Who is asking. From a request to a person of this trip: by the session cookie of a device, an assistant's token, or the
// token of an import. Also the two ways in without an invitation: an "add this phone" code, and a passkey alone. (With
// one: join.ts.) Runs inside a trip's object. What keeps a person signed in is the session, never the way they got in;
// proving who you are with a passkey is passkeys.ts. Contract: docs/CONTRACTS.md, "Signing in".
import {
  type Actor,
  type Ctx,
  type DB,
  type Failure,
  LIMITS,
  actingRole,
  cookieName,
  fail,
  parseToken,
} from "../lib/schema.ts";
import { DAY_MS } from "../lib/util.ts";
import { type Challenge, checkAnswer } from "./passkeys.ts";
import { TOUCH_MS, bearerOf, clearCookie, newToken, readCookie, setCookie, sha256, tokenInPath } from "./tokens.ts";
import { assistantLastUsed, importOwner, isHost, personOf, setAssistantLastUsed } from "./trip/people.ts";
import {
  type SignedIn,
  HOST_VISIT_MS,
  announce,
  deviceName,
  devicesOf,
  endSessions,
  isFull,
  leaveVisits,
  logFull,
  openSession,
  sessionOf,
  takeCode,
} from "./trip/sessions.ts";

type Broadcast = Ctx["broadcast"];

/**
 * The person behind a request, or null.
 * - /mcp and /mcp/<token>: an assistant's connector token, which works nowhere else; nothing else works there.
 * - POST /t/<id>/api/import with a Bearer token: the import credential. The actor has `importOnly` and no fresh
 *   passkey.
 * - everything else: this trip's session cookie. `renew` is set now and then: answer with renewCookie().
 * tokenHash: an assistant's, for looking it up again (worker/mcp/common.ts).
 */
export async function authenticate(
  db: DB,
  req: Request,
  { tripId, now }: { tripId: string; now: number },
): Promise<(Actor & { renew?: boolean; importOnly?: boolean; tokenHash?: string }) | null> {
  const { pathname } = new URL(req.url);
  const bearer = bearerOf(req);
  const secretOf = (token: unknown) => {
    const parsed = parseToken(token);
    return parsed?.tripId === tripId ? parsed.secret : null;
  };
  if (/^\/mcp(\/|$)/.test(pathname)) {
    return assistantWith(db, secretOf(bearer || tokenInPath(pathname.split("/")[2])), now);
  }
  if (bearer) {
    const isImport = req.method === "POST" && pathname === `/t/${tripId}/api/import`;
    return isImport ? importerWith(db, secretOf(bearer), now) : null;
  }
  return personOnDevice(db, req, { tripId, now });
}

/** The assistant with this secret. Notes now and then that its address is in use, for the owner's list. */
async function assistantWith(db: DB, secret: string | null, now: number) {
  if (!secret) return null;
  const tokenHash = await sha256(secret);
  const sql = "SELECT id, name FROM people WHERE token_hash = ? AND role = 'assistant' AND revoked_at IS NULL";
  const person = db.all(sql, tokenHash)[0] as any;
  if (!person) return null;
  if ((assistantLastUsed(db, person.id) || 0) <= now - TOUCH_MS) setAssistantLastUsed(db, person.id, now);
  return { id: person.id, name: person.name, role: "assistant" as const, tokenHash };
}

/** The owner that an import token stands for. */
async function importerWith(db: DB, secret: string | null, now: number) {
  const person = secret && importOwner(db, await sha256(secret), now);
  if (!person) return null;
  return {
    id: person.id,
    name: person.name,
    role: "owner" as const,
    passkeyAt: null,
    importOnly: true,
  };
}

/** The person signed in on this device. Notes now and then that it is in use. */
async function personOnDevice(db: DB, req: Request, { tripId, now }: { tripId: string; now: number }) {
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

/* ---------- the session of a device ---------- */
/**
 * This device's session here, if it works. One left unused longer than the trip allows (config.idleDays; 0 or absent:
 * no limit) ends now, and so does the host's after HOST_VISIT_MS.
 */
export async function deviceSession(
  db: DB,
  req: Request,
  { tripId, now }: { tripId: string; now: number },
): Promise<SignedIn | null> {
  const token = parseToken(readCookie(req, cookieName(tripId)));
  if (token?.tripId !== tripId) return null;
  const hash = await sha256(token.secret);
  const row = db.all("SELECT id FROM sessions WHERE token_hash = ? AND revoked_at IS NULL", hash)[0] as any;
  const signedIn = row && sessionOf(db, row.id);
  if (!signedIn) return null;
  const { session, person } = signedIn;
  const idleDays = idleDaysOf(db);
  const isIdle = idleDays > 0 && (session.last_seen ?? session.created_at) < now - idleDays * DAY_MS;
  if (isHost(person) && (isIdle || session.created_at < now - HOST_VISIT_MS)) {
    const { back } = db.tx(() => leaveVisits(db, now, { sessionId: session.id }));
    return back.length ? deviceSession(db, req, { tripId, now }) : null; // (one of the trip's people is signed in again)
  }
  if (isIdle) {
    endSessions(db, person.id, now, { sessionId: session.id });
    return null;
  }
  return signedIn;
}
/** After how many days without use this trip signs a device out. 0: never. */
function idleDaysOf(db: DB) {
  const row = db.all(
    "SELECT json_extract(data, '$.idleDays') days FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0",
  )[0] as any;
  return row?.days ?? LIMITS.idleDays;
}

/** The Set-Cookie that keeps a used device signed in (a cookie lasts a year from its last renewal), or null. */
export function renewCookie(req: Request, tripId: string) {
  const name = cookieName(tripId);
  const token = readCookie(req, name);
  return token && parseToken(token)?.tripId === tripId ? setCookie(name, token) : null;
}
/** The Set-Cookie that signs this device out. */
export const signOutCookie = (tripId: string) => clearCookie(cookieName(tripId));

/* ---------- signing in without an invitation ---------- */
/**
 * Sign in with an "add this phone" code, after the Registry has used it up. The device that made it must still be
 * signed in (so it is never an assistant's). Never brings an owner's rights: an owner confirms with the passkey.
 */
export async function signInWithCode(
  req: Request,
  {
    db,
    tripId,
    personId,
    now,
    broadcast,
  }: { db: DB; tripId: string; personId: string; now: number; broadcast?: Broadcast },
): Promise<{ cookie: string } | Failure> {
  const here = await deviceSession(db, req, { tripId, now });
  const device = deviceName(req.headers.get("User-Agent"));
  const { token, hash } = await newToken(tripId);
  const ended = db.tx(() => {
    const person = takeCode(db, personId, now);
    if (!person) return fail("unauthorized");
    if (isFull(db, person, here)) {
      logFull(db, { person, device, now });
      return fail("forbidden", "signed in on as many devices as allowed: sign one out, or ask an owner");
    }
    return openSession(db, { person, device, hash, here, now });
  });
  if ("error" in ended) return ended;
  announce(broadcast, ended);
  return { cookie: setCookie(cookieName(tripId), token) };
}

/**
 * Sign in with a passkey alone. The Registry kept the challenge and has used it up (takeChallenge); the answer is
 * checked here. An owner is never locked out by the number of devices: the one unused longest is signed out instead.
 * null: refused.
 */
export async function signInWithPasskey(
  req: Request,
  {
    db,
    tripId,
    response,
    challenge,
    now,
    broadcast,
  }: { db: DB; tripId: string; response: any; challenge: Challenge; now: number; broadcast?: Broadcast },
): Promise<{ cookie: string } | null> {
  const here = await deviceSession(db, req, { tripId, now });
  const device = deviceName(req.headers.get("User-Agent"));
  const { token, hash } = await newToken(tripId);
  const key = await checkAnswer(db, req, response, challenge, now);
  if (!key) return null;
  const ended = db.tx(() => {
    const person = personOf(db, key.person_id);
    if (person?.role !== "owner") return null;
    const sids = openSession(db, { person, device, hash, here, now, passkeyAt: now });
    const devices = devicesOf(db, person.id);
    const tooMany = Math.max(0, devices.length - person.max_devices);
    for (const { id } of devices.slice(0, tooMany)) sids.push(...endSessions(db, person.id, now, { sessionId: id }));
    return sids;
  });
  if (!ended) return null;
  announce(broadcast, ended);
  return { cookie: setCookie(cookieName(tripId), token) };
}
