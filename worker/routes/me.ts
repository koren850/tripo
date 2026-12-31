// Your own language and devices, for anyone signed in on a device.
//   POST   me {lang}   on all your devices
//   DELETE me          sign out this device
//   DELETE me/visit    the host, who opened the trip as the admin on a device of one of its people: this device is theirs again
//   POST   me/code     → {code, expires_at}: an "add this phone" code, once and for 10 minutes. It signs in as you, but
//                      an owner still confirms with the passkey there. It ends when this device is signed out. The
//                      Registry keeps its hash (ctx.saveCode), the trip which session made it (keepCode).
import { type Ctx, type Routes, CODE } from "../../lib/schema.ts";
import { isLangCode } from "../../lib/shared.ts";
import { signOutCookie } from "../auth.ts";
import { answer, callerNow, readBody, refuse } from "../http.ts";
import { newCode, sha256 } from "../tokens.ts";
import { isHost, setLang } from "../trip/people.ts";
import { endSessions, keepCode, leaveVisits, sessionOf, visitorWas } from "../trip/sessions.ts";

export const routes: Routes = {
  "POST me": async (req, ctx) => {
    const lang = (await readBody(req))?.lang;
    const { actor, error: signedOut } = callerNow(ctx);
    const { db, broadcast } = ctx;
    if (signedOut) return signedOut;
    if (!actor.sessionId) return refuse("forbidden");
    if (!isLangCode(lang)) return refuse("invalid_argument", "lang: a language code");
    setLang(db, actor.id, lang);
    broadcast({ type: "people" }, (client) => client.people);
    return answer({ ok: true });
  },
  "DELETE me": (_req: Request, { db, actor, params, broadcast, now }: Ctx) => {
    if (!actor.sessionId) return refuse("forbidden");
    const sids = endSessions(db, actor.id, now, { sessionId: actor.sessionId });
    broadcast({ type: "kick", sids });
    broadcast({ type: "people" }, (client) => client.people);
    const res = answer({ ok: true });
    res.headers.append("Set-Cookie", signOutCookie(params.tripId));
    return res;
  },
  "DELETE me/visit": (_req: Request, { db, actor, now, broadcast }: Ctx) => {
    if (!isHost(actor) || !visitorWas(db, actor.sessionId)) return refuse("forbidden");
    db.tx(() => leaveVisits(db, now, { sessionId: actor.sessionId }));
    broadcast({ type: "people" }, (client) => client.people);
    return answer({ ok: true });
  },
  "POST me/code": async (_req: Request, { db, actor, params, now, saveCode }: Ctx) => {
    if (isHost(actor)) return refuse("forbidden"); // another device of the host signs in as the host
    const code = newCode();
    const hash = await sha256(code);
    if (!actor.sessionId || !sessionOf(db, actor.sessionId)) return refuse("forbidden");
    const expiresAt = now + CODE.ttlMs;
    // first: it ends their earlier code, which must not go with the new session
    await saveCode({ hash, tripId: params.tripId, personId: actor.id, expiresAt });
    keepCode(db, { personId: actor.id, sessionId: actor.sessionId, expiresAt });
    return answer({ code, expires_at: expiresAt });
  },
};
