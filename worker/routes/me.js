// Your own language and devices, for anyone signed in on a device.
//   POST   me {lang}   on all your devices
//   DELETE me          sign out this device
//   POST   me/code     → {code, expires_at}: an "add this phone" code, once and for 10 minutes. It signs in as you, but
//                      an owner still confirms with the passkey there. It ends when this device is signed out. The
//                      Registry keeps its hash (ctx.saveCode), the trip which session made it (keepCode).
import { CODE, fail } from "../../lib/schema.js";
import { isLangCode } from "../../lib/shared.js";
import { signOutCookie } from "../auth.js";
import { newCode, sha256 } from "../tokens.js";
import { endSessions, keepCode, sessionOf } from "../trip/people.js";
import { callerNow } from "./doc.js";
import { answer, readBody } from "./people.js";

/** @typedef {import("../../lib/schema.js").Ctx & {saveCode: (c: {hash: string, tripId: string, personId: string, expiresAt: number}) => Promise<void>}} MeCtx */

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "POST me": async (req, ctx) => {
    const lang = (await readBody(req))?.lang;
    const { actor, error: gone } = callerNow(ctx);
    const { db, broadcast } = ctx;
    if (gone) return gone;
    if (!actor.sessionId) return answer(fail("forbidden"));
    if (!isLangCode(lang)) return answer(fail("invalid_argument", "lang: a language code"));
    db.run("UPDATE people SET lang = ? WHERE id = ?", lang, actor.id);
    broadcast({ type: "people" }, (c) => c.people);
    return answer({ ok: true });
  },
  "DELETE me": (req, { db, actor, params, broadcast, now }) => {
    if (!actor.sessionId) return answer(fail("forbidden"));
    const sids = endSessions(db, actor.id, now, { sessionId: actor.sessionId });
    broadcast({ type: "kick", sids });
    broadcast({ type: "people" }, (c) => c.people);
    const res = answer({ ok: true });
    res.headers.append("Set-Cookie", signOutCookie(params.tripId));
    return res;
  },
  "POST me/code": async (req, ctx) => {
    const { db, actor, params, now, saveCode } = /** @type {MeCtx} */ (ctx);
    const code = newCode();
    const hash = await sha256(code);
    if (!actor.sessionId || !sessionOf(db, actor.sessionId)) return answer(fail("forbidden"));
    const expiresAt = now + CODE.ttlMs;
    await saveCode({ hash, tripId: params.tripId, personId: actor.id, expiresAt }); // first: it ends their earlier code, which must not go with the new session
    keepCode(db, { personId: actor.id, sessionId: actor.sessionId, expiresAt });
    return answer({ code, expires_at: expiresAt });
  },
};
