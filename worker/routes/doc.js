// PUT (replace; with If-None-Match: * only create), PATCH (touched fields) and DELETE doc/:col/:id, for places, marks,
// the settings and the brief. Headers: x-op-id (a repeat is not written twice), x-base-version (the version the edit
// started from). Who may write what, and every check of the content, is the store's.
// Also what the other route modules share: refuse(), readBytes(), readJson(), callerNow(), opId(), result().
import { DOC_COLLECTIONS, LIMITS, OP_ID, actingRole, docMessage, fail } from "../../lib/schema.js";
import { sessionOf } from "../trip/people.js";
import { write } from "../trip/store.js";
import { answer } from "./people.js";

/** Answer with an error (ERRORS in lib/schema.js). */
export const refuse = (error, message) => answer(fail(error, message));

/** The body, or null as soon as it is over max bytes (its length header may be missing or wrong). */
export async function readBytes(req, max) {
  if (Number(req.headers.get("content-length")) > max) return null;
  const parts = [];
  let size = 0;
  if (req.body)
    for (const reader = req.body.getReader(); ;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      parts.push(value);
    }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.byteLength;
  }
  return out;
}
/** The body as an object: {body}, or {error: Response}. @param {Request} req @param {number} [max] */
export async function readJson(req, max = LIMITS.requestBytes) {
  const bytes = await readBytes(req, max);
  if (!bytes) return { error: refuse("too_large") };
  let body = null;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    /* refused below */
  }
  return body && typeof body === "object" && !Array.isArray(body)
    ? { body }
    : { error: refuse("invalid_argument", "send a JSON object") };
}

/**
 * Who is asking, looked up again: {actor}, or {error: Response} when the session has ended. Reading a body can take as
 * long as the sender likes, and meanwhile someone may have been removed, signed out or given another role. Call it after
 * the last await, in the same synchronous stretch as the write. An actor without a session is returned as it is.
 * @param {import("../../lib/schema.js").Ctx} ctx
 */
export function callerNow({ db, actor }) {
  if (!actor.sessionId) return { actor };
  const at = sessionOf(db, actor.sessionId);
  if (!at) return { error: refuse("unauthorized") };
  return {
    actor: {
      ...actor,
      id: at.person.id,
      name: at.person.name,
      role: actingRole(at.person, at.session),
      passkeyAt: at.session.passkey_at,
    },
  };
}

/** The edit's x-op-id: {opId} (undefined without the header), or {error: Response}. */
export function opId(req) {
  const id = req.headers.get("x-op-id");
  return id === null ? {} : OP_ID.test(id) ? { opId: id } : { error: refuse("invalid_argument", "x-op-id") };
}

/** Answer a write, and tell the open apps when it changed something (a repeated one told them already). ctx.actor: who wrote. */
export function result(ctx, col, id, r) {
  if (!("error" in r) && r.action !== "none" && !r.replayed) ctx.broadcast(docMessage(ctx.actor, col, id, r, ctx.now));
  return answer(r);
}

const handle = (method) => async (req, ctx) => {
  const { col, id } = ctx.params;
  if (!DOC_COLLECTIONS.includes(col)) return refuse("bad_path");
  const op = opId(req);
  const base = req.headers.get("x-base-version");
  if (op.error) return op.error;
  if (base !== null && !/^\d{1,15}$/.test(base)) return refuse("invalid_argument", "x-base-version");
  const sent = method === "delete" ? { body: null } : await readJson(req);
  if (sent.error) return sent.error;
  const { actor, error } = callerNow(ctx);
  if (error) return error;
  const mode = method === "set" && req.headers.get("if-none-match")?.trim() === "*" ? "create" : method;
  return result(
    { ...ctx, actor },
    col,
    id,
    write(ctx.db, {
      actor,
      col,
      id,
      mode,
      body: sent.body,
      opId: op.opId,
      ...(base === null ? {} : { baseVersion: Number(base) }),
    }),
  );
};

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "PUT doc/:col/:id": handle("set"),
  "PATCH doc/:col/:id": handle("patch"),
  "DELETE doc/:col/:id": handle("delete"),
};
