// GET /api/live (WebSocket) → this trip's live room. Login and origin are checked in _middleware.
// Then a "hello" with the latest change number (see below).
import { liveRoom } from "../../lib/store.js";
import { touch } from "../../lib/people.js";
export async function onRequestGet(ctx) {
  const { request, env, data } = ctx;
  const waitUntil = (p) => ctx.waitUntil(p); // keep ctx as "this" (calling it detached throws on Cloudflare)
  if (request.headers.get("Upgrade") !== "websocket") return new Response("Expected WebSocket", { status: 426 });
  const stub = liveRoom(env);
  if (!stub) return new Response("Live updates not configured (LIVE and ROOM)", { status: 503 });
  const t = touch(env, data.sessionId, request); // "last seen", at most every 5 minutes (phones reconnect often)
  if (t) waitUntil(t);
  const headers = new Headers(request.headers);
  // Header values must be plain ASCII; names can be in any script ("Мария", "נועה").
  headers.set("x-user", encodeURIComponent(data.user));
  headers.set("x-session", data.sessionId || "");
  let res;
  try { res = await stub.fetch(new Request("https://live/ws", { headers })); }
  catch { return new Response("Live updates unavailable", { status: 503 }); } // the app catches up over HTTP instead
  // Once the socket is in the room (so it hears every later change), tell the phone the trip's latest change number:
  // it catches up over HTTP only if it is behind (most reconnects then cost this one request). Also who it is (role and
  // language may have changed on another device).
  if (res.status === 101 && data.sessionId) waitUntil((async () => {
    const top = await env.DB.prepare("SELECT max(seq) s FROM docs").first();
    const hello = { sid: data.sessionId, seq: top?.s || 0, me: data.user, role: data.role, device: data.sessionId, lang: data.lang };
    await stub.fetch("https://live/hello", { method: "POST", body: JSON.stringify(hello) });
  })().catch(() => {}));
  return res;
}
