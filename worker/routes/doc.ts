// PUT (replace; with If-None-Match: * only create), PATCH (touched fields) and DELETE doc/:col/:id, for places, marks,
// the settings and the brief. Headers: x-op-id (a repeat is not written twice), x-base-version (the version the edit
// started from). Who may write what, and every check of the content, is the store's.
import { type Collection, type Handler, type Routes, DOC_COLLECTIONS } from "../../lib/schema.ts";
import { answerWrite, callerNow, readJson, readOpId, refuse } from "../http.ts";
import { write } from "../trip/store.ts";

/** The handler of one way to change a document. */
const handle =
  (method: "set" | "patch" | "delete"): Handler =>
  async (req, ctx) => {
    const col = ctx.params.col as Collection;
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

export const routes: Routes = {
  "PUT doc/:col/:id": handle("set"),
  "PATCH doc/:col/:id": handle("patch"),
  "DELETE doc/:col/:id": handle("delete"),
};
