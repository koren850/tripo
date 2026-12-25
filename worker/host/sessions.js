// The host's sessions: which device is signed in as whoever runs this site. They are in the Registry, apart from those of
// the trips. A session from the setup secret (`enroll`) can only create a passkey.
import { HOST_COOKIE } from "../../lib/schema.js";
import { DAY_MS } from "../../lib/util.js";
import { answer } from "../http.js";
import { COOKIE_DAYS, TOUCH_MS, randomText, readCookie, setCookie, sha256 } from "../tokens.js";
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("./handle.js").HostCtx} HostCtx
 * @typedef {{id: string, token_hash: string, created_at: number, last_seen: number | null, revoked_at: number | null, passkey_at: number | null, enroll: number}} HostSession
 */

/** How long a session from the setup secret waits for its passkey. A page left open must not make one days later. */
const ENROLL_MS = 15 * 60_000;

/**
 * This device's session, as a function to call each time it is needed: after a wait the session may have ended.
 * @param {DB} db @param {Request} req
 * @returns {Promise<() => HostSession | null>}
 */
export async function sessionReader(db, req) {
  const token = readCookie(req, HOST_COOKIE);
  const hash = token && /^[\w-]{16,100}$/.test(token) ? await sha256(token) : null;
  return () => {
    if (!hash) return null;
    const rows = db.all(
      "SELECT * FROM sessions WHERE token_hash = ? AND revoked_at IS NULL AND (enroll = 0 OR created_at > ?)",
      hash,
      Date.now() - ENROLL_MS,
    );
    return /** @type {HostSession | undefined} */ (rows[0]) || null;
  };
}

/**
 * A new session on this device; the one that was here ends. Returns its cookie.
 * @param {HostCtx} ctx @param {{passkeyAt?: number | null, enroll?: number}} o
 */
export async function openSession({ db, now, currentSession }, { passkeyAt = null, enroll = 0 }) {
  const token = randomText();
  const hash = await sha256(token);
  db.tx(() => {
    const old = currentSession();
    db.run(
      "DELETE FROM sessions WHERE revoked_at IS NOT NULL OR COALESCE(last_seen, created_at) < ?",
      now - COOKIE_DAYS * DAY_MS,
    );
    db.run(
      "INSERT INTO sessions (id, token_hash, created_at, last_seen, passkey_at, enroll) VALUES (?, ?, ?, ?, ?, ?)",
      crypto.randomUUID(),
      hash,
      now,
      now,
      passkeyAt,
      enroll,
    );
    if (old) db.run("DELETE FROM sessions WHERE id = ?", old.id);
  });
  return setCookie(HOST_COOKIE, token);
}

/**
 * The answer to a result, with a cookie.
 * @param {object} result @param {string} cookie
 */
export function answerWithCookie(result, cookie) {
  const res = answer(result);
  res.headers.append("Set-Cookie", cookie);
  return res;
}

/**
 * Now and then, note that the session is in use. Whether its cookie should be sent again, so that it lasts.
 * @param {DB} db @param {HostSession | null} session @param {number} now
 */
export function touch(db, session, now) {
  if (!session || (session.last_seen || 0) > now - TOUCH_MS) return false;
  db.run("UPDATE sessions SET last_seen = ? WHERE id = ?", now, session.id);
  return true;
}
/**
 * Send the cookie again, unless the answer sets or removes it itself.
 * @param {Request} req @param {Response} res
 */
export function renewCookie(req, res) {
  const token = readCookie(req, HOST_COOKIE);
  if (token && !res.headers.has("Set-Cookie")) res.headers.append("Set-Cookie", setCookie(HOST_COOKIE, token));
}
