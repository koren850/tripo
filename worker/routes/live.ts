// GET live[?people=1] → the socket that brings every change. The object itself accepts it (ctx.accept), so there is no
// moment between the first message and the changes after it.
// To the app: {type: "hello", epoch, seq, status, importing?, me, sid, lang} first; then "doc", "epoch", "status", to clients that
// show people also "people" and "presence" {online: person ids, devices: session ids}; last "signedout" (close 4001) or
// "deleted" (close 4010).
// From the app: "ping" (answered without waking the object), "people:on" and "people:off" when it starts or stops showing
// people. Anything else closes the socket.
import type { Routes, TripStatus } from "../../lib/schema.ts";
import { refuse } from "../http.ts";
import { getMeta } from "../trip/db.ts";
import { langOf } from "../trip/people.ts";
import { meOf } from "../trip/sessions.ts";

export const routes: Routes = {
  "GET live": (req, { db, actor, accept }) => {
    if (!actor.sessionId) return refuse("forbidden");
    if (req.headers.get("Upgrade")?.toLowerCase() !== "websocket")
      return new Response("Expected a WebSocket", { status: 426 });
    const hello: Parameters<typeof accept>[0] = {
      epoch: getMeta(db, "epoch") as string,
      seq: Number(getMeta(db, "seq")),
      status: getMeta(db, "status") as TripStatus,
      ...(getMeta(db, "importing") ? { importing: true } : {}),
      me: meOf(db, actor),
      sid: actor.sessionId,
      lang: langOf(db, actor.id),
    };
    return accept(hello, new URL(req.url).searchParams.get("people") === "1");
  },
};
