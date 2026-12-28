// One trip: a Durable Object, named by the trip's id, that holds the trip's data, photos, people, sessions and sockets.
// Every request about the trip ends up here (worker/index.js forwards it). This file opens the database, checks who is
// asking and whether the trip takes changes, finds the route, and owns the one alarm. Beside it: live-sockets.js, and
// rates.js, how often a device may ask.
import { DurableObject } from "cloudflare:workers";
import { STATUSES, fail, parseToken } from "../../lib/schema.js";
import { DAY_MS } from "../../lib/util.js";
import { authenticate, deviceSession, renewCookie, signInWithCode, signInWithPasskey } from "../auth.js";
import { answer, refuse } from "../http.js";
import { join } from "../join.js";
import { GONE, errorAnswer } from "../mcp/common.js";
import { callTool, mcp } from "../mcp/server.js";
import { match, registryObject, table } from "../router.js";
import * as activity from "../routes/activity.js";
import * as admin from "../routes/admin.js";
import * as archive from "../routes/archive.js";
import * as attention from "../routes/attention.js";
import * as doc from "../routes/doc.js";
import * as docs from "../routes/docs.js";
import * as invites from "../routes/invites.js";
import * as live from "../routes/live.js";
import { manifestOf } from "../routes/manifest.js";
import * as me from "../routes/me.js";
import * as media from "../routes/media.js";
import * as meet from "../routes/meet.js";
import * as passkeys from "../routes/passkeys.js";
import * as people from "../routes/people.js";
import * as restore from "../routes/restore.js";
import * as slug from "../routes/slug.js";
import * as status from "../routes/status.js";
import * as undo from "../routes/undo.js";
import { tokenInPath } from "../tokens.js";
import { HOST, purgeAccess } from "./access-log.js";
import { doDb, getMeta, lockedBecause, setMeta } from "./db.js";
import { latelyIn, peopleCalled } from "./lately.js";
import { LiveSockets } from "./live-sockets.js";
import { createTrip, openTrip } from "./migrations.js";
import { addOwner, ownerInvite } from "./invites.js";
import { isHost } from "./people.js";
import { lookOf, numbersOf, peopleForHost } from "./numbers.js";
import { RATES, Rates } from "./rates.js";
import { addLanguages, fillNewTrip, otherLanguages, siteAssistant } from "./site-assistant.js";
import { deviceName, endOldHostVisits, endSessions, openHostVisit } from "./sessions.js";
import { purgeOps, read, write } from "./store.js";

/**
 * @typedef {import("../../lib/schema.js").Actor} Actor
 * @typedef {import("../../lib/schema.js").Ctx} Ctx
 * @typedef {import("../../lib/schema.js").Failure} Failure
 */
/** What a trip says about itself to a device that is signed in: for the list of trips on its home screen.
 *  @typedef {{id: string, status: string, name: string, renew: boolean, city?: string, start?: string, end?: string, color?: string, preset?: string, local?: object, role?: string, person?: string, visiting?: true}} Card visiting: it is the host, who isn't in the trip */

export { RATES };
export const TRASH_DAYS = 30; // a deleted trip can be brought back this long

/* ---------- routes ---------- */
/** Every route of a trip, under /t/<id>/api/. A new file in worker/routes/ is added here. */
export const ROUTES = table(
  ...[
    activity,
    admin,
    archive,
    attention,
    doc,
    docs,
    invites,
    live,
    me,
    media,
    meet,
    passkeys,
    people,
    restore,
    slug,
    status,
    undo,
  ].map((m) => m.routes),
);
/** What still works in an archived trip, and during an import, though it is not a GET: reading, your own access, and
 *  taking access away. The store refuses every change of a document then, whoever asks. */
const WORKS_WHEN_LOCKED = new Set([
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
  "POST status",
]);

/** One trip. Cloudflare makes the object when a request for its id comes, and lets it sleep when none do: nothing that
 *  matters may be only in memory. */
export class Trip extends DurableObject {
  /** How often each device and assistant asked: worker/trip/rates.js. */
  rates = new Rates();
  constructor(ctx, env) {
    super(ctx, env);
    this.db = doDb(ctx.storage);
    this.sockets = new LiveSockets(ctx, this.db);
  }
  /** Always set, because the object is always reached by name; also in alarms. */
  get tripId() {
    return /** @type {string} */ (this.ctx.id.name);
  }
  get registry() {
    return registryObject(this.env);
  }
  /** Whether there is such a trip (its tables brought up to date). Writes nothing when there isn't. */
  open() {
    return (this.opened ||= openTrip(this.db));
  }

  /**
   * Every request about this trip.
   * @param {Request} req
   */
  async fetch(req) {
    const { db, tripId } = this;
    const now = Date.now();
    const [, top, second, ...rest] = new URL(req.url).pathname.split("/");
    const exists = this.open();
    const isDeleted = () => getMeta(db, "status") === "deleted";
    if (top === "join") {
      const secret = parseToken(tokenInPath(second))?.secret || "";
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

  /**
   * What a route gets, but for the names in its path.
   * @param {Actor} actor @param {number} now
   * @returns {Ctx}
   */
  contextFor(actor, now) {
    return {
      db: this.db,
      actor,
      now,
      params: { tripId: this.tripId },
      broadcast: this.broadcast,
      env: this.env,
      registry: this.registry,
      accept: (hello, watches) => this.sockets.accept(actor, hello, watches),
      saveCode: (code) => this.registry.saveCode(code),
    };
  }

  /**
   * /mcp and /mcp/<token>.
   * @param {Request} req @param {Ctx} ctx
   */
  async callConnector(req, ctx) {
    const countAndCheck = () => this.rates.isOver("assistant", ctx.actor.id, ctx.now);
    return countAndCheck() ? refuse("rate_limited") : mcp(req, { ...ctx, countAndCheck });
  }

  /**
   * /t/<id>/api/<path>.
   * @param {Request} req @param {Ctx} ctx @param {string} path @param {string} status the trip's
   */
  async callRoute(req, ctx, path, status) {
    const found = match(ROUTES, req.method, path);
    if (found === "bad") return refuse("bad_path");
    if (!found) return refuse("not_found");
    const refused = this.refusal(req, ctx, found.key, status);
    if (refused) return answer(refused);
    const res = await found.handler(req, { ...ctx, params: { ...found.params, tripId: this.tripId } });
    return this.withRenewedCookie(req, ctx.actor, res);
  }

  /**
   * Why this request may not go on to its route: too many of them, or the trip takes no changes. Null: it may. It is
   * counted before the trip's state is looked at.
   * @param {Request} req @param {Ctx} ctx @param {string} route its key, "GET activity" @param {string} status
   */
  refusal(req, { db, actor, now }, route, status) {
    const who = actor.sessionId || actor.id;
    const isSearch = route === "GET activity" && /[?&](q|who|kind)=[^&]/.test(new URL(req.url).search);
    if (isSearch && this.rates.isOver("search", who, now)) return fail("rate_limited");
    if (req.method === "GET" || route === "POST pack") return null;
    if (this.rates.isOver("device", who, now)) return fail("rate_limited");
    const isImporting = !!getMeta(db, "importing");
    const continuesImport = status === "active" && (route === "POST import" || route === "POST import/token");
    if (!lockedBecause(db) || WORKS_WHEN_LOCKED.has(route) || continuesImport) return null;
    return fail("read_only", isImporting ? "an import into this trip has not finished" : "this trip is archived");
  }

  /**
   * The answer, now and then with the cookie once more, so that a device in use stays signed in. Sockets too: some days
   * a phone only opens the socket.
   * @param {Request} req @param {Actor & {renew?: boolean}} actor @param {Response} res
   */
  withRenewedCookie(req, actor, res) {
    const cookie = actor.renew && !res.headers.has("Set-Cookie") && renewCookie(req, this.tripId);
    if (!cookie) return res;
    const headers = new Headers(res.headers);
    headers.set("Set-Cookie", cookie);
    return new Response(res.body, { status: res.status, headers, webSocket: res.webSocket });
  }

  /** The trip's settings. */
  config() {
    return /** @type {any} */ (read(this.db, "trip", "config")?.data || {});
  }
  /** What a phone needs to install the trip as an app. */
  async manifest() {
    const listed = await this.registry.trip(this.tripId);
    return manifestOf({ tripId: this.tripId, slug: listed?.slug, config: this.config() });
  }

  /** Tell the open apps (LiveSockets.broadcast), and the Registry when the trip may have a new name or look.
   *  @type {Ctx["broadcast"]} */
  broadcast = (msg, filter) => {
    if (msg.type === "epoch" || (msg.type === "doc" && msg.col === "trip" && msg.id === "config")) this.tellName();
    // a socket that stayed open asks nobody: before it hears anything, see that it still may
    if (msg.type !== "kick") this.sockets.kickEnded(endOldHostVisits(this.db, Date.now()));
    this.sockets.broadcast(msg, filter);
  };
  // The runtime calls these three for the sockets that are open.
  webSocketMessage(ws, msg) {
    this.sockets.said(ws, msg);
  }
  webSocketClose() {
    this.sockets.presence(); // (the runtime answers the close itself)
  }
  webSocketError() {
    this.sockets.presence();
  }

  /* ---------- for the front door and the Registry (never reachable from outside) ---------- */
  /**
   * This trip in a few words for a device whose cookie works here; null otherwise. renew: send the cookie again.
   * @returns {Promise<Card | null>}
   */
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
      ...(isHost(actor) ? { visiting: true } : {}),
    };
  }
  /**
   * A new trip with its settings and an invitation for its first owner: all of it or nothing. start: what an assistant
   * of the site puts into it besides.
   * @param {{config: object, owner: unknown, lang?: unknown, tokenHash: string, start?: import("./site-assistant.js").Start}} o
   * @returns {Promise<{ok: true, expires_at: number} | Failure>}
   */
  async create({ config, owner, lang, tokenHash, start }) {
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
        const made = orUndo(addOwner(db, { now, name: owner, lang, tokenHash }));
        // The owner's language is one of the trip's, or it would open in English and so would its invitations.
        const languages = otherLanguages([lang ?? "en"]) || []; // (addOwner has refused what is no language)
        orUndo((start ? fillNewTrip(db, start, now) : addLanguages(db, host, languages)) || {});
        return made;
      });
    } catch (e) {
      if (e.failure) return e.failure;
      throw e;
    }
    await this.ctx.storage.setAlarm(now + DAY_MS);
    return { ok: true, expires_at: invite.expires_at };
  }
  /**
   * The first owner's invitation once more, when the answer of create() got lost: the earlier one stops working. Not
   * once an owner has a passkey here.
   * @param {{tokenHash: string}} o
   * @returns {{ok: true, expires_at: number} | Failure}
   */
  firstLink({ tokenHash }) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    if (this.db.all("SELECT 1 FROM passkeys LIMIT 1").length)
      return fail("exists", "this trip was made and has its owner already");
    const invite = ownerInvite(this.db, { tokenHash, now: Date.now() });
    return "error" in invite ? invite : { ok: true, expires_at: invite.expires_at };
  }
  /**
   * A new invitation for an owner, made by the host: for the named one, or the first.
   * @param {{person?: string, tokenHash: string}} o
   */
  ownerLink(o) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    const invite = ownerInvite(this.db, { ...o, now: Date.now() });
    if ("error" in invite) return invite;
    this.broadcast({ type: "people" });
    return { person: { id: invite.person?.id, name: invite.person?.name }, expires_at: invite.expires_at };
  }
  /** For the host's overview of all trips (worker/host/overview.js). */
  numbers() {
    if (!this.open()) return fail("not_found");
    return { numbers: numbersOf(this.db, Date.now()) };
  }
  /** For the host's page about this trip: the same, and its people. */
  details() {
    if (!this.open()) return fail("not_found");
    const isDeleted = getMeta(this.db, "status") === "deleted"; // nobody opens it then, so nobody sees its people either
    return { numbers: numbersOf(this.db, Date.now()), people: isDeleted ? null : peopleForHost(this.db) };
  }
  /** For the host's list of what happens in all trips (worker/host/activity.js). Nothing once the trip is deleted.
   *  @param {Parameters<typeof latelyIn>[1]} o */
  lately(o) {
    return this.open() && getMeta(this.db, "status") !== "deleted" ? latelyIn(this.db, o) : [];
  }
  /** For the host's search: the people here whose name has this in it. @param {string} q */
  peopleCalled(q) {
    return this.open() && getMeta(this.db, "status") !== "deleted" ? peopleCalled(this.db, q) : [];
  }
  /**
   * The host opens this trip without joining it: worker/host/visits.js.
   * @param {Request} req with the device's cookies @param {{tokenHash: string, passkeyAt: number}} o
   */
  async hostVisit(req, { tokenHash, passkeyAt }) {
    if (!this.open()) return fail("not_found");
    const { db, tripId } = this;
    const now = Date.now();
    const here = await deviceSession(db, req, { tripId, now });
    if (getMeta(db, "status") === "deleted") return fail("trip_deleted");
    const device = deviceName(req.headers.get("User-Agent"));
    return db.tx(() => openHostVisit(db, { here, hash: tokenHash, device, now, passkeyAt }));
  }
  /** The host's visits here end, on all their devices. */
  endHostVisits() {
    if (!this.open()) return;
    this.broadcast({ type: "kick", sids: endSessions(this.db, HOST.id, Date.now()) });
  }
  /**
   * The host becomes one of this trip's people, an owner: an invitation for them. The list of people and the history
   * show it.
   * @param {{name: unknown, lang?: unknown, tokenHash: string}} o
   */
  hostJoins(o) {
    if (!this.open()) return fail("not_found");
    const locked = lockedBecause(this.db);
    if (locked) return fail(locked);
    const invite = addOwner(this.db, { ...o, now: Date.now() });
    if ("error" in invite) return invite;
    this.broadcast({ type: "people" });
    return { person: { id: invite.person?.id, name: invite.person?.name }, expires_at: invite.expires_at };
  }
  /**
   * One tool call of an assistant of the whole site: worker/mcp/site.js, which has checked its token. The first one makes
   * it a person of this trip, whom everybody sees and an owner can remove.
   * @param {{assistant: import("./site-assistant.js").Connector, tool: string, args: unknown, url: string}} o
   * @returns {Promise<import("../mcp/common.js").Answer | null>} null: there is no such tool
   */
  async assistantCall({ assistant, tool, args, url }) {
    const { db } = this;
    const now = Date.now();
    if (!this.open() || getMeta(db, "status") === "deleted") return errorAnswer("trip_deleted: this trip was deleted");
    const here = siteAssistant(db, assistant, now);
    if ("error" in here) return errorAnswer(here.error === "unauthorized" ? GONE : `${here.error}: ${here.message}`);
    if (here.isNew) this.broadcast({ type: "people" });
    const actor = /** @type {import("../mcp/common.js").Assistant} */ ({ ...here.actor, tokenHash: here.actor.id });
    const countAndCheck = () => this.rates.isOver("assistant", actor.id, now);
    const ctx = { ...this.contextFor(actor, now), countAndCheck, url };
    return callTool(tool, args, ctx, true);
  }
  /**
   * Archive, delete, or bring back. The Registry calls this first and then keeps a copy; repeating it changes nothing.
   * @param {string} status
   */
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
      else this.sockets.closeAll(4010, "deleted");
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + DAY_MS);
    return { ok: true, deleted_at: Number(getMeta(db, "deleted_at")) || null };
  }
  /**
   * Sign in with a code the Registry has used up.
   * @param {Request} req @param {string} personId
   */
  async codeSignIn(req, personId) {
    return this.signIn((trip) => signInWithCode(req, { ...trip, personId }));
  }
  /**
   * Sign in with a passkey, against a challenge the Registry has used up.
   * @param {Request} req @param {any} response @param {import("../passkeys.js").Challenge} challenge
   */
  async passkeySignIn(req, response, challenge) {
    return this.signIn((trip) => signInWithPasskey(req, { ...trip, response, challenge }));
  }
  async signIn(how) {
    if (!this.open() || getMeta(this.db, "status") === "deleted") return fail("unauthorized");
    const signedIn = await how({ db: this.db, tripId: this.tripId, now: Date.now(), broadcast: this.broadcast });
    return signedIn || fail("unauthorized");
  }
  /** The site's list shows the title, the dates and a picture: the Registry has a copy. */
  tellName() {
    const config = this.config();
    if (config.title)
      this.ctx.waitUntil(
        this.registry.setName(this.tripId, config.title, lookOf(config)).catch((e) => console.error(e)),
      );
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
    this.broadcast({ type: "kick", sids: endOldHostVisits(db, now) });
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
    const config = this.config();
    const { title: name, city, start } = config;
    try {
      await this.registry.report(this.tripId, {
        name,
        city,
        start,
        status: getMeta(db, "status"),
        deletedAt: Number(getMeta(db, "deleted_at")) || null,
        look: lookOf(config),
      });
    } catch (e) {
      console.error(e);
    }
  }
}
/** What the daily alarm cleans up. */
const PURGES = [purgeOps, purgeAccess, archive.purgeArchive, meet.purgeMeet, media.purgeUploads];
