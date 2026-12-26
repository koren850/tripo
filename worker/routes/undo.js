// For the trip's owner: undo everything that someone, or everyone, changed since some time (worker/trip/undo.js).
//   GET  undo?hours&who          → what it would do: {after, to, changed, deleted, added, stay, stays}. Without who: everyone's
//   POST undo {who?, after, to}  → does it: {ok, changed, deleted, added, stay, stays, after, to}. after and to of the first answer,
//                                  so that what came later stays; those of the second undo it in turn, with who: yourself
import { docMessage, fail } from "../../lib/schema.js";
import { answer, ownerRoute, refuse } from "../http.js";
import { isWhole } from "../trip/people.js";
import { MOST_HOURS, planUndo, rowsSince, undoMany } from "../trip/undo.js";

const NAMED = 5; // of those that stay, so many by name
const ONE_BY_ONE = 20; // so many documents are sent to the open apps; of more only the last, and they fetch what they missed

/** How many of what, and what stays as it is. */
const inNumbers = (steps, stay) => ({
  changed: steps.filter(({ what }) => what === "changed").length,
  deleted: steps.filter(({ what }) => what === "deleted").length,
  added: steps.filter(({ what }) => what === "added").length,
  stay: stay.length,
  stays: stay.slice(0, NAMED),
});

/** @type {import("../../lib/schema.js").Handler} */
function preview(req, { db, actor, now }) {
  if (actor.role !== "owner") return refuse("owner_only");
  const query = new URL(req.url).searchParams;
  const hours = Number(query.get("hours"));
  if (!isWhole(hours, 1, MOST_HOURS)) return refuse("invalid_argument", `hours: 1 to ${MOST_HOURS}`);
  const span = rowsSince(db, hours, now);
  const { steps, stay } = planUndo(db, { who: query.get("who") || null, ...span });
  return answer({ ...span, ...inNumbers(steps, stay) });
}

const post = ownerRoute({
  change(ctx, { body: { who = null, after, to } }) {
    const { db, actor, now } = ctx;
    if (who !== null && (typeof who !== "string" || !who)) return fail("invalid_argument", "who: a person's id");
    if (![after, to].every((id) => isWhole(id, 0, Number.MAX_SAFE_INTEGER)))
      return fail("invalid_argument", "after, to: as GET undo gave them");
    const done = undoMany(db, { actor, who, after, to });
    if ("error" in done) return done;
    const changed = done.written.filter(({ action }) => action !== "none");
    for (const doc of changed.length > ONE_BY_ONE ? changed.slice(-1) : changed)
      ctx.broadcast(docMessage(actor, doc.col, doc.id, doc, now));
    return { ok: true, ...inNumbers(changed, done.stay), after: done.after, to: done.to };
  },
});

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "GET undo": preview, "POST undo": post };
