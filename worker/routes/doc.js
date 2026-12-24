// PUT (replace; with If-None-Match: * only create), PATCH (touched fields) and DELETE doc/:col/:id, for places, marks,
// the settings and the brief. Headers: x-op-id (a repeat is not written twice), x-base-version (the version the edit
// started from). Who may write what, and every check of the content, is the store's.
import { DOC_COLLECTIONS } from "../../lib/schema.js";
import { answerWrite, callerNow, readJson, readOpId, refuse } from "../http.js";
import { write } from "../trip/store.js";

/** The handler of one way to change a document. @param {"set" | "patch" | "delete"} method @returns {import("../../lib/schema.js").Handler} */
const handle = (method) => async (req, ctx) => {
  const col = /** @type {import("../../lib/schema.js").Collection} */ (ctx.params.col);
  const { id } = ctx.params;
  if (!DOC_COLLECTIONS.includes(col)) return refuse("bad_path");
  const { opId, error: badOpId } = readOpId(req);
  const base = req.headers.get("x-base-version");
  if (badOpId) return badOpId;
  if (base !== null && !/^\d{1,15}$/.test(base)) return refuse("invalid_argument", "x-base-version");
  const { body, error: badBody } = method === "delete" ? { body: null } : await readJson(req);
  if (badBody) return badBody;
  const { actor, error: signedOut } = callerNow(ctx);
  if (signedOut) return signedOut;
  const onlyCreate = method === "set" && req.headers.get("if-none-match")?.trim() === "*";
  const written = write(ctx.db, {
    actor,
    col,
    id,
    mode: onlyCreate ? "create" : method,
    body,
    opId,
    ...(base === null ? {} : { baseVersion: Number(base) }),
  });
  return answerWrite({ ...ctx, actor }, col, id, written);
};

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "PUT doc/:col/:id": handle("set"),
  "PATCH doc/:col/:id": handle("patch"),
  "DELETE doc/:col/:id": handle("delete"),
};
