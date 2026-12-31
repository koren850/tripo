// An owner's passkeys, and becoming an owner by making the first one. Responses are PublicKeyCredential.toJSON().
//   POST   passkeys/options {purpose: "create" | "confirm"}   → what navigator.credentials needs, as JSON
//   POST   passkeys {response, label?}                        keep the new passkey
//   POST   passkeys/confirm {response}                        this session has checked the passkey: owner's rights, and "fresh"
//   GET    passkeys · DELETE passkeys/:id                     your own; never the last one. After removing one, your other devices
//                                                             check a passkey again before they have an owner's rights
import { type Ctx, type Routes, fail } from "../../lib/schema.ts";
import { answer, clock, readBody, refuse } from "../http.ts";
import {
  MAX_PASSKEYS,
  checkAnswer,
  checkCreated,
  createOptions,
  getOptions,
  passkeysOf,
  savePasskey,
  takeChallenge,
} from "../passkeys.ts";
import { logAccess } from "../trip/access-log.ts";
import { isHost, ownerCheck, passkeyCreated, whyCreatePasskey } from "../trip/people.ts";
import { type SignedIn, sessionOf } from "../trip/sessions.ts";

/** Answers carry a certificate-free attestation and a signature: far below this. */
const MAX_BODY = 20_000;
/** What the browser made: {response, label?}, or null. */
async function readAnswer(req: Request) {
  const body = await readBody(req, MAX_BODY);
  return body?.response && typeof body.response === "object" ? body : null;
}
const REFUSED = "the passkey was not accepted: try again";
/** Tell the apps that show people, and this person's other devices: those have to show the passkey now. */
function announce(ctx: Ctx, endedSessions: string[] = []) {
  if (endedSessions.length) ctx.broadcast({ type: "kick", sids: endedSessions });
  ctx.broadcast({ type: "people" }, (client) => client.people || client.personId === ctx.actor.id);
}
/** The session asking and its person, read now. A connector or import token has none. Nor has the host who only looks:
 *  their passkeys are those of the site, and one made here would let them in for good. */
const signedInNow = ({ db, actor }: Ctx) => (actor.sessionId && !isHost(actor) ? sessionOf(db, actor.sessionId) : null);
/** Why it may not create a passkey: an owner has to confirm first, for anyone else it is not theirs to have. */
const refusal = (signedIn: SignedIn | null) => fail(signedIn?.person.role === "owner" ? "passkey_needed" : "forbidden");

export const routes: Routes = {
  "POST passkeys/options": async (req, ctx) => {
    const purpose = (await readBody(req))?.purpose;
    const signedIn = signedInNow(ctx);
    const { db, now, params } = ctx;
    if (!signedIn) return refuse("forbidden");
    const { person, session } = signedIn;
    if (purpose === "confirm") {
      if (person.role !== "owner") return refuse("forbidden");
      return answer(getOptions(db, req, { personId: person.id, sessionId: session.id, now }));
    }
    if (purpose !== "create") return refuse("invalid_argument", "purpose: create or confirm");
    const why = whyCreatePasskey(person, session, now);
    if (!why) return answer(refusal(signedIn));
    return answer(
      createOptions(db, req, { prefix: params.tripId, person, sessionId: session.id, replace: why === "enroll", now }),
    );
  },
  "POST passkeys": async (req, ctx) => {
    const time = clock(ctx.now);
    const body = await readAnswer(req);
    const { db, actor, now } = ctx;
    const asking = signedInNow(ctx);
    // Before the challenge is used up: after "passkey_needed" the app asks for the passkey and sends the same answer again.
    if (!asking || !whyCreatePasskey(asking.person, asking.session, time())) return answer(refusal(asking));
    const challenge =
      body &&
      actor.sessionId &&
      takeChallenge(db, body.response, { purpose: "create", sessionId: actor.sessionId, now });
    const key = challenge && (await checkCreated(req, body.response, challenge));
    if (!key) return refuse("invalid_argument", REFUSED);
    const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 60) : null;
    // The check took a moment, so whether this session may do it is looked at again, together with the change.
    const saved = db.tx(() => {
      const signedIn = signedInNow(ctx);
      const why = signedIn && whyCreatePasskey(signedIn.person, signedIn.session, time());
      if (!why) return refusal(signedIn);
      const { person } = signedIn;
      if (why === "add" && passkeysOf(db, person.id).length >= MAX_PASSKEYS)
        return fail("invalid_argument", `at most ${MAX_PASSKEYS} passkeys`);
      if (db.all("SELECT 1 FROM passkeys WHERE id = ?", key.id).length) return fail("exists");
      if (why === "enroll") db.run("DELETE FROM passkeys WHERE person_id = ?", person.id);
      savePasskey(db, person.id, key, { label, now });
      return { sids: passkeyCreated(db, { ...signedIn, why, now }) };
    });
    if ("error" in saved) return answer(saved);
    announce(ctx, saved.sids);
    return answer({ ok: true, id: key.id, role: "owner" });
  },
  "POST passkeys/confirm": async (req, ctx) => {
    const body = await readAnswer(req);
    const { db, now, actor } = ctx;
    const challenge =
      body &&
      actor.sessionId &&
      takeChallenge(db, body.response, { purpose: "confirm", sessionId: actor.sessionId, now });
    const key = challenge && (await checkAnswer(db, req, body.response, challenge, now));
    const signedIn = signedInNow(ctx);
    if (!key || signedIn?.person.role !== "owner" || key.person_id !== signedIn.person.id)
      return refuse("forbidden", REFUSED); // not a 401: the device is still signed in
    // enroll = 0: they still have the passkey, so nothing needs replacing
    db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, signedIn.session.id);
    return answer({ ok: true, role: "owner" });
  },
  "GET passkeys": (_req: Request, { db, actor, now }: Ctx) => {
    const refused = ownerCheck(db, actor, now);
    if (refused) return answer(refused);
    return answer(
      passkeysOf(db, actor.id).map(({ id, label, created_at, last_used }) => ({ id, label, created_at, last_used })),
    );
  },
  "DELETE passkeys/:id": (_req: Request, ctx) => {
    const { db, actor, now, params } = ctx;
    const refused = ownerCheck(db, actor, now, { fresh: true });
    if (refused) return answer(refused);
    const existing = passkeysOf(db, actor.id);
    if (!existing.some((key) => key.id === params.id)) return refuse("not_found");
    if (existing.length < 2) return refuse("invalid_argument", "an owner's last passkey can't be removed");
    db.tx(() => {
      db.run("DELETE FROM passkeys WHERE id = ?", params.id);
      // Whoever has the device of that passkey may be signed in there still: there it can only look from now on.
      db.run("UPDATE sessions SET passkey_at = NULL WHERE person_id = ? AND id != ?", actor.id, actor.sessionId!);
      logAccess(db, { now, by: actor, action: "passkey", person: actor, changes: { removed: [null, true] } });
    });
    announce(ctx);
    return answer({ ok: true });
  },
};
