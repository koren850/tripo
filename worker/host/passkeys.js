// The host's passkeys, and what this device's session is good for. The same as an owner's in a trip
// (worker/routes/passkeys.js); the checks themselves are in worker/passkeys.js.
import { HOST_COOKIE, fail, isFresh } from "../../lib/schema.js";
import { answer, refuse } from "../http.js";
import {
  MAX_PASSKEYS,
  checkAnswer,
  checkCreated,
  createOptions,
  getOptions,
  passkeysOf,
  savePasskey,
  takeChallenge,
} from "../passkeys.js";
import { clearCookie, sha256 } from "../tokens.js";
import { endAssistants } from "./assistants.js";
import { answerWithCookie } from "./sessions.js";
import { MIN_SECRET } from "./page.js";
import { endVisits } from "./visits.js";
/** @typedef {import("./handle.js").HostCtx} HostCtx @typedef {import("./handle.js").HostRoutes} HostRoutes @typedef {import("./sessions.js").HostSession} HostSession */

/** The one account of the host: person_id in the Registry's tables, and the name a phone shows beside the passkey. */
export const HOST_ACCOUNT = { id: "host", name: "Admin" };
const REFUSED = "the passkey was not accepted: try again";

/**
 * Why this session may create a passkey, or null: "enroll" (from the setup secret: it replaces the older ones) or
 * "add".
 * @param {HostSession | null} session @param {number} now
 */
function whyCreatePasskey(session, now) {
  if (session?.enroll) return "enroll";
  return isFresh(session, now) ? "add" : null;
}
/**
 * What the page should ask of this session now.
 * @param {HostSession} session
 */
function passkeyNeed({ enroll, passkey_at }) {
  if (enroll) return "create";
  return passkey_at ? undefined : "confirm";
}

/**
 * Whether this site waits for its first passkey: it has a setup secret, and nobody runs it yet.
 * @param {import("../registry.js").Registry} registry
 */
export const isUnclaimed = ({ db, vars }) =>
  (vars.SETUP_SECRET || "").length >= MIN_SECRET && !passkeysOf(db, HOST_ACCOUNT.id).length;

/** For any host session, also one that has only used the setup secret. @type {HostRoutes} */
export const sessionRoutes = {
  "GET api/host": (_req, { db, now, currentSession }) => {
    const session = currentSession();
    const passkey = passkeyNeed(session);
    return answer({
      ...(passkey
        ? { passkey }
        : { log: db.all("SELECT id, at, action, detail, trip_id FROM log ORDER BY id DESC LIMIT 50") }),
      fresh: isFresh(session, now),
    });
  },
  "DELETE api/host": (_req, { registry, db, currentSession }) => {
    db.run("DELETE FROM sessions WHERE id = ?", currentSession().id);
    endVisits(registry);
    return answerWithCookie({ ok: true }, clearCookie(HOST_COOKIE));
  },
  "POST api/host/passkeys/options": (req, { db, now, currentSession, body: { purpose } }) => {
    const session = currentSession();
    const sessionId = session.id;
    if (purpose === "confirm") return answer(getOptions(db, req, { personId: HOST_ACCOUNT.id, sessionId, now }));
    if (purpose !== "create") return refuse("invalid_argument", "purpose: create or confirm");
    const why = whyCreatePasskey(session, now);
    if (!why) return refuse("passkey_needed");
    return answer(
      createOptions(db, req, {
        prefix: HOST_ACCOUNT.id,
        person: HOST_ACCOUNT,
        sessionId,
        replace: why === "enroll",
        now,
      }),
    );
  },
  "POST api/host/passkeys": async (req, ctx) => {
    const { db, now, currentSession } = ctx;
    const { response, label } = ctx.body;
    // Before the challenge is used up: after "passkey_needed" the app asks for the passkey and sends the same answer again.
    if (!whyCreatePasskey(currentSession(), now)) return refuse("passkey_needed");
    const challenge = takeChallenge(db, response, { purpose: "create", sessionId: currentSession().id, now });
    const key = challenge && (await checkCreated(req, response, challenge));
    if (!key) return refuse("invalid_argument", REFUSED);
    const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 60) : null;
    const secretHash = await sha256(ctx.registry.vars.SETUP_SECRET || "");
    return answer(db.tx(() => saveHostPasskey(ctx, key, name, secretHash)));
  },
  "POST api/host/passkeys/confirm": async (req, { db, now, currentSession, body: { response } }) => {
    const challenge = takeChallenge(db, response, { purpose: "confirm", sessionId: currentSession().id, now });
    const key = challenge && (await checkAnswer(db, req, response, challenge, now));
    const session = currentSession();
    if (!key || !session) return refuse("forbidden", REFUSED);
    db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, session.id);
    return answer({ ok: true });
  },
};
/**
 * Checking the new passkey took a moment, so whether this session may do it is looked at again, together with the
 * change. Call it in a transaction.
 * @param {HostCtx} ctx @param {any} key what checkCreated() returned @param {string | null} label
 * @param {string} secretHash of the setup secret, which is used up by the passkey it makes
 */
function saveHostPasskey({ registry, db, now, currentSession }, key, label, secretHash) {
  const session = currentSession();
  const why = whyCreatePasskey(session, now);
  const existing = passkeysOf(db, HOST_ACCOUNT.id);
  if (!why) return fail("passkey_needed");
  if (existing.some((passkey) => passkey.id === key.id)) return fail("exists");
  if (why === "add" && existing.length >= MAX_PASSKEYS)
    return fail("invalid_argument", `at most ${MAX_PASSKEYS} passkeys`);
  if (why === "enroll") {
    // the setup secret: whoever had access before has none now
    db.run("DELETE FROM passkeys");
    db.run("DELETE FROM sessions WHERE id != ?", session.id);
    db.run("INSERT OR REPLACE INTO meta (k, v) VALUES ('setup_used', ?)", secretHash);
    endVisits(registry);
    endAssistants(registry);
  }
  savePasskey(db, HOST_ACCOUNT.id, key, { label, now });
  db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, session.id);
  if (why === "enroll") registry.log(now, "host passkey created with the setup secret", `replaced ${existing.length}`);
  else registry.log(now, "host passkey added", label);
  return { ok: true, id: key.id };
}

/** For the host, with a checked passkey. @type {HostRoutes} */
export const routes = {
  "GET api/host/passkeys": (_req, { db }) =>
    answer({
      passkeys: passkeysOf(db, HOST_ACCOUNT.id).map(({ id, label, created_at, last_used }) => ({
        id,
        label,
        created_at,
        last_used,
      })),
    }),
};
/** Asks for the passkey again. @type {HostRoutes} */
export const freshRoutes = {
  // Whoever has the device of that passkey may be signed in there still: every other device of the host is signed out too.
  "DELETE api/host/passkeys/:id": (_req, { registry, db, now, params, currentSession }) => {
    const existing = passkeysOf(db, HOST_ACCOUNT.id);
    if (!existing.some((key) => key.id === params.id)) return refuse("not_found");
    if (existing.length < 2) return refuse("invalid_argument", "the last passkey can't be removed");
    db.tx(() => {
      db.run("DELETE FROM passkeys WHERE id = ?", params.id);
      db.run("DELETE FROM sessions WHERE id != ?", currentSession().id);
      registry.log(now, "host passkey removed");
    });
    endVisits(registry);
    return answer({ ok: true });
  },
};
