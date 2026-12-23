// POST restore {entry} → put a document back as it was after that history row (for a delete: undo it).
import { restore } from "../trip/store.js";
import { callerNow, opId, readJson, refuse, result } from "./doc.js";
import { answer } from "./people.js";

/** @type {import("../../lib/schema.js").Handler} */
async function post(req, ctx) {
  const op = opId(req);
  if (op.error) return op.error;
  const { body, error } = await readJson(req);
  if (error) return error;
  if (!Number.isInteger(body.entry)) return refuse("invalid_argument", "entry: the number of a history row");
  const { actor, error: gone } = callerNow(ctx);
  if (gone) return gone;
  const r = restore(ctx.db, { actor, entry: body.entry, opId: op.opId });
  return "error" in r ? answer(r) : result({ ...ctx, actor }, r.col, r.id, r);
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "POST restore": post };
