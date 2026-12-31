// The live connections of a trip: a socket for each open app. Cloudflare keeps them while the object sleeps (they are
// "hibernatable"), so there are no lasting timers here and nothing important is only in memory: what we know of a socket is
// attached to it. (One exception: who is online may wait a second, see presence().) The messages: docs/API.md, "The live connection".
import { type Actor, type Client, type Ctx, type DB, type LiveMessage, actingRole } from "../../lib/schema.ts";

/** The apps that show people now: only those need to hear of them. */
const showsPeople = (client: Client) => client.people;

/** Who is online is told at most this often: when a whole group opens the app at once, each of them would be told of each. */
const PRESENCE_MS = 1000;

/** The most sockets one device may have open: a tab each. The oldest is closed for one more. */
export const MAX_SOCKETS = 20;

/** The sockets of one trip. */
export class LiveSockets {
  state: DurableObjectState;
  db: DB;
  /** When the apps were last told who is online, and the timer for what has changed since. */
  told = 0;
  waiting: ReturnType<typeof setTimeout> | undefined;
  /** state: of the trip's object. */
  constructor(state: DurableObjectState, db: DB) {
    this.state = state;
    this.db = db;
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // without waking the object
  }

  /**
   * Open one: see Ctx in lib/types.ts.
   * @param watches whether it shows people
   */
  accept(actor: Actor, hello: Parameters<Ctx["accept"]>[0], watches: boolean) {
    const theirs = this.state
      .getWebSockets()
      .filter((ws) => ws.readyState === WebSocket.OPEN && ws.deserializeAttachment()?.sessionId === actor.sessionId);
    for (const ws of theirs.slice(0, Math.max(0, theirs.length + 1 - MAX_SOCKETS))) ws.close(1008, "too many");
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    server.serializeAttachment({ personId: actor.id, role: actor.role, sessionId: actor.sessionId, people: watches });
    const first: LiveMessage = { type: "hello", ...hello };
    server.send(JSON.stringify(first));
    this.presence();
    if (watches && this.waiting) this.tellWhoIsHere(server); // it has nothing to show yet
    return new Response(null, { status: 101, webSocket: client });
  }

  /** Tell the open apps, or those that `filter` picks. "kick" is not sent: it closes those sessions' sockets. */
  broadcast(msg: Parameters<Ctx["broadcast"]>[0], filter?: Parameters<Ctx["broadcast"]>[1]) {
    if (msg.type === "kick") return this.kick(msg.sids);
    // "people" goes only to the apps that show people, unless the sender picks who gets it.
    const picks = filter ?? (msg.type === "people" ? showsPeople : undefined);
    const text = JSON.stringify(msg);
    const people = picks && this.signedInPeople();
    for (const ws of this.state.getWebSockets()) {
      if (picks) {
        const opened = ws.deserializeAttachment();
        if (!picks({ ...opened, ...people![opened?.sessionId] })) continue;
      }
      send(ws, text);
    }
  }
  /** Close the sockets of sessions that have ended. */
  kick(sids: string[]) {
    for (const ws of this.state.getWebSockets())
      if (sids?.includes(ws.deserializeAttachment()?.sessionId)) sayAndClose(ws, 4001, "signedout");
    this.presence();
  }
  /** The same, when there are any. */
  kickEnded(sids: string[]) {
    if (sids.length) this.kick(sids);
  }
  /** Close the sockets of these sessions, which go on as somebody else: the app connects again and hears who. */
  reconnect(sids: string[]) {
    if (!sids.length) return;
    for (const ws of this.state.getWebSockets())
      if (sids.includes(ws.deserializeAttachment()?.sessionId)) ws.close(1012, "reconnect");
    this.presence();
  }
  /**
   * Close all of them.
   * @param type of the last message, which says why
   */
  closeAll(code: number, type: string) {
    for (const ws of this.state.getWebSockets()) sayAndClose(ws, code, type);
  }

  /** Who each session is now, by its id: the role (or an import, the person's id) may have changed since its socket
   *  opened. */
  signedInPeople() {
    const rows = this.db.all(
      `SELECT s.id, s.passkey_at, p.id AS person, p.role FROM sessions s JOIN people p ON p.id = s.person_id
       WHERE s.revoked_at IS NULL`,
    );
    return Object.fromEntries(rows.map((row: any) => [row.id, { personId: row.person, role: actingRole(row, row) }]));
  }
  /** Tell the apps that show people who is here now: at once, and what changes within the next second in one message. */
  presence() {
    if (this.waiting) return;
    const wait = this.told + PRESENCE_MS - Date.now();
    if (wait <= 0) return this.tellWhoIsHere();
    this.waiting = setTimeout(() => {
      this.waiting = undefined;
      this.tellWhoIsHere();
    }, wait);
  }
  /** only: this app alone. */
  tellWhoIsHere(only?: WebSocket) {
    const sockets = this.state.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
    const clients = sockets.map((ws) => ws.deserializeAttachment());
    if (!clients.some((client) => client?.people)) return;
    if (!only) this.told = Date.now();
    const people = this.signedInPeople();
    const unique = (ids: (string | undefined)[]) => [...new Set(ids.filter(Boolean) as string[])];
    const message: LiveMessage = {
      type: "presence",
      online: unique(clients.map((client) => people[client?.sessionId]?.personId)),
      devices: unique(clients.map((client) => client?.sessionId)).filter((id) => people[id]), // (not the host's)
    };
    const text = JSON.stringify(message);
    sockets.forEach((ws, i) => {
      if (clients[i]?.people && (!only || ws === only)) send(ws, text);
    });
  }
  /** An app said something. It may only say that it starts or stops showing people. */
  said(ws: WebSocket, msg: unknown) {
    if (msg !== "people:on" && msg !== "people:off") return ws.close(1008, "unexpected message");
    const people = msg === "people:on";
    const opened = ws.deserializeAttachment();
    if (!!opened?.people === people) return; // said twice: nothing is new
    ws.serializeAttachment({ ...opened, people });
    if (people) this.tellWhoIsHere(ws); // (for the others nothing is new)
  }
}

function send(ws: WebSocket, text: string) {
  try {
    ws.send(text);
  } catch {
    /* it is closing */
  }
}
/** Say why before closing: some clients see the close itself only seconds later. */
function sayAndClose(ws: WebSocket, code: number, type: string) {
  try {
    ws.send(JSON.stringify({ type }));
    ws.close(code, type);
  } catch {
    /* gone already */
  }
}
