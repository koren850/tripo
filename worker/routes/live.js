// GET live[?people=1] → the socket that brings every change. The object itself accepts it (ctx.accept), so there is no
// moment between the first message and the changes after it.
// To the app: {type: "hello", epoch, seq, status, importing?, me, sid, lang} first; then "doc", "epoch", "status", to clients that
// show people also "people" and "presence" {online: person ids, devices: session ids}; last "signedout" (close 4001) or
// "deleted" (close 4010).
// From the app: "ping" (answered without waking the object), "people:on" and "people:off" when it starts or stops showing
// people. Anything else closes the socket.
import { fail } from "../../lib/schema.js";
import { getMeta } from "../trip/db.js";
import { answer } from "./people.js";

/** @typedef {import("../../lib/schema.js").Ctx & {accept: (hello: object, people: boolean) => Response}} LiveCtx */

/** @type {import("../../lib/schema.js").Routes} */
export const routes = {
  "GET live": (req, ctx) => {
    const { db, actor, accept } = /** @type {LiveCtx} */ (ctx);
    if (!actor.sessionId) return answer(fail("forbidden"));
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("Expected a WebSocket", { status: 426 });
    const { lang } = /** @type {any} */ (db.all("SELECT lang FROM people WHERE id = ?", actor.id)[0]);
    const hello = {
      epoch: getMeta(db, "epoch"),
      seq: Number(getMeta(db, "seq")),
      status: getMeta(db, "status"),
      ...(getMeta(db, "importing") ? { importing: true } : {}),
      me: { id: actor.id, name: actor.name, role: actor.role },
      sid: actor.sessionId,
      lang,
    };
    return accept(hello, new URL(req.url).searchParams.get("people") === "1");
  },
};
