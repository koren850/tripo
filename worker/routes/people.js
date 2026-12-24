// The trip's people, for its owners. Others see names and roles. Bodies and rules: worker/trip/people.js.
//   GET    people                                      everyone; for an owner with devices, invitations, passkeys, removed people
//   POST   people {name, role, lang?, max_devices?, days?}   add someone → {person, join, expires_at}, an assistant → {person, token}
//   PATCH  people/:id {name?, role?, lang?, max_devices?}
//   DELETE people/:id · POST people/:id/restore
//   POST   people/:id/signout {device?}                one device, or all of them (never the one asking)
//   POST   people/:id/token                            an assistant's new connector token
// join and token are shown once: only their hashes are kept.
import { fail } from "../../lib/schema.js";
import { newToken } from "../tokens.js";
import {
  addPerson,
  badDays,
  changeIsGuarded,
  changePerson,
  listPeople,
  makeInvite,
  ownerCheck,
  personOf,
  removePerson,
  renewAssistant,
  restorePerson,
  signOutPerson,
} from "../trip/people.js";
/** @typedef {import("../../lib/schema.js").Ctx} Ctx @typedef {import("../../lib/schema.js").Failure} Failure */

const HEADERS = { "Cache-Control": "no-store" };
/** The answer for a result or a Failure. @param {object | Failure} r */
export function answer(r) {
  if (!("error" in r)) return Response.json(r, { headers: HEADERS });
  const { status, ...body } = /** @type {Failure} */ (r);
  return Response.json(body, { status, headers: HEADERS });
}
/** The request's JSON object; {} when it has none. null: not an object. @param {Request} req @returns {Promise<any>} */
export async function readBody(req) {
  const text = await req.text();
  if (!text) return {};
  if (text.length > 10_000) return null;
  try {
    const b = JSON.parse(text);
    return b && typeof b === "object" && !Array.isArray(b) ? b : null;
  } catch {
    return null;
  }
}
/** The address of an invitation. */
export const joinUrl = (req, token) => `${new URL(req.url).origin}/join/${token}`;

/** An owner's change: read the body, check the owner (fresh: with a recent passkey check), change, tell the others.
 *  @param {{fresh?: boolean | ((ctx: Ctx, body: any) => boolean), change: (ctx: Ctx, o: {body: any, token: string, hash: string, req: Request}) => any}} o
 *  @returns {import("../../lib/schema.js").Handler} */
export const ownerRoute =
  ({ fresh = false, change }) =>
  async (req, ctx) => {
    const body = await readBody(req);
    const { token, hash } = await newToken(ctx.params.tripId);
    if (!body) return answer(fail("invalid_argument", "send an object"));
    const no = ownerCheck(ctx.db, ctx.actor, ctx.now, {
      fresh: typeof fresh === "function" ? fresh(ctx, body) : fresh,
    });
    if (no) return answer(no);
    const r = change(ctx, { body, token, hash, req });
    if ("error" in r) return answer(r);
    const { sids, ...out } = r;
    if (sids?.length) ctx.broadcast({ type: "kick", sids });
    const about = ctx.params.id ?? body.person;
    ctx.broadcast({ type: "people" }, (c) => c.people || c.personId === about); // also whoever it is about: what they may do may be another thing now
    return answer(out);
  };
const what = (ctx) => ({ by: ctx.actor, now: ctx.now, id: ctx.params.id });

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "GET people": (req, { db, actor, now }) => answer(listPeople(db, actor.role === "owner", now)),
  "POST people": ownerRoute({
    fresh: (ctx, b) => b.role === "owner" || b.role === "assistant",
    change: ({ db, actor: by, now }, { body: b, token, hash, req }) =>
      db.tx(() => {
        const assistant = b.role === "assistant";
        const bad = assistant ? null : badDays(b.days); // before anyone is added
        if (bad) return bad;
        const p = addPerson(db, {
          by,
          now,
          name: b.name,
          role: b.role,
          lang: b.lang,
          maxDevices: b.max_devices,
          tokenHash: assistant ? hash : undefined,
        });
        if ("error" in p) return p;
        const person = {
          id: p.id,
          name: p.name,
          role: p.role,
          lang: p.lang,
          max_devices: p.max_devices,
          owner_until: p.owner_until,
        };
        if (assistant) return { person, token };
        const i = makeInvite(db, { by, now, tokenHash: hash, person: p.id, days: b.days });
        return "error" in i ? i : { person, join: joinUrl(req, token), expires_at: i.expires_at };
      }),
  }),
  "PATCH people/:id": ownerRoute({
    fresh: ({ db, params }, body) => changeIsGuarded(db, params.id, body),
    change: (ctx, { body: patch }) => changePerson(ctx.db, { ...what(ctx), patch }),
  }),
  "DELETE people/:id": ownerRoute({ fresh: true, change: (ctx) => removePerson(ctx.db, what(ctx)) }),
  "POST people/:id/restore": ownerRoute({ change: (ctx) => restorePerson(ctx.db, what(ctx)) }),
  "POST people/:id/signout": ownerRoute({
    change: (ctx, { body }) =>
      signOutPerson(ctx.db, { ...what(ctx), device: body.device, except: ctx.actor.sessionId }),
  }),
  "POST people/:id/token": ownerRoute({
    fresh: true,
    change: (ctx, { token, hash }) => {
      const r = renewAssistant(ctx.db, { ...what(ctx), tokenHash: hash });
      return "error" in r ? r : { person: { id: ctx.params.id, name: personOf(ctx.db, ctx.params.id)?.name }, token };
    },
  }),
};
