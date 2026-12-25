// The live connections of a trip: a socket for each open app. Cloudflare keeps them while the object sleeps (they are
// "hibernatable"), so there are no timers here and nothing important is only in memory: what we know of a socket is
// attached to it. The messages: docs/API.md, "The live connection".
import { actingRole } from "../../lib/schema.js";
/**
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Ctx} Ctx
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("../../lib/schema.js").LiveMessage} LiveMessage
 */

/** The apps that show people now: only those need to hear of them. */
const showsPeople = (client) => client.people;

/** The sockets of one trip. */
export class LiveSockets {
  /** @param {DurableObjectState} state of the trip's object @param {DB} db */
  constructor(state, db) {
    this.state = state;
    this.db = db;
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // without waking the object
  }

  /**
   * Open one: see Ctx in lib/schema.d.ts.
   * @param {Actor} actor @param {Parameters<Ctx["accept"]>[0]} hello @param {boolean} watches whether it shows people
   */
  accept(actor, hello, watches) {
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ personId: actor.id, role: actor.role, sessionId: actor.sessionId, people: watches });
    /** @type {LiveMessage} */ const first = { type: "hello", ...hello };
    server.send(JSON.stringify(first));
    this.presence();
    return new Response(null, { status: 101, webSocket: client });
  }

  /**
   * Tell the open apps, or those that `filter` picks. "kick" is not sent: it closes those sessions' sockets.
   * @param {Parameters<Ctx["broadcast"]>[0]} msg @param {Parameters<Ctx["broadcast"]>[1]} [filter]
   */
  broadcast(msg, filter) {
    if (msg.type === "kick") return this.kick(msg.sids);
    // "people" goes only to the apps that show people, unless the sender picks who gets it.
    const picks = filter ?? (msg.type === "people" ? showsPeople : undefined);
    const text = JSON.stringify(msg);
    const people = picks && this.signedInPeople();
    for (const ws of this.state.getWebSockets()) {
      if (picks) {
        const opened = ws.deserializeAttachment();
        if (!picks({ ...opened, ...people[opened?.sessionId] })) continue;
      }
      send(ws, text);
    }
  }
  /**
   * Close the sockets of sessions that have ended.
   * @param {string[]} sids
   */
  kick(sids) {
    for (const ws of this.state.getWebSockets())
      if (sids?.includes(ws.deserializeAttachment()?.sessionId)) sayAndClose(ws, 4001, "signedout");
    this.presence();
  }
  /** The same, when there are any. @param {string[]} sids */
  kickEnded(sids) {
    if (sids.length) this.kick(sids);
  }
  /**
   * Close all of them.
   * @param {number} code @param {string} type of the last message, which says why
   */
  closeAll(code, type) {
    for (const ws of this.state.getWebSockets()) sayAndClose(ws, code, type);
  }

  /** Who each session is now, by its id: the role (or an import, the person's id) may have changed since its socket opened. */
  signedInPeople() {
    const rows = this.db.all(
      `SELECT s.id, s.passkey_at, p.id AS person, p.role FROM sessions s JOIN people p ON p.id = s.person_id
       WHERE s.revoked_at IS NULL`,
    );
    return Object.fromEntries(
      rows.map((/** @type {any} */ row) => [row.id, { personId: row.person, role: actingRole(row, row) }]),
    );
  }
  /** Tell the apps that show people who is here now. */
  presence() {
    const sockets = this.state.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
    const clients = sockets.map((ws) => ws.deserializeAttachment());
    if (!clients.some((client) => client?.people)) return;
    const people = this.signedInPeople();
    const unique = (ids) => [...new Set(ids.filter(Boolean))];
    /** @type {LiveMessage} */
    const message = {
      type: "presence",
      online: unique(clients.map((client) => people[client?.sessionId]?.personId)),
      devices: unique(clients.map((client) => client?.sessionId)).filter((id) => people[id]), // (not the host's)
    };
    const text = JSON.stringify(message);
    sockets.forEach((ws, i) => {
      if (clients[i]?.people) send(ws, text);
    });
  }
  /**
   * An app said something. It may only say that it starts or stops showing people.
   * @param {WebSocket} ws @param {unknown} msg
   */
  said(ws, msg) {
    if (msg !== "people:on" && msg !== "people:off") return ws.close(1008, "unexpected message");
    ws.serializeAttachment({ ...ws.deserializeAttachment(), people: msg === "people:on" });
    this.presence();
  }
}

function send(ws, text) {
  try {
    ws.send(text);
  } catch {
    /* it is closing */
  }
}
/** Say why before closing: some clients see the close itself only seconds later. */
function sayAndClose(ws, code, type) {
  try {
    ws.send(JSON.stringify({ type }));
    ws.close(code, type);
  } catch {
    /* gone already */
  }
}
