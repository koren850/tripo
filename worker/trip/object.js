// One trip: a Durable Object, named by the trip's id, that holds the trip's data, photos, people, sessions and sockets.
// Every request about the trip ends up here (worker/index.js forwards it). This file opens the database, checks who is
// asking and whether the trip takes changes, finds the route, and owns the sockets and the one alarm.
import { DurableObject } from "cloudflare:workers";
import { BRAND } from "../../lib/brand.js";
import { STATUSES, actingRole, fail } from "../../lib/schema.js";
import { authenticate, join, renewCookie, signInWithCode, signInWithPasskey } from "../auth.js";
import { answer } from "../http.js";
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

/** @typedef {import("../../lib/schema.js").Client} Client */
/** @typedef {import("../../lib/schema.js").Failure} Failure */
/** @typedef {{id: string, status: string, name: string, renew: boolean, city?: string, start?: string, end?: string, color?: string, preset?: string, local?: object, role?: string, person?: string}} Card */

const DAY = 86_400_000;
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
const ALWAYS =
  /^(POST pack|POST me|DELETE me|POST me\/code|POST passkeys(\/options|\/confirm)?|DELETE passkeys\/.+|POST admin\/lockdown|DELETE (people|invites)\/.+|POST people\/[^/]+\/signout)$/;

/** One trip. Cloudflare makes the object when a request for its id comes, and lets it sleep when none do: nothing that matters may be only in memory. */
export class Trip extends DurableObject {
  /** Counts for RATES. Lost when the object sleeps, which is fine: what never stops asking keeps it awake.
   *  @type {Map<string, {n: number, until: number}>} */
  counts = new Map();
  constructor(ctx, env) {
    super(ctx, env);
    this.db = doDb(ctx.storage);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong")); // without waking the object
  }
  get tripId() {
    return /** @type {string} */ (this.ctx.id.name);
  } // set, because it is always reached by name; also in alarms
  get registry() {
    return this.env.REGISTRY.get(this.env.REGISTRY.idFromName("registry"));
  }
  /** Whether there is such a trip (its tables brought up to date). Writes nothing when there isn't. */
  open() {
    return (this.opened ||= openTrip(this.db));
  }

  /** @param {Request} req */
  async fetch(req) {
    const { db, tripId } = this;
    const now = Date.now();
    const { pathname } = new URL(req.url);
    const [, top, , ...rest] = pathname.split("/");
    const exists = this.open();
    const deleted = () => getMeta(db, "status") === "deleted";
    if (top === "join") {
      const r = {
        tripId,
        secret: (pathname.split("/")[2] || "").split(/~|%7e/i)[1] || "",
        now,
        broadcast: this.broadcast,
      };
      return join(req, { db: exists && !deleted() ? db : null, env: this.env, ...r });
    }
    if (!exists) return answer(fail("not_found"));
    if (deleted()) return answer(fail("trip_deleted"));
    const actor = await authenticate(db, req, { tripId, now });
    const status = getMeta(db, "status"); // after the wait: it may have been deleted meanwhile
    if (status === "deleted") return answer(fail("trip_deleted"));
    if (!actor) return answer(fail("unauthorized"));

    const ctx = {
      db,
      actor,
      now,
      params: { tripId },
      broadcast: this.broadcast,
      env: this.env,
      registry: this.registry,
      accept: (hello, watches) => this.accept(actor, hello, watches),
      saveCode: (c) => this.registry.saveCode(c),
    };
    let res;
    if (top === "mcp") {
      const tooMany = () => this.tooMany("assistant", actor.id, now);
      if (tooMany()) return answer(fail("rate_limited"));
      return mcp(req, { ...ctx, tooMany });
    } else if (rest[0] === "manifest.webmanifest" && rest.length === 1 && req.method === "GET") {
      res = await this.manifest();
    } else {
      if (rest[0] !== "api") return answer(fail("not_found"));
      const path = rest.slice(1).join("/");
      const found = match(ROUTES, req.method, path);
      if (found === "bad") return answer(fail("bad_path"));
      if (!found) return answer(fail("not_found"));
      const what = `${req.method} ${path}`;
      if (
        what === "GET activity" &&
        /[?&](q|who|kind)=[^&]/.test(new URL(req.url).search) &&
        this.tooMany("search", actor.sessionId || actor.id, now)
      )
        return answer(fail("rate_limited"));
      if (req.method !== "GET" && what !== "POST pack") {
        if (this.tooMany("device", actor.sessionId || actor.id, now)) return answer(fail("rate_limited"));
        const importing = !!getMeta(db, "importing");
        if (
          (status !== "active" || importing) &&
          !ALWAYS.test(what) &&
          !(status === "active" && /^POST import(\/token)?$/.test(what))
        )
          return answer(
            fail("read_only", importing ? "an import into this trip has not finished" : "this trip is archived"),
          );
      }
      res = await found.handler(req, { ...ctx, params: { ...found.params, tripId } });
    }
    const cookie = actor.renew && !res.headers.has("Set-Cookie") && renewCookie(req, tripId);
    if (!cookie) return res;
    const headers = new Headers(res.headers);
    headers.set("Set-Cookie", cookie);
    return new Response(res.body, { status: res.status, headers, webSocket: res.webSocket }); // sockets too: some days a phone only opens the socket
  }

  /** Count one more. @param {keyof typeof RATES} kind @param {string} who @param {number} now */
  tooMany(kind, who, now) {
    const over = (span, ms) => {
      const key = `${kind} ${span} ${who}`;
      let c = this.counts.get(key);
      if (!c || c.until <= now) {
        if (this.counts.size > 500) for (const [k, old] of this.counts) if (old.until <= now) this.counts.delete(k);
        this.counts.set(key, (c = { n: 0, until: now + ms }));
      }
      return ++c.n > RATES[kind][span];
    };
    return over("minute", 60_000) || over("day", DAY); // what the minute refuses doesn't count for the day
  }

  config() {
    return /** @type {any} */ (read(this.db, "trip", "config")?.data || {});
  }
  /** The installed app: its name is the trip's. The id never changes, so a new address is not a second app. */
  async manifest() {
    const c = this.config();
    const at = await this.registry.trip(this.tripId);
    const page = at ? `/${at.slug}/` : "/";
    const name = c.title || BRAND.name;
    const icon = (n, purpose) => ({
      src: `/icon-${purpose === "maskable" ? "maskable-" : ""}${n}.png`,
      sizes: `${n}x${n}`,
      type: "image/png",
      purpose,
    });
    return Response.json(
      {
        id: `/t/${this.tripId}/`,
        name,
        short_name: (c.city || name).slice(0, 12),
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
  accept(actor, hello, watches) {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ personId: actor.id, role: actor.role, sessionId: actor.sessionId, people: watches });
    server.send(JSON.stringify({ type: "hello", ...hello }));
    this.presence();
    return new Response(null, { status: 101, webSocket: client });
  }
  /** Tell the open apps. "kick" is not sent: it closes those sessions' sockets. "people" goes only to those that show people. */
  broadcast = (msg, filter = msg.type === "people" ? (c) => c.people : undefined) => {
    if (msg.type === "kick") {
      for (const ws of this.ctx.getWebSockets())
        if (msg.sids?.includes(ws.deserializeAttachment()?.sessionId)) bye(ws, 4001, "signedout");
      return this.presence();
    }
    if (msg.type === "epoch" || (msg.type === "doc" && msg.col === "trip" && msg.id === "config")) this.tellName();
    const text = JSON.stringify(msg);
    const roles = filter && this.roles();
    for (const ws of this.ctx.getWebSockets()) {
      if (!filter || filter({ ...ws.deserializeAttachment(), ...roles[ws.deserializeAttachment()?.sessionId] }))
        send(ws, text);
    }
  };
  /** Who each session is now: the role (or an import, the id) may have changed since its socket opened. */
  roles() {
    return Object.fromEntries(
      this.db
        .all(
          "SELECT s.id, s.passkey_at, p.id AS person, p.role FROM sessions s JOIN people p ON p.id = s.person_id WHERE s.revoked_at IS NULL",
        )
        .map((/** @type {any} */ r) => [r.id, { personId: r.person, role: actingRole(r, r) }]),
    );
  }
  /** Who is here now, for the apps that show people. */
  presence() {
    const open = this.ctx.getWebSockets().filter((ws) => ws.readyState === WebSocket.OPEN);
    const now = open.map((ws) => ws.deserializeAttachment());
    if (!now.some((a) => a?.people)) return;
    const roles = this.roles();
    const uniq = (list) => [...new Set(list.filter(Boolean))];
    const text = JSON.stringify({
      type: "presence",
      online: uniq(now.map((a) => roles[a?.sessionId]?.personId)),
      devices: uniq(now.map((a) => a?.sessionId)),
    });
    open.forEach((ws, i) => {
      if (now[i]?.people) send(ws, text);
    });
  }
  webSocketMessage(ws, msg) {
    if (msg !== "people:on" && msg !== "people:off") return void ws.close(1008, "unexpected message");
    ws.serializeAttachment({ ...ws.deserializeAttachment(), people: msg === "people:on" });
    this.presence();
  }
  webSocketClose() {
    this.presence();
  } // the runtime answers the close itself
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
    const actor = await authenticate(db, new Request(`https://trip/t/${tripId}/`, { headers: { Cookie: cookies } }), {
      tripId,
      now: Date.now(),
    });
    if (!actor) return null;
    const c = this.config();
    const renew = !!actor.renew;
    if (status === "deleted") return { id: tripId, status, name: "", renew };
    return {
      id: tripId,
      renew,
      status,
      name: c.title || "",
      city: c.city,
      start: c.start,
      end: c.end,
      color: c.color,
      preset: c.preset,
      local: c.local,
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
    const need = (r) => {
      if ("error" in r) throw Object.assign(new Error(r.error), { failure: r });
      return r;
    };
    let invite;
    try {
      invite = db.tx(() => {
        createTrip(db);
        need(
          write(db, {
            actor: { ...HOST, role: "owner" },
            col: "trip",
            id: "config",
            mode: "create",
            body: /** @type {any} */ (config),
          }),
        );
        return need(firstOwner(db, { now, name: owner, lang, tokenHash }));
      });
    } catch (e) {
      if (e.failure) return e.failure;
      throw e;
    }
    await this.ctx.storage.setAlarm(now + DAY);
    return { ok: true, expires_at: invite.expires_at };
  }
  /** The first owner's invitation once more, when the answer of create() got lost: the earlier one stops working. Not
   *  once an owner has a passkey here. @param {{tokenHash: string}} o @returns {{ok: true, expires_at: number} | Failure} */
  firstLink({ tokenHash }) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    if (this.db.all("SELECT 1 FROM passkeys LIMIT 1").length)
      return fail("exists", "this trip was made and has its owner already");
    const r = ownerInvite(this.db, { tokenHash, now: Date.now() });
    return "error" in r ? r : { ok: true, expires_at: r.expires_at };
  }
  /** @param {{person?: string, tokenHash: string}} o */
  ownerLink(o) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    const r = ownerInvite(this.db, { ...o, now: Date.now() });
    if ("error" in r) return r;
    this.broadcast({ type: "people" });
    return { person: { id: r.person?.id, name: r.person?.name }, expires_at: r.expires_at };
  }
  /** Archive, delete, or bring back. The Registry calls this first and then keeps a copy; repeating it changes nothing.
   *  @param {string} status */
  async setStatus(status) {
    if (!this.open()) return fail("not_found");
    if (!STATUSES.includes(/** @type {any} */ (status)))
      return fail("invalid_argument", `status: one of ${STATUSES.join(", ")}`);
    const { db } = this;
    const old = getMeta(db, "status");
    const now = Date.now();
    if (status !== old) {
      if (getMeta(db, "erasing")) return fail("trip_deleted", "it can't be brought back any more: it is being erased");
      db.tx(() => {
        setMeta(db, "status", status);
        setMeta(db, "deleted_at", status === "deleted" ? now : null);
      });
      if (status !== "deleted") this.broadcast({ type: "status", status });
      else for (const ws of this.ctx.getWebSockets()) bye(ws, 4010, "deleted");
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + DAY);
    return { ok: true, deleted_at: Number(getMeta(db, "deleted_at")) || null };
  }
  /** Sign in with a code the Registry has used up. @param {Request} req @param {string} personId */
  async codeSignIn(req, personId) {
    return this.signIn((o) => signInWithCode(req, { ...o, personId }));
  }
  /** Sign in with a passkey, against a challenge the Registry has used up. @param {Request} req @param {any} response @param {import("../passkeys.js").Challenge} challenge */
  async passkeySignIn(req, response, challenge) {
    return this.signIn((o) => signInWithPasskey(req, { ...o, response, challenge }));
  }
  async signIn(how) {
    if (!this.open() || getMeta(this.db, "status") === "deleted") return fail("unauthorized");
    return (
      (await how({ db: this.db, tripId: this.tripId, now: Date.now(), broadcast: this.broadcast })) ||
      fail("unauthorized")
    );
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
      console.error(e);
      await this.ctx.storage.setAlarm(now + DAY);
      return;
    } // data of a newer version: wait for its code
    if (!exists) return;
    await this.ctx.storage.setAlarm(now + DAY); // first, so that an error below doesn't end the chain
    if (getMeta(db, "status") === "deleted" && Number(getMeta(db, "deleted_at")) <= now - TRASH_DAYS * DAY) {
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
    // The Registry's copy, in case one of our messages to it got lost.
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
const PURGES = [purgeOps, purgeAccess, archive.purgeArchive, meet.purgeMeet, media.purgeUploads];

function send(ws, text) {
  try {
    ws.send(text);
  } catch {
    /* it is closing */
  }
}
/** Say why before closing: some clients see the close itself only seconds later. */
function bye(ws, code, type) {
  try {
    ws.send(JSON.stringify({ type }));
    ws.close(code, type);
  } catch {
    /* gone already */
  }
}
