// GET /api/live (WebSocket) → this trip's live room. Login and origin are checked in _middleware.
import { liveRoom } from "../../lib/store.js";
export async function onRequestGet(ctx) {
  const { request, env, data } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
  const stub = liveRoom(env);
  if (!stub) return new Response("Live updates not configured (LIVE and ROOM)", { status: 503 });
  if (data.sessionId) waitUntil(env.DB.prepare("UPDATE sessions SET last_seen = ?1 WHERE id = ?2").bind(Date.now(), data.sessionId).run().catch(() => {}));
  const headers = new Headers(request.headers);
  headers.set("x-user", data.user);
  headers.set("x-session", data.sessionId || "");
  return stub.fetch(new Request("https://live/ws", { headers }));
}
