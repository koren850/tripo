// Invitations, for the trip's owners. A link is shown once, when it is made: only its hash is kept.
//   GET    invites                                those that still work, the group link (person_id null) too
//   POST   invites {person, days?}                for one person, once → {id, join, expires_at}. Their earlier one stops working
//   POST   invites {role, days?, max_uses?}       the group link (editor, member, viewer). The earlier one stops working
//   DELETE invites/:id
import { endInvite, inviteIsGuarded, listInvites, makeInvite, ownerCheck } from "../trip/people.js";
import { answer, joinUrl, ownerRoute } from "./people.js";

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "GET invites": (req, { db, actor, now }) => answer(ownerCheck(db, actor, now) || listInvites(db, now)),
  "POST invites": ownerRoute({
    fresh: ({ db }, { person }) => typeof person === "string" && inviteIsGuarded(db, person),
    change: ({ db, actor: by, now }, { body: { person, role, days, max_uses }, token, hash, req }) => {
      const i = makeInvite(db, { by, now, tokenHash: hash, person, role, days, max_uses });
      return "error" in i ? i : { id: i.id, join: joinUrl(req, token), expires_at: i.expires_at };
    },
  }),
  "DELETE invites/:id": ownerRoute({
    change: ({ db, actor: by, now, params }) => endInvite(db, { by, now, id: params.id }),
  }),
};
