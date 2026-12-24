// One trip: a Durable Object, named by the trip's id, that holds the trip's data, photos, people, sessions and sockets.
// Every request about the trip ends up here (worker/index.js forwards it). This file opens the database, checks who is
// asking and whether the trip takes changes, finds the route, and owns the sockets and the one alarm.
import { DurableObject } from "cloudflare:workers";
import { BRAND } from "../../lib/brand.js";
import { STATUSES, actingRole, fail } from "../../lib/schema.js";
import { DAY_MS } from "../../lib/util.js";
import { authenticate, join, renewCookie, signInWithCode, signInWithPasskey } from "../auth.js";
import { answer, refuse } from "../http.js";
import { mcp } from "../mcp/server.js";
import { match, table } from "../router.js";
import * as activity from "../routes/activity.js";
import * as admin from "../routes/admin.js";
import * as archive from "../routes/archive.js";
import * as doc from "../routes/doc.js";
import * as docs from "../routes/docs.js";
import * as invites from "../routes/invites.js";
import * as live from "../routes/live.js";
import * as me from "../routes/me.js";
import * as media from "../routes/media.js";
import * as meet from "../routes/meet.js";
import * as passkeys from "../routes/passkeys.js";
import * as people from "../routes/people.js";
import * as restore from "../routes/restore.js";
import * as slug from "../routes/slug.js";
import { doDb, getMeta, setMeta } from "./db.js";
import { createTrip, openTrip } from "./migrations.js";
import { HOST, firstOwner, ownerInvite, purgeAccess } from "./people.js";
import { purgeOps, read, write } from "./store.js";

/**
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Ctx} Ctx
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {import("../../lib/schema.js").LiveMessage} LiveMessage
 */
/** What a trip says about itself to a device that is signed in: for the list of trips on its home screen.
 *  @typedef {{id: string, status: string, name: string, renew: boolean, city?: string, start?: string, end?: string, color?: string, preset?: string, local?: object, role?: string, person?: string}} Card */

export const TRASH_DAYS = 30; // a deleted trip can be brought back this long
/** How much one device or connector may do in a minute and in a day: changes (a change writes about 10 rows, and the free
 *  plan has 100,000 a day for all trips together), an assistant's tool calls, and searches of the history (each may read
 *  all of it). The app keeps a change that is refused and sends it later. */
export const RATES = {
  device: { minute: 300, day: 5000 },
  assistant: { minute: 600, day: 5000 },
  search: { minute: 60, day: 1000 },
};

/* ---------- routes ---------- */
/** Every route of a trip, under /t/<id>/api/. A new file in worker/routes/ is added here. */
export const ROUTES = table(
  ...[activity, admin, archive, doc, docs, invites, live, me, media, meet, passkeys, people, restore, slug].map(
    (m) => m.routes,
  ),
);
/** What still works in an archived trip, and during an import, though it is not a GET: reading, your own access, and
 *  taking access away. The store refuses every change of a document then, whoever asks. */
const ALWAYS = [
  "POST pack",
  "POST me",
  "DELETE me",
  "POST me/code",
  "POST passkeys",
  "POST passkeys/options",
  "POST passkeys/confirm",
  "DELETE passkeys/:id",
  "POST admin/lockdown",
  "DELETE people/:id",
  "POST people/:id/signout",
  "DELETE invites/:id",
];
const WORKS_WHEN_LOCKED = new RegExp(`^(${ALWAYS.map((route) => route.replace(":id", "[^/]+")).join("|")})$`);

/** One trip. Cloudflare makes the object when a request for its id comes, and lets it sleep when none do: nothing that
 *  matters may be only in memory. */
export class Trip extends DurableObject {
  /** Counts for RATES. Lost when the object sleeps, which is fine: what never stops asking keeps it awake.
   *  @type {Map<string, {n: number, until: number}>} */
  counts = new Map();
  constructor(ctx, env) {
    super(ctx, env);
    this.db = doDb(ctx.storage);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // without waking the object
  }
  /** Always set, because the object is always reached by name; also in alarms. */
  get tripId() {
    return /** @type {string} */ (this.ctx.id.name);
  }
  get registry() {
    return this.env.REGISTRY.get(this.env.REGISTRY.idFromName("registry"));
  }
  /** Whether there is such a trip (its tables brought up to date). Writes nothing when there isn't. */
  open() {
    return (this.opened ||= openTrip(this.db));
  }

  /** Every request about this trip. @param {Request} req */
  async fetch(req) {
    const { db, tripId } = this;
    const now = Date.now();
    const [, top, second, ...rest] = new URL(req.url).pathname.split("/");
    const exists = this.open();
    const isDeleted = () => getMeta(db, "status") === "deleted";
    if (top === "join") {
      const secret = (second || "").split(/~|%7e/i)[1] || "";
      const openDb = exists && !isDeleted() ? db : null;
      return join(req, { db: openDb, env: this.env, tripId, secret, now, broadcast: this.broadcast });
    }
    if (!exists) return refuse("not_found");
    if (isDeleted()) return refuse("trip_deleted");
    const actor = await authenticate(db, req, { tripId, now });
    const status = getMeta(db, "status"); // after the wait: it may have been deleted meanwhile
    if (status === "deleted") return refuse("trip_deleted");
    if (!actor) return refuse("unauthorized");

    const ctx = this.contextFor(actor, now);
    if (top === "mcp") return this.callConnector(req, ctx);
    if (rest[0] === "manifest.webmanifest" && rest.length === 1 && req.method === "GET")
      return this.withRenewedCookie(req, actor, await this.manifest());
    if (rest[0] !== "api") return refuse("not_found");
    return this.callRoute(req, ctx, rest.slice(1).join("/"), status);
  }

  /** What a route gets, but for the names in its path. @param {Actor} actor @param {number} now @returns {Ctx} */
  contextFor(actor, now) {
    return {
      db: this.db,
      actor,
      now,
      params: { tripId: this.tripId },
      broadcast: this.broadcast,
      env: this.env,
      registry: this.registry,
      accept: (hello, watches) => this.accept(actor, hello, watches),
      saveCode: (code) => this.registry.saveCode(code),
    };
  }

  /** /mcp and /mcp/<token>. @param {Request} req @param {Ctx} ctx */
  async callConnector(req, ctx) {
    const tooMany = () => this.tooMany("assistant", ctx.actor.id, ctx.now);
    return tooMany() ? refuse("rate_limited") : mcp(req, { ...ctx, tooMany });
  }

  /** /t/<id>/api/<path>. @param {Request} req @param {Ctx} ctx @param {string} path @param {string} status the trip's */
  async callRoute(req, ctx, path, status) {
    const found = match(ROUTES, req.method, path);
    if (found === "bad") return refuse("bad_path");
    if (!found) return refuse("not_found");
    const refused = this.refusal(req, ctx, path, status);
    if (refused) return answer(refused);
    const res = await found.handler(req, { ...ctx, params: { ...found.params, tripId: this.tripId } });
    return this.withRenewedCookie(req, ctx.actor, res);
  }

  /** Why this request may not go on to its route: too many of them, or the trip takes no changes. Null: it may. It is
   *  counted before the trip's state is looked at. @param {Request} req @param {Ctx} ctx @param {string} path @param {string} status */
  refusal(req, { db, actor, now }, path, status) {
    const route = `${req.method} ${path}`;
    const who = actor.sessionId || actor.id;
    const isSearch = route === "GET activity" && /[?&](q|who|kind)=[^&]/.test(new URL(req.url).search);
    if (isSearch && this.tooMany("search", who, now)) return fail("rate_limited");
    if (req.method === "GET" || route === "POST pack") return null;
    if (this.tooMany("device", who, now)) return fail("rate_limited");
    const isImporting = !!getMeta(db, "importing");
    const isLocked = status !== "active" || isImporting;
    const continuesImport = status === "active" && (route === "POST import" || route === "POST import/token");
    if (!isLocked || WORKS_WHEN_LOCKED.test(route) || continuesImport) return null;
    return fail("read_only", isImporting ? "an import into this trip has not finished" : "this trip is archived");
  }

  /** The answer, now and then with the cookie once more, so that a device in use stays signed in. Sockets too: some days a
   *  phone only opens the socket. @param {Request} req @param {Actor & {renew?: boolean}} actor @param {Response} res */
  withRenewedCookie(req, actor, res) {
    const cookie = actor.renew && !res.headers.has("Set-Cookie") && renewCookie(req, this.tripId);
    if (!cookie) return res;
    const headers = new Headers(res.headers);
    headers.set("Set-Cookie", cookie);
    return new Response(res.body, { status: res.status, headers, webSocket: res.webSocket });
  }

  /** Count one more. Whether that is over RATES. @param {keyof typeof RATES} kind @param {string} who @param {number} now */
  tooMany(kind, who, now) {
    const isOver = (span, ms) => {
      const key = `${kind} ${span} ${who}`;
      let count = this.counts.get(key);
      if (!count || count.until <= now) {
        this.forgetOldCounts(now);
        count = { n: 0, until: now + ms };
        this.counts.set(key, count);
      }
      count.n++;
      return count.n > RATES[kind][span];
    };
    return isOver("minute", 60_000) || isOver("day", DAY_MS); // what the minute refuses doesn't count for the day
  }
  forgetOldCounts(now) {
    if (this.counts.size <= 500) return;
    for (const [key, count] of this.counts) if (count.until <= now) this.counts.delete(key);
  }

  /** The trip's settings. */
  config() {
    return /** @type {any} */ (read(this.db, "trip", "config")?.data || {});
  }
  /** The installed app: its name is the trip's. The id never changes, so a new address is not a second app. */
  async manifest() {
    const config = this.config();
    const listed = await this.registry.trip(this.tripId);
    const page = listed ? `/${listed.slug}/` : "/";
    const name = config.title || BRAND.name;
    const icon = (size, purpose) => ({
      src: `/icon-${purpose === "maskable" ? "maskable-" : ""}${size}.png`,
      sizes: `${size}x${size}`,
      type: "image/png",
      purpose,
    });
    return Response.json(
      {
        id: `/t/${this.tripId}/`,
        name,
        short_name: (config.city || name).slice(0, 12),
        start_url: page,
        scope: page,
        display: "standalone",
        background_color: "#0C6B74",
        theme_color: "#0C6B74",
        icons: [icon(192, "any"), icon(512, "any"), icon(512, "maskable")],
      },
      { headers: { "Content-Type": "application/manifest+json", "Cache-Control": "private, no-cache" } },
    );
  }

  /* ---------- sockets: hibernatable, no timers, nothing important in memory ---------- */
  /** Open one: see Ctx in lib/schema.d.ts. @param {Actor} actor @param {Parameters<Ctx["accept"]>[0]} hello @param {boolean} watches */
  accept(actor, hello, watches) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ personId: actor.id, role: actor.role, sessionId: actor.sessionId, people: watches });
    /** @type {LiveMessage} */ const first = { type: "hello", ...hello };
    server.send(JSON.stringify(first));
    this.presence();
    return new Response(null, { status: 101, webSocket: client });
  }
  /** Tell the open apps. "kick" is not sent: it closes those sessions' sockets. "people" goes only to those that show people.
   *  @type {Ctx["broadcast"]} */
  broadcast = (msg, filter = msg.type === "people" ? (client) => client.people : undefined) => {
    if (msg.type === "kick") return this.kick(msg.sids);
    if (msg.type === "epoch" || (msg.type === "doc" && msg.col === "trip" && msg.id === "config")) this.tellName();
    const text = JSON.stringify(msg);
    const people = filter && this.signedInPeople();
    for (const ws of this.ctx.getWebSockets()) {
      if (!filter) {
        send(ws, text);
        continue;
      }
      const opened = ws.deserializeAttachment();
      if (filter({ ...opened, ...people[opened?.sessionId] })) send(ws, text);
    }
  };
  /** Close the sockets of sessions that have ended. @param {string[]} sids */
  kick(sids) {
    for (const ws of this.ctx.getWebSockets())
      if (sids?.includes(ws.deserializeAttachment()?.sessionId)) sayAndClose(ws, 4001, "signedout");
    this.presence();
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
  /** Who is here now, for the apps that show people. */
  presence() {
    const sockets = this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
    const clients = sockets.map((ws) => ws.deserializeAttachment());
    if (!clients.some((client) => client?.people)) return;
    const people = this.signedInPeople();
    const unique = (ids) => [...new Set(ids.filter(Boolean))];
    /** @type {LiveMessage} */
    const message = {
      type: "presence",
      online: unique(clients.map((client) => people[client?.sessionId]?.personId)),
      devices: unique(clients.map((client) => client?.sessionId)),
    };
    const text = JSON.stringify(message);
    sockets.forEach((ws, i) => {
      if (clients[i]?.people) send(ws, text);
    });
  }
  /** What an app may say: that it starts or stops showing people. */
  webSocketMessage(ws, msg) {
    if (msg !== "people:on" && msg !== "people:off") return void ws.close(1008, "unexpected message");
    ws.serializeAttachment({ ...ws.deserializeAttachment(), people: msg === "people:on" });
    this.presence();
  }
  /** The runtime answers the close itself. */
  webSocketClose() {
    this.presence();
  }
  webSocketError() {
    this.presence();
  }

  /* ---------- for the front door and the Registry (never reachable from outside) ---------- */
  /** This trip in a few words for a device whose cookie works here; null otherwise. renew: send the cookie again.
   *  @returns {Promise<Card | null>} */
  async card(/** @type {string} */ cookies) {
    if (!this.open()) return null;
    const { db, tripId } = this;
    const status = getMeta(db, "status");
    const req = new Request(`https://trip/t/${tripId}/`, { headers: { Cookie: cookies } });
    const actor = await authenticate(db, req, { tripId, now: Date.now() });
    if (!actor) return null;
    const { title, city, start, end, color, preset, local } = this.config();
    const renew = !!actor.renew;
    if (status === "deleted") return { id: tripId, status, name: "", renew };
    return {
      id: tripId,
      renew,
      status,
      name: title || "",
      city,
      start,
      end,
      color,
      preset,
      local,
      role: actor.role,
      person: actor.name,
    };
  }
  /** A new trip with its settings and an invitation for its first owner: all of it or nothing.
   *  @param {{config: object, owner: unknown, lang?: unknown, tokenHash: string}} o @returns {Promise<{ok: true, expires_at: number} | Failure>} */
  async create({ config, owner, lang, tokenHash }) {
    const { db } = this;
    const now = Date.now();
    if (this.open()) return fail("exists");
    /** A failure undoes the transaction. */
    const orUndo = (result) => {
      if ("error" in result) throw Object.assign(new Error(result.error), { failure: result });
      return result;
    };
    const host = /** @type {Actor} */ ({ ...HOST, role: "owner" });
    const body = /** @type {any} */ (config);
    let invite;
    try {
      invite = db.tx(() => {
        createTrip(db);
        orUndo(write(db, { actor: host, col: "trip", id: "config", mode: "create", body }));
        return orUndo(firstOwner(db, { now, name: owner, lang, tokenHash }));
      });
    } catch (e) {
      if (e.failure) return e.failure;
      throw e;
    }
    await this.ctx.storage.setAlarm(now + DAY_MS);
    return { ok: true, expires_at: invite.expires_at };
  }
  /** The first owner's invitation once more, when the answer of create() got lost: the earlier one stops working. Not
   *  once an owner has a passkey here. @param {{tokenHash: string}} o @returns {{ok: true, expires_at: number} | Failure} */
  firstLink({ tokenHash }) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    if (this.db.all("SELECT 1 FROM passkeys LIMIT 1").length)
      return fail("exists", "this trip was made and has its owner already");
    const invite = ownerInvite(this.db, { tokenHash, now: Date.now() });
    return "error" in invite ? invite : { ok: true, expires_at: invite.expires_at };
  }
  /** A new invitation for an owner, made by the host: for the named one, or the first. @param {{person?: string, tokenHash: string}} o */
  ownerLink(o) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    const invite = ownerInvite(this.db, { ...o, now: Date.now() });
    if ("error" in invite) return invite;
    this.broadcast({ type: "people" });
    return { person: { id: invite.person?.id, name: invite.person?.name }, expires_at: invite.expires_at };
  }
  /** Archive, delete, or bring back. The Registry calls this first and then keeps a copy; repeating it changes nothing.
   *  @param {string} status */
  async setStatus(status) {
    if (!this.open()) return fail("not_found");
    if (!STATUSES.includes(/** @type {any} */ (status)))
      return fail("invalid_argument", `status: one of ${STATUSES.join(", ")}`);
    const { db } = this;
    const now = Date.now();
    if (status !== getMeta(db, "status")) {
      if (getMeta(db, "erasing")) return fail("trip_deleted", "it can't be brought back any more: it is being erased");
      db.tx(() => {
        setMeta(db, "status", status);
        setMeta(db, "deleted_at", status === "deleted" ? now : null);
      });
      if (status !== "deleted")
        this.broadcast({ type: "status", status: /** @type {import("../../lib/schema.js").TripStatus} */ (status) });
      else for (const ws of this.ctx.getWebSockets()) sayAndClose(ws, 4010, "deleted");
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + DAY_MS);
    return { ok: true, deleted_at: Number(getMeta(db, "deleted_at")) || null };
  }
  /** Sign in with a code the Registry has used up. @param {Request} req @param {string} personId */
  async codeSignIn(req, personId) {
    return this.signIn((trip) => signInWithCode(req, { ...trip, personId }));
  }
  /** Sign in with a passkey, against a challenge the Registry has used up. @param {Request} req @param {any} response @param {import("../passkeys.js").Challenge} challenge */
  async passkeySignIn(req, response, challenge) {
    return this.signIn((trip) => signInWithPasskey(req, { ...trip, response, challenge }));
  }
  async signIn(how) {
    if (!this.open() || getMeta(this.db, "status") === "deleted") return fail("unauthorized");
    const signedIn = await how({ db: this.db, tripId: this.tripId, now: Date.now(), broadcast: this.broadcast });
    return signedIn || fail("unauthorized");
  }
  /** The trip list shows the title: the Registry has a copy. */
  tellName() {
    const { title } = this.config();
    if (title) this.ctx.waitUntil(this.registry.setName(this.tripId, title).catch((e) => console.error(e)));
  }

  /* ---------- the one alarm, once a day ---------- */
  async alarm() {
    const { db } = this;
    const now = Date.now();
    let exists;
    try {
      exists = this.open();
    } catch (e) {
      // data of a newer version: wait for its code
      console.error(e);
      await this.ctx.storage.setAlarm(now + DAY_MS);
      return;
    }
    if (!exists) return;
    await this.ctx.storage.setAlarm(now + DAY_MS); // first, so that an error below doesn't end the chain
    if (getMeta(db, "status") === "deleted" && Number(getMeta(db, "deleted_at")) <= now - TRASH_DAYS * DAY_MS) {
      setMeta(db, "erasing", now); // nothing waits between the check and this: from here on setStatus refuses to bring it back
      await this.registry.forget(this.tripId); // first: if this object is then not emptied, tomorrow's alarm does it
      this.opened = false;
      await this.ctx.storage.deleteAll(); // the alarm too
      return;
    }
    for (const purge of PURGES) {
      try {
        purge(db, now);
      } catch (e) {
        console.error(e);
      }
    }
    await this.reportToRegistry();
  }
  /** The Registry's copy, in case one of our messages to it got lost. */
  async reportToRegistry() {
    const { db } = this;
    const { title: name, city, start } = this.config();
    try {
      await this.registry.report(this.tripId, {
        name,
        city,
        start,
        status: getMeta(db, "status"),
        deletedAt: Number(getMeta(db, "deleted_at")) || null,
      });
    } catch (e) {
      console.error(e);
    }
  }
}
/** What the daily alarm cleans up. */
const PURGES = [purgeOps, purgeAccess, archive.purgeArchive, meet.purgeMeet, media.purgeUploads];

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
