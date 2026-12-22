// Live updates: one Durable Object ("room") holds every open app's WebSocket and fans out each change.
// Uses the WebSocket Hibernation API, so idle connections cost nothing. Only reachable through the Pages
// app (service binding from Pages Functions, after login); it has no public route of its own.
import { DurableObject } from "cloudflare:workers";

export class Room extends DurableObject {
  /** @type {Map<string, number> | undefined} */
  kicked;
  constructor(ctx, env) {
    super(ctx, env);
    // Keep-alive pings are answered by the runtime without waking the object (keeps hibernation cheap).
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/broadcast" && request.method === "POST") {
      const msg = await request.text();
      for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch {} }
      return new Response("ok");
    }
    if (url.pathname === "/hello" && request.method === "POST") {
      // A device just connected: the trip's latest change number and who the device is (sent once its socket is in the room, so nothing falls between).
      const { sid, ...hello } = await request.json();
      const msg = JSON.stringify({ type: "hello", ...hello });
      for (const ws of this.ctx.getWebSockets()) if (ws.deserializeAttachment()?.sid === sid) { try { ws.send(msg); } catch {} }
      return new Response("ok");
    }
    if (url.pathname === "/kick" && request.method === "POST") {
      // Signed-out devices: tell them, close their sockets, and refuse them for a minute (login caches expire meanwhile).
      const { sids = [] } = await request.json();
      this.kicked ??= new Map();
      for (const sid of sids) this.kicked.set(sid, Date.now() + 60_000);
      for (const ws of this.ctx.getWebSockets()) {
        if (sids.includes(ws.deserializeAttachment()?.sid)) { try { ws.send(JSON.stringify({ type: "signedout" })); ws.close(4001, "signed out"); } catch {} }
      }
      this.presence();
      return new Response("ok");
    }
    if (request.headers.get("Upgrade") === "websocket") {
      const sidIn = request.headers.get("x-session") || "";
      if (this.kicked?.get(sidIn) > Date.now()) return new Response("signed out", { status: 403 });
      const raw = request.headers.get("x-user") || "?", sid = request.headers.get("x-session") || "";
      let who = raw; try { who = decodeURIComponent(raw); } catch { /* an older app server: the name as it came */ }
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1], [who]);
      pair[1].serializeAttachment({ who, sid, since: Date.now() });
      this.presence();
      return new Response(null, { status: 101, webSocket: pair[0] });
    }
    return new Response("not found", { status: 404 });
  }
  // Clients only send "ping", which the runtime answers without waking this object. Anything else is not ours: close it.
  async webSocketMessage(ws) { try { ws.close(1008, "unexpected message"); } catch {} }
  async webSocketClose(ws, code) { try { ws.close(code, "bye"); } catch {} this.presence(); }
  async webSocketError() { this.presence(); }
  presence() {
    const open = this.ctx.getWebSockets().filter((w) => w.readyState === 1).map((w) => w.deserializeAttachment() || {});
    const online = [...new Set(open.map((a) => a.who))].filter(Boolean);
    const devices = [...new Set(open.map((a) => a.sid))].filter(Boolean); // which signed-in devices are connected now
    const msg = JSON.stringify({ type: "presence", online, devices });
    for (const ws of this.ctx.getWebSockets()) { try { ws.send(msg); } catch {} }
  }
}

export default {
  fetch() { return new Response("not found", { status: 404 }); },
};
