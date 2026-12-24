// POST restore {entry} → put a document back as it was after that history row (for a delete: undo it).
import { answer, answerWrite, callerNow, readJson, readOpId, refuse } from "../http.js";
import { restore } from "../trip/store.js";

/** @type {import("../../lib/schema.js").Handler} */
async function post(req, ctx) {
  const { opId, error: badOpId } = readOpId(req);
  if (badOpId) return badOpId;
  const { body, error } = await readJson(req);
  if (error) return error;
  if (!Number.isInteger(body.entry)) return refuse("invalid_argument", "entry: the number of a history row");
  const { actor, error: signedOut } = callerNow(ctx);
  if (signedOut) return signedOut;
  const restored = restore(ctx.db, { actor, entry: body.entry, opId });
  if ("error" in restored) return answer(restored);
  return answerWrite({ ...ctx, actor }, restored.col, restored.id, restored);
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "POST restore": post };
