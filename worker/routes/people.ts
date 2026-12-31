// The trip's people, for its owners. Others see names and roles. Bodies and rules: worker/trip/people.ts.
//   GET    people                                      everyone; for an owner with devices, invitations, passkeys, removed people
//   POST   people {name, role, lang?, max_devices?, days?}   add someone → {person, join, expires_at}, an assistant → {person, token}
//   PATCH  people/:id {name?, role?, lang?, max_devices?}
//   DELETE people/:id · POST people/:id/restore
//   POST   people/:id/signout {device?}                one device, or all of them (never the one asking)
//   POST   people/:id/token                            an assistant's new connector token (none for the site's: let in again)
// join and token are shown once: only their hashes are kept.
import type { Ctx, Routes } from "../../lib/schema.ts";
import { answer, joinUrl, ownerRoute } from "../http.ts";
import { badDays, makeInvite } from "../trip/invites.ts";
import {
  addPerson,
  changeIsGuarded,
  changePerson,
  isSiteAssistant,
  listPeople,
  personOf,
  removePerson,
  renewAssistant,
  restorePerson,
} from "../trip/people.ts";
import { introduce, signOutPerson } from "../trip/sessions.ts";

/** Who changes whom, and when: what most functions of worker/trip/ take. */
const about = (ctx: Ctx) => ({ by: ctx.actor, now: ctx.now, id: ctx.params.id });

/** Add a person with an invitation, or an assistant with a connector token. */
const add: Parameters<typeof ownerRoute>[0]["change"] = (
  { db, actor: by, now, broadcast },
  { body, token, hash, req },
) => {
  const added = db.tx(() => {
    const isAssistant = body.role === "assistant";
    const wrongDays = isAssistant ? null : badDays(body.days); // before anyone is added
    if (wrongDays) return wrongDays;
    const added = addPerson(db, {
      by,
      now,
      name: body.name,
      role: body.role,
      lang: body.lang,
      maxDevices: body.max_devices,
      tokenHash: isAssistant ? hash : undefined,
    });
    if ("error" in added) return added;
    const { id, name, role, lang, max_devices, owner_until } = added;
    const person = { id, name, role, lang, max_devices, owner_until };
    if (isAssistant) return { person, token };
    const invite = makeInvite(db, { by, now, tokenHash: hash, person: id, days: body.days });
    return "error" in invite ? invite : { person, join: joinUrl(req, token), expires_at: invite.expires_at };
  });
  if ("join" in added) introduce(broadcast, added.person);
  return added;
};

export const routes: Routes = {
  "GET people": (_req: Request, { db, actor, now }: Ctx) => answer(listPeople(db, actor.role === "owner", now)),
  "POST people": ownerRoute({
    fresh: (_ctx, { role }) => role === "owner" || role === "assistant",
    change: add,
  }),
  "PATCH people/:id": ownerRoute({
    fresh: ({ db, params }: Ctx, body) => changeIsGuarded(db, params.id, body),
    change: (ctx, { body: patch }) => changePerson(ctx.db, { ...about(ctx), patch }),
  }),
  "DELETE people/:id": ownerRoute({ fresh: true, change: (ctx) => removePerson(ctx.db, about(ctx)) }),
  "POST people/:id/restore": ownerRoute({ change: (ctx) => restorePerson(ctx.db, about(ctx)) }),
  "POST people/:id/signout": ownerRoute({
    change: (ctx, { body }) =>
      signOutPerson(ctx.db, { ...about(ctx), device: body.device, except: ctx.actor.sessionId }),
  }),
  "POST people/:id/token": ownerRoute({
    fresh: true,
    change: (ctx, { token, hash }) => {
      const { id } = ctx.params;
      const renewed = renewAssistant(ctx.db, { ...about(ctx), tokenHash: hash });
      if ("error" in renewed) return renewed;
      const person = { id, name: personOf(ctx.db, id)?.name };
      return isSiteAssistant(id) ? { person } : { person, token };
    },
  }),
};
