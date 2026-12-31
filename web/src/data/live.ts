// The live connection: a WebSocket on which the server tells of every change as it happens (docs/API.md lists the
// messages). connect() opens it and keeps opening a new one. What may have been missed in between comes with a catch-up
// (refresh in sync.ts).
import { type LiveMessage, personOf } from "../../../lib/schema.ts";
import type { Place } from "../lib/places";
import type { Doc } from "./copy";
import { signedOut, tripDeleted } from "./end";
import { api, local } from "./here";
import { memory } from "./memory";
import { publishLive } from "./publish";
import { flush } from "./send";
import { useApp } from "./store";
import { apply, persist, refresh, stale, whoAmI } from "./sync";

const PING_EVERY = 25_000;
const PONG_WITHIN = 10_000;
const CONNECT_WITHIN = 8000;
const HELLO_WITHIN = 4000;
const FIRST_WAIT = 1000;

let socket: WebSocket | null = null;
let reconnectWait = FIRST_WAIT; // longer after every failure
let opened = false; // whether this socket ever was
const timers: Partial<Record<"connect" | "hello" | "ping" | "pong" | "reconnect", number>> = {};

/* ---------- the socket ---------- */
/** Screens that show who is here now. Only for them the server sends every sign-in and who is online. */
const showsPeople = (view: string) => view === "people" || view === "admin";
useApp.subscribe((s, was) => {
  const on = showsPeople(s.view);
  if (on === showsPeople(was.view)) return;
  if (socket?.readyState === WebSocket.OPEN)
    try {
      socket.send(on ? "people:on" : "people:off");
    } catch {}
  if (!on) useApp.setState({ online: [], onlineDevices: [] });
});

/** Give a socket up now. Over a dead line the browser may take a minute to say itself that it is closed. */
const drop = (s: WebSocket) => {
  s.close();
  s.onclose?.(new Event("close") as CloseEvent);
};
/** Ping; a socket that doesn't answer in time is closed (and so replaced, with a catch-up). */
function checkAlive(s: WebSocket) {
  if (s.readyState !== WebSocket.OPEN) return;
  try {
    s.send("ping");
  } catch {
    drop(s);
    return;
  }
  clearTimeout(timers.pong);
  timers.pong = window.setTimeout(() => drop(s), PONG_WITHIN);
}

/** Open the live connection, unless there is one. */
export function connect() {
  clearTimeout(timers.reconnect);
  if (memory.over) return;
  if (!navigator.onLine) {
    if (!socket) useApp.setState({ lost: true });
    return;
  }
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;
  const scheme = location.protocol === "https:" ? "wss" : "ws";
  const people = showsPeople(useApp.getState().view) ? "?people=1" : "";
  const s = new WebSocket(`${scheme}://${location.host}${api("live")}${people}`);
  socket = s;
  opened = false;
  clearTimeout(timers.connect);
  timers.connect = window.setTimeout(() => {
    if (s.readyState === WebSocket.CONNECTING) s.close(); // stuck
  }, CONNECT_WITHIN);
  s.onopen = () => onOpen(s);
  s.onmessage = (e) => onMessage(e.data);
  s.onclose = () => onClose(s);
  s.onerror = () => {
    try {
      s.close();
    } catch {}
  };
}
/** Connected: send what waits, catch up unless the server's "hello" comes soon, and start checking that it stays alive. */
function onOpen(s: WebSocket) {
  opened = true;
  clearTimeout(timers.connect);
  reconnectWait = FIRST_WAIT;
  // (news about people comes only over the socket: after a break, the screens that show such lists ask again)
  useApp.setState((s) => ({ live: true, lost: false, peopleTick: s.lost ? s.peopleTick + 1 : s.peopleTick }));
  // Fill any gap while we were disconnected: the server's "hello" says whether there is one.
  clearTimeout(timers.hello);
  timers.hello = window.setTimeout(refresh, HELLO_WITHIN);
  flush();
  clearInterval(timers.ping);
  // Half-open sockets (Wi-Fi → mobile data) look alive forever: ping, and drop the socket if no pong comes back.
  // (Pings are answered by Cloudflare without running anything, so they cost no requests.)
  timers.ping = window.setInterval(() => checkAlive(s), PING_EVERY);
}
/** The connection is gone: try again, each time after twice as long, up to 30 seconds. */
function onClose(s: WebSocket) {
  if (socket !== s) return; // an old socket, already replaced: the timers and state now belong to the new one
  socket = null;
  clearTimeout(timers.hello);
  clearInterval(timers.ping);
  clearTimeout(timers.pong);
  clearTimeout(timers.connect);
  useApp.setState({ live: false, lost: true, online: [], onlineDevices: [] });
  if (memory.over) return;
  // Refused at the first try: signed out, perhaps. The browser doesn't tell why, a request does.
  if (!opened && reconnectWait === FIRST_WAIT) refresh();
  timers.reconnect = window.setTimeout(connect, reconnectWait);
  reconnectWait = Math.min(reconnectWait * 2, 30_000);
}

/* ---------- for the start, the return to the app, and the end (sync.ts, wake.ts, end.ts) ---------- */
/** Ping an open socket. false: there is none. */
export function checkConnection(): boolean {
  if (socket?.readyState !== WebSocket.OPEN) return false;
  checkAlive(socket);
  return true;
}
/** The browser says that it is offline: not "Live" any more, whatever it does with the socket. */
export function dropConnection() {
  if (socket) drop(socket);
}
/** The connection is back: after a failure try again soon, not after the long wait of before. */
export const forgetFailures = () => {
  reconnectWait = FIRST_WAIT;
};
/** The trip is over here: no connection any more. */
export function disconnect() {
  clearTimeout(timers.reconnect);
  clearInterval(timers.ping);
  try {
    socket?.close();
  } catch {}
}

/* ---------- messages: one function for each type ---------- */
type Of<T extends LiveMessage["type"]> = Extract<LiveMessage, { type: T }>;
const HANDLERS: { [T in LiveMessage["type"]]: (message: Of<T>) => void } = {
  hello: onHello,
  presence: onPresence,
  status: onStatus,
  epoch: onEpoch,
  people: onPeople,
  joined: onJoined,
  doc: onDoc,
  signedout: () => {
    signedOut();
  },
  deleted: () => {
    tripDeleted();
  },
};
/** Hand a message to its handler. Kinds this version doesn't know are ignored. */
function onMessage(text: string) {
  if (text === "pong") {
    clearTimeout(timers.pong);
    return;
  }
  let message: any;
  try {
    message = JSON.parse(text);
  } catch {
    return;
  }
  const { type } = message as LiveMessage;
  if (Object.hasOwn(HANDLERS, type)) (HANDLERS[type] as (message: LiveMessage) => void)(message);
}

/** The first message: who is signed in here, and how far the trip is. */
function onHello(hello: Of<"hello">) {
  clearTimeout(timers.hello);
  if (!memory.over) local.set("session", hello.sid); // for the other tabs: who is signed in here now (signedOut)
  const compare = () => compareWith(hello);
  if (memory.pulling)
    memory.pulling.then(compare, compare); // a catch-up already under way may bring us level
  else compare();
}
/** Compare the server's "hello" with what is here, and catch up when something is missing. */
function compareWith(hello: Of<"hello">) {
  if (memory.over) return;
  if (hello.epoch !== memory.epoch) memory.epoch = "";
  // hello doesn't say what an owner still has to do. So another person or role than the one known here is asked
  // about first (GET docs says it all), and edits wait until then.
  const { meId, role, passkey } = useApp.getState();
  const known = hello.me.id === meId && hello.me.role === role;
  if (known) {
    if (whoAmI({ ...hello, me: { ...hello.me, passkey: passkey || undefined } })) return;
  } else {
    memory.meConfirmed = false;
    useApp.setState({ mySession: hello.sid });
  }
  if (!known || !memory.epoch || hello.seq > memory.seq || stale()) refresh();
}

/** Who is connected now. */
function onPresence(message: Of<"presence">) {
  if (!showsPeople(useApp.getState().view)) return;
  useApp.setState({ online: message.online, onlineDevices: message.devices || [] });
}
/** The trip was archived or opened again, or an import has begun. */
function onStatus(message: Of<"status">) {
  useApp.setState({
    status: message.status === "archived" ? "archived" : "active",
    ...(message.importing ? { importing: true } : {}),
  });
}
/** The whole trip was replaced (an import). Until everything has come again, single changes say nothing here. */
function onEpoch() {
  memory.epoch = "";
  refresh();
}
/** Someone joined, left or changed (maybe us): the catch-up brings the names and "who am I". */
function onPeople() {
  useApp.setState((s) => ({ peopleTick: s.peopleTick + 1 }));
  refresh();
}
/** Someone new came in: from now on what they mark shows with their name, without asking the server. */
function onJoined({ person }: Of<"joined">) {
  const { roster } = useApp.getState();
  if (!roster.length || roster.some((p) => p.id === person.id)) return; // (without a roster the first catch-up brings it)
  useApp.setState({ roster: [...roster, person] });
  persist();
  publishLive();
}
/** A document was changed, by anyone. */
function onDoc(message: Of<"doc">) {
  if (!memory.epoch) {
    refresh();
    return;
  }
  const { col, id, version, seq, deleted, data } = message;
  const doc: Doc = { col, id, version, seq, deleted, data };
  const fresh = apply(doc);
  if (seq === memory.seq + 1)
    memory.seq = seq; // contiguous: safe to advance
  else if (seq > memory.seq) refresh(); // gap: fetch what we missed (seq advances when that completes)
  if (!fresh) return;
  persist();
  publishLive();
  useApp.setState({ lastSync: Date.now() });
  useApp.getState().onRemote({ ...message, data: data as Place | null });
  meetStrangers(doc);
}

/** The ids of the people a document names. */
function peopleNamedIn({ col, id, data }: Doc): string[] {
  if (col === "marks" || col === "comments") return [personOf(col, id) || ""].filter(Boolean);
  if (col === "meet") return [id];
  if (col === "places") return [data?.for, data?.guests].flatMap((list) => (Array.isArray(list) ? list : []));
  return [];
}
const met = new Set<string>(); // strangers whose names were asked for already
/** Every phone finds a stranger at the same moment, so in a large group they don't all ask at once: the wait, for each person. */
const SPREAD = 20;
/** People named in a document that this phone hasn't heard of (it was away when they joined): their names come with a catch-up. */
function meetStrangers(doc: Doc) {
  if (doc.deleted) return;
  const known = new Set(useApp.getState().roster.map((p) => p.id));
  const strangers = peopleNamedIn(doc).filter((id) => !known.has(id) && !met.has(id));
  if (!strangers.length) return;
  for (const id of strangers) met.add(id);
  window.setTimeout(refresh, Math.random() * SPREAD * known.size);
}
