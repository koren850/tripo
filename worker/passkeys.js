// Proving who you are with a passkey (WebAuthn), apart from sessions: this file knows keys and challenges, not who may do
// what. The same for a trip's owners and for the host (tables `passkeys` and `challenges`; there the person is "host").
// Contract: docs/CONTRACTS.md, "Signing in". The checks themselves (type, challenge, origin, RP ID, user present and
// verified, signature, counter) are done by @simplewebauthn/server, which works in the Workers runtime as it is.
import { verifyAuthenticationResponse, verifyRegistrationResponse } from "@simplewebauthn/server";
import { decodeCredentialPublicKey } from "@simplewebauthn/server/helpers";
import { BRAND } from "../lib/brand.js";
import { LIMITS, TRIP_ID } from "../lib/schema.js";
import { randomText } from "./tokens.js";
/**
 * @typedef {import("../lib/schema.js").DB} DB
 * @typedef {{id: string, person_id: string, handle: string, public_key: ArrayBuffer, alg: number, counter: number, label: string | null, created_at: number, last_used: number | null}} Passkey
 * @typedef {{challenge: string, handle?: string}} Challenge
 */

const ALGS = [-7, -257]; // ES256, RS256
/** Of one owner, or of the host. */
export const MAX_PASSKEYS = 10;
const site = (req) => {
  const { origin, hostname } = new URL(req.url);
  return { origin, rpId: hostname };
};
const toB64url = (text) => btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** @param {DB} db @param {string} personId */
export const passkeysOf = (db, personId) =>
  /** @type {Passkey[]} */ (db.all("SELECT * FROM passkeys WHERE person_id = ? ORDER BY created_at, id", personId));

/** purpose: "confirm", "signin", or "create:<handle>" (the handle the new key is made with, needed when it is saved). */
function newChallenge(db, purpose, sessionId, now) {
  const challenge = randomText(32);
  db.run("DELETE FROM challenges WHERE expires_at < ?", now);
  db.run(
    "INSERT INTO challenges (challenge, purpose, session_id, expires_at) VALUES (?, ?, ?, ?)",
    challenge,
    purpose,
    sessionId,
    now + LIMITS.challengeMs,
  );
  return challenge;
}

/**
 * What navigator.credentials.create() needs, as JSON (PublicKeyCredential.parseCreationOptionsFromJSON).
 * @param {DB} db @param {Request} req
 * prefix: the trip's id, or "host". replace: the new key takes the place of the ones there are (an `enroll` session). Then
 * none is excluded: a device that still has the old one would refuse, and with the same handle it replaces it instead.
 * @param {{prefix: string, person: {id: string, name: string}, sessionId: string, replace: boolean, now: number}} o
 */
export function createOptions(db, req, { prefix, person, sessionId, replace, now }) {
  const have = passkeysOf(db, person.id);
  const handle = have[0]?.handle || `${prefix}~${randomText(16)}`; // the same for all of a person's passkeys
  return {
    challenge: newChallenge(db, `create:${handle}`, sessionId, now),
    rp: { id: site(req).rpId, name: BRAND.name },
    user: { id: toB64url(handle), name: person.name, displayName: person.name },
    pubKeyCredParams: ALGS.map((alg) => ({ type: "public-key", alg })),
    timeout: LIMITS.challengeMs,
    attestation: "none",
    authenticatorSelection: { residentKey: "required", requireResidentKey: true, userVerification: "required" },
    excludeCredentials: replace ? [] : have.map((p) => ({ type: "public-key", id: p.id })),
  };
}

/**
 * What navigator.credentials.get() needs, as JSON. personId: only this person's keys ("confirm"). Without it any passkey
 * of this site is offered ("signin", which the Registry keeps: no session yet).
 * @param {DB} db @param {Request} req @param {{personId?: string, sessionId?: string, now: number}} o
 */
export function getOptions(db, req, { personId, sessionId, now }) {
  return {
    challenge: newChallenge(db, sessionId ? "confirm" : "signin", sessionId ?? null, now),
    rpId: site(req).rpId,
    timeout: LIMITS.challengeMs,
    userVerification: "required",
    allowCredentials: personId ? passkeysOf(db, personId).map((p) => ({ type: "public-key", id: p.id })) : [],
  };
}

/**
 * The challenge an answer was made for, used up by reading it, whether or not the answer turns out right. null: unknown,
 * used, expired, for something else, or another session's.
 * @param {DB} db @param {any} response @param {{purpose: "create" | "confirm" | "signin", sessionId?: string, now: number}} o
 * @returns {Challenge | null}
 */
export function takeChallenge(db, response, { purpose, sessionId, now }) {
  let challenge;
  try {
    challenge = JSON.parse(atob(response.response.clientDataJSON.replace(/-/g, "+").replace(/_/g, "/"))).challenge;
  } catch {
    return null;
  }
  if (typeof challenge !== "string") return null;
  const row = /** @type {any} */ (db.all("DELETE FROM challenges WHERE challenge = ? RETURNING *", challenge)[0]);
  if (!row || row.expires_at < now || row.session_id !== (sessionId ?? null)) return null;
  const [kind, handle] = row.purpose.split(/:(.*)/s);
  return kind === purpose ? { challenge, handle } : null;
}

/** Check a new passkey. null: refused. @param {Request} req @param {any} response @param {Challenge} challenge */
export async function checkCreated(req, response, { challenge, handle }) {
  const { origin, rpId } = site(req);
  try {
    const r = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpId,
      requireUserVerification: true,
      supportedAlgorithmIDs: ALGS,
    });
    if (!r.verified || !handle) return null;
    const { id, publicKey, counter } = r.registrationInfo.credential;
    return { id, handle, publicKey, counter, alg: Number(decodeCredentialPublicKey(publicKey).get(3)) }; // 3: "alg" in a COSE key
  } catch {
    return null;
  }
}

/** Keep a checked passkey. Call it in a transaction with the rights it gives.
 *  @param {DB} db @param {string} personId @param {NonNullable<Awaited<ReturnType<typeof checkCreated>>>} key @param {{label?: string | null, now: number}} o */
export function savePasskey(db, personId, key, { label = null, now }) {
  db.run(
    "INSERT INTO passkeys (id, person_id, handle, public_key, alg, counter, label, created_at, last_used) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    key.id,
    personId,
    key.handle,
    key.publicKey,
    key.alg,
    key.counter,
    label,
    now,
    now,
  );
}

/**
 * Check an answer to getOptions, whose challenge takeChallenge gave. Returns the passkey it was made with, or null. A wait
 * lies between reading the key and the end of the check, so the key is read again and its counter saved at once.
 * @param {DB} db @param {Request} req @param {any} response @param {Challenge} challenge @param {number} now
 * @returns {Promise<Passkey | null>}
 */
export async function checkAnswer(db, req, response, { challenge }, now) {
  const { origin, rpId } = site(req);
  const read = () =>
    /** @type {Passkey | undefined} */ (
      typeof response?.id === "string" ? db.all("SELECT * FROM passkeys WHERE id = ?", response.id)[0] : undefined
    );
  const key = read();
  if (!key) return null;
  let counter;
  try {
    const r = await verifyAuthenticationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpId,
      requireUserVerification: true,
      credential: { id: key.id, publicKey: new Uint8Array(key.public_key), counter: key.counter },
    });
    if (!r.verified) return null;
    counter = r.authenticationInfo.newCounter;
  } catch {
    return null;
  }
  const latest = read();
  if (!latest || ((counter || latest.counter) && counter <= latest.counter)) return null;
  db.run("UPDATE passkeys SET counter = ?, last_used = ? WHERE id = ?", counter, now, key.id);
  return latest;
}

/** Whose passkey a sign-in answer says it is: a trip's id, "host", or null. Only an address: the answer is checked there.
 *  @param {any} response */
export function passkeyHome(response) {
  try {
    const [home, rest] = atob(response.response.userHandle.replace(/-/g, "+").replace(/_/g, "/")).split("~");
    return rest && (home === "host" || TRIP_ID.test(home)) ? home : null;
  } catch {
    return null;
  }
}
