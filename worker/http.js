// What the routes share: answers, reading a request's body, who is asking now, and the shape of an owner's change.
// Used by the front door, a trip's routes and the host's. (The export and the import have an answer() of their own, in
// worker/routes/archive-answers.js.)
import { LIMITS, OP_ID, actingRole, docMessage, fail } from "../lib/schema.js";
import { isObject } from "../lib/util.js";
import { newToken } from "./tokens.js";
import { ownerCheck } from "./trip/people.js";
import { sessionOf } from "./trip/sessions.js";
/** @typedef {import("../lib/schema.js").Ctx} Ctx @typedef {import("../lib/schema.js").Failure} Failure */

/* ---------- answers ---------- */
const HEADERS = { "Cache-Control": "no-store" };
/**
 * The answer for a result or a Failure.
 * @param {object | Failure} result
 */
export function answer(result) {
  if (!("error" in result)) return Response.json(result, { headers: HEADERS });
  const { status, ...body } = /** @type {Failure} */ (result);
  return Response.json(body, { status, headers: HEADERS });
}
/**
 * The answer for an error (ERRORS in lib/schema.js).
 * @param {string} error @param {string} [message]
 */
export const refuse = (error, message) => answer(fail(error, message));

/**
 * Answer a write, and tell the open apps when it changed something (a repeated one told them already). ctx.actor: who
 * wrote.
 * @param {Ctx} ctx @param {import("../lib/schema.js").Collection} col @param {string} id
 * @param {(import("../lib/schema.js").Written & {replayed?: true}) | Failure} written what write() returned
 */
export function answerWrite(ctx, col, id, written) {
  if (!("error" in written) && written.action !== "none" && !written.replayed)
    ctx.broadcast(docMessage(ctx.actor, col, id, written, ctx.now));
  return answer(written);
}

/* ---------- the request ---------- */
/**
 * Pieces of a body as one.
 * @param {Uint8Array[]} chunks @param {number} size of all together
 */
export function joinBytes(chunks, size) {
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}
/**
 * The body, or null as soon as it is over max bytes (its length header may be missing or wrong).
 * @param {Request} req @param {number} max
 */
export async function readBytes(req, max) {
  if (Number(req.headers.get("content-length")) > max) return null;
  const chunks = [];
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
      chunks.push(value);
    }
  return joinBytes(chunks, size);
}
/**
 * For documents and other large bodies, read with a limit: {body}, an object, or {error: Response}. An empty body is an
 * error.
 * @param {Request} req @param {number} [max]
 */
export async function readJson(req, max = LIMITS.requestBytes) {
  const bytes = await readBytes(req, max);
  if (!bytes) return { error: refuse("too_large") };
  let body = null;
  try {
    body = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    /* refused below */
  }
  return isObject(body) ? { body } : { error: refuse("invalid_argument", "send a JSON object") };
}
/**
 * For small bodies (up to 10,000 bytes, or max): the JSON object, {} for an empty body, null when it is anything else.
 * @param {Request} req @param {number} [max]
 * @returns {Promise<any>}
 */
export async function readBody(req, max = 10_000) {
  const bytes = await readBytes(req, max);
  if (!bytes) return null;
  if (!bytes.length) return {};
  try {
    const body = JSON.parse(new TextDecoder().decode(bytes));
    return isObject(body) ? body : null;
  } catch {
    return null;
  }
}
/**
 * A form of up to max bytes: null when it isn't one, "too large" when it is longer.
 * @param {Request} req @param {number} max
 */
export async function readForm(req, max) {
  const bytes = await readBytes(req, max);
  if (!bytes) return "too large";
  const copy = new Response(bytes, { headers: { "Content-Type": req.headers.get("Content-Type") || "" } });
  return copy.formData().catch(() => null);
}
/**
 * The edit's x-op-id: {opId} (undefined without the header), or {error: Response}.
 * @param {Request} req
 */
export function readOpId(req) {
  const opId = req.headers.get("x-op-id");
  if (opId === null) return {};
  return OP_ID.test(opId) ? { opId } : { error: refuse("invalid_argument", "x-op-id") };
}

/* ---------- addresses ---------- */
/**
 * The address of an invitation.
 * @param {Request} req @param {string} token
 */
export const joinUrl = (req, token) => `${new URL(req.url).origin}/join/${token}`;
/**
 * An https address without a user name or port of its own, or null.
 * @param {string} url @param {string} [base]
 */
export function httpsUrl(url, base) {
  try {
    const parsed = new URL(url, base);
    return parsed.protocol === "https:" && !parsed.port && !parsed.username && !parsed.password ? parsed : null;
  } catch {
    return null;
  }
}

/* ---------- who is asking ---------- */
/**
 * Who is asking, looked up again: {actor}, or {error: Response} when the session has ended. Reading a body can take as
 * long as the sender likes, and meanwhile someone may have been removed, signed out or given another role. Call it after
 * the last await, in the same synchronous stretch as the write. An actor without a session is returned as it is.
 * @param {Pick<Ctx, "db" | "actor">} ctx
 */
export function callerNow({ db, actor }) {
  if (!actor.sessionId) return { actor };
  const signedIn = sessionOf(db, actor.sessionId);
  if (!signedIn) return { error: refuse("unauthorized") };
  const { person, session } = signedIn;
  return {
    actor: {
      ...actor,
      id: person.id,
      name: person.name,
      role: actingRole(person, session),
      passkeyAt: session.passkey_at,
    },
  };
}

/**
 * The route of an owner's change: read the body, check the owner (fresh: with a recent passkey check), change, tell the
 * others. `change` gets a new token with its hash, for what needs one, and returns the answer (with `sids`, the
 * sessions that ended, which are not sent) or a Failure.
 * @param {{fresh?: boolean | ((ctx: Ctx, body: any) => boolean), change: (ctx: Ctx, o: {body: any, token: string, hash: string, req: Request}) => any}} o
 * @returns {import("../lib/schema.js").Handler}
 */
export const ownerRoute =
  ({ fresh = false, change }) =>
  async (req, ctx) => {
    const body = await readBody(req);
    const { token, hash } = await newToken(ctx.params.tripId);
    if (!body) return refuse("invalid_argument", "send an object");
    const needsFresh = typeof fresh === "function" ? fresh(ctx, body) : fresh;
    const refused = ownerCheck(ctx.db, ctx.actor, ctx.now, { fresh: needsFresh });
    if (refused) return answer(refused);
    const result = change(ctx, { body, token, hash, req });
    if ("error" in result) return answer(result);
    const { sids, ...out } = result;
    if (sids?.length) ctx.broadcast({ type: "kick", sids });
    // Two kinds of apps hear of it: those that show people now, and the phones of the person who was changed, because what
    // that person may do can be different from now on.
    const changed = ctx.params.id ?? body.person;
    ctx.broadcast({ type: "people" }, (client) => client.people || client.personId === changed);
    return answer(out);
  };
