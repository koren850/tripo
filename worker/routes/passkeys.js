// An owner's passkeys, and becoming an owner by making the first one. Responses are PublicKeyCredential.toJSON().
//   POST   passkeys/options {purpose: "create" | "confirm"}   → what navigator.credentials needs, as JSON
//   POST   passkeys {response, label?}                        keep the new passkey
//   POST   passkeys/confirm {response}                        this session has checked the passkey: owner's rights, and "fresh"
//   GET    passkeys · DELETE passkeys/:id                     your own; never the last one
import { fail } from "../../lib/schema.js";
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
import { logAccess, mayCreatePasskey, ownerCheck, passkeyCreated, sessionOf } from "../trip/people.js";
import { answer, readBody } from "./people.js";

/** Answers carry a certificate-free attestation and a signature: far below this. */
const MAX_BODY = 20_000;
async function readAnswer(req) {
  const text = await req.text();
  if (text.length > MAX_BODY) return null;
  try {
    const b = JSON.parse(text);
    return b?.response && typeof b.response === "object" ? b : null;
  } catch {
    return null;
  }
}
const REFUSED = "the passkey was not accepted: try again";
const tell = (ctx, sids = []) => {
  if (sids.length) ctx.broadcast({ type: "kick", sids });
  ctx.broadcast({ type: "people" }, (c) => c.people || c.personId === ctx.actor.id);
}; // their other devices too: those have to show the passkey now
/** The session asking, read now. A connector or import token has none. */
const mine = ({ db, actor }) => (actor.sessionId ? sessionOf(db, actor.sessionId) : null);
/** Why it may not create a passkey: an owner has to confirm first, for anyone else it is not theirs to have. */
const refusal = (at) => fail(at?.person.role === "owner" ? "passkey_needed" : "forbidden");

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "POST passkeys/options": async (req, ctx) => {
    const purpose = (await readBody(req))?.purpose;
    const at = mine(ctx);
    const { db, now, params } = ctx;
    if (!at) return answer(fail("forbidden"));
    const { person, session } = at;
    if (purpose === "confirm")
      return person.role === "owner"
        ? answer(getOptions(db, req, { personId: person.id, sessionId: session.id, now }))
        : answer(fail("forbidden"));
    if (purpose !== "create") return answer(fail("invalid_argument", "purpose: create or confirm"));
    const why = mayCreatePasskey(person, session, now);
    if (!why) return answer(refusal(at));
    return answer(
      createOptions(db, req, { prefix: params.tripId, person, sessionId: session.id, replace: why === "enroll", now }),
    );
  },
  "POST passkeys": async (req, ctx) => {
    const b = await readAnswer(req);
    const { db, now, actor } = ctx;
    const asks = mine(ctx);
    // Before the challenge is used up: after "passkey_needed" the app asks for the passkey and sends the same answer again.
    if (!asks || !mayCreatePasskey(asks.person, asks.session, now)) return answer(refusal(asks));
    const challenge =
      b && actor.sessionId && takeChallenge(db, b.response, { purpose: "create", sessionId: actor.sessionId, now });
    const key = challenge && (await checkCreated(req, b.response, challenge));
    if (!key) return answer(fail("invalid_argument", REFUSED));
    const label = typeof b.label === "string" && b.label.trim() ? b.label.trim().slice(0, 60) : null;
    // The check took a moment, so whether this session may do it is looked at again, together with the change.
    const r = db.tx(() => {
      const at = mine(ctx);
      const why = at && mayCreatePasskey(at.person, at.session, now);
      if (!why) return refusal(at);
      if (why === "add" && passkeysOf(db, at.person.id).length >= MAX_PASSKEYS)
        return fail("invalid_argument", `at most ${MAX_PASSKEYS} passkeys`);
      if (db.all("SELECT 1 FROM passkeys WHERE id = ?", key.id).length) return fail("exists");
      if (why === "enroll") db.run("DELETE FROM passkeys WHERE person_id = ?", at.person.id);
      savePasskey(db, at.person.id, key, { label, now });
      return { sids: passkeyCreated(db, { ...at, why, now }) };
    });
    if ("error" in r) return answer(r);
    tell(ctx, r.sids);
    return answer({ ok: true, id: key.id, role: "owner" });
  },
  "POST passkeys/confirm": async (req, ctx) => {
    const b = await readAnswer(req);
    const { db, now, actor } = ctx;
    const challenge =
      b && actor.sessionId && takeChallenge(db, b.response, { purpose: "confirm", sessionId: actor.sessionId, now });
    const key = challenge && (await checkAnswer(db, req, b.response, challenge, now));
    const at = mine(ctx);
    if (!key || at?.person.role !== "owner" || key.person_id !== at.person.id)
      return answer(fail("forbidden", REFUSED)); // not a 401: the device is still signed in
    db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, at.session.id); // enroll: they still have the passkey, so nothing needs replacing
    return answer({ ok: true, role: "owner" });
  },
  "GET passkeys": (req, { db, actor, now }) =>
    answer(
      ownerCheck(db, actor, now) ||
        passkeysOf(db, actor.id).map(({ id, label, created_at, last_used }) => ({ id, label, created_at, last_used })),
    ),
  "DELETE passkeys/:id": (req, ctx) => {
    const { db, actor, now, params } = ctx;
    const no = ownerCheck(db, actor, now, { fresh: true });
    if (no) return answer(no);
    const have = passkeysOf(db, actor.id);
    if (!have.some((k) => k.id === params.id)) return answer(fail("not_found"));
    if (have.length < 2) return answer(fail("invalid_argument", "an owner's last passkey can't be removed"));
    db.tx(() => {
      db.run("DELETE FROM passkeys WHERE id = ?", params.id);
      logAccess(db, { now, by: actor, action: "passkey", person: actor, changes: { removed: [null, true] } });
    });
    tell(ctx);
    return answer({ ok: true });
  },
};
