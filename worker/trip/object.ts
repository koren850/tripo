// One trip: a Durable Object, named by the trip's id, that holds the trip's data, photos, people, sessions and sockets.
// Every request about the trip ends up here (worker/index.ts forwards it). This file opens the database, checks who is
// asking and whether the trip takes changes, finds the route, and owns the one alarm. Beside it: live-sockets.ts, and
// rates.ts, how often a device may ask.
import type { Env } from "../index.ts";
import type { Challenge } from "../passkeys.ts";
import { DurableObject } from "cloudflare:workers";
import {
  type DB,
  type Actor,
  type Ctx,
  type Failure,
  type TripStatus,
  STATUSES,
  fail,
  parseToken,
} from "../../lib/schema.ts";
import { DAY_MS } from "../../lib/util.ts";
import { authenticate, deviceSession, renewCookie, signInWithCode, signInWithPasskey } from "../auth.ts";
import { answer, refuse } from "../http.ts";
import { join } from "../join.ts";
import { type Answer, type Assistant, GONE, errorAnswer } from "../mcp/common.ts";
import { callTool, mcp } from "../mcp/server.ts";
import { match, registryObject, table } from "../router.ts";
import * as activity from "../routes/activity.ts";
import * as admin from "../routes/admin.ts";
import * as archive from "../routes/archive.ts";
import * as attention from "../routes/attention.ts";
import * as doc from "../routes/doc.ts";
import * as docs from "../routes/docs.ts";
import * as invites from "../routes/invites.ts";
import * as live from "../routes/live.ts";
import { manifestOf } from "../routes/manifest.ts";
import * as me from "../routes/me.ts";
import * as media from "../routes/media.ts";
import * as meet from "../routes/meet.ts";
import * as passkeys from "../routes/passkeys.ts";
import * as people from "../routes/people.ts";
import * as restore from "../routes/restore.ts";
import * as slug from "../routes/slug.ts";
import * as status from "../routes/status.ts";
import * as undo from "../routes/undo.ts";
import { tokenInPath } from "../tokens.ts";
import { HOST, purgeAccess } from "./access-log.ts";
import { doDb, getMeta, lockedBecause, setMeta } from "./db.ts";
import { latelyIn, peopleCalled } from "./lately.ts";
import { LiveSockets } from "./live-sockets.ts";
import { createTrip, openTrip } from "./migrations.ts";
import { addOwner, ownerInvite } from "./invites.ts";
import { isHost } from "./people.ts";
import { lookOf, numbersOf, peopleForHost } from "./numbers.ts";
import { RATES, Rates } from "./rates.ts";
import {
  type Connector,
  type Start,
  addLanguages,
  fillNewTrip,
  otherLanguages,
  siteAssistant,
} from "./site-assistant.ts";
import {
  deviceName,
  endIdleSessions,
  endOldHostVisits,
  introduce,
  leaveVisits,
  openHostVisit,
  visitorWas,
} from "./sessions.ts";
import { purgeOps, read, write } from "./store.ts";

/** What a trip says about itself to a device that is signed in: for the list of trips on its home screen.
 *  visiting: it is the host, who isn't in the trip on this device */
export type Card = {
  id: string;
  status: string;
  name: string;
  renew: boolean;
  city?: string;
  start?: string;
  end?: string;
  color?: string;
  preset?: string;
  local?: object;
  role?: string;
  person?: string;
  visiting?: true;
};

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
  "DELETE me/visit",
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
export class Trip extends DurableObject<Env> {
  /** How often each device and assistant asked: worker/trip/rates.ts. */
  rates: Rates;
  db: DB;
  sockets: LiveSockets;
  /** Whether the tables are there and up to date: known once somebody asked. */
  opened?: boolean;
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.db = doDb(ctx.storage);
    this.rates = new Rates(this.db);
    this.sockets = new LiveSockets(ctx, this.db);
  }
  /** Always set, because the object is always reached by name; also in alarms. */
  get tripId() {
    return this.ctx.id.name as string;
  }
  get registry() {
    return registryObject(this.env);
  }
  /** Whether there is such a trip (its tables brought up to date). Writes nothing when there isn't. */
  open() {
    return (this.opened ||= openTrip(this.db));
  }

  /** Every request about this trip. */
  async fetch(req: Request) {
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
    return this.callRoute(req, ctx, rest.slice(1).join("/"), status as string);
  }

  /** What a route gets, but for the names in its path. */
  contextFor(actor: Actor, now: number): Ctx {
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

  /** /mcp and /mcp/<token>. */
  async callConnector(req: Request, ctx: Ctx) {
    const countAndCheck = (n = 1) => this.rates.isOver("assistant", ctx.actor.id, ctx.now, n);
    return countAndCheck() ? refuse("rate_limited") : mcp(req, { ...ctx, countAndCheck });
  }

  /**
   * /t/<id>/api/<path>.
   * @param status the trip's
   */
  async callRoute(req: Request, ctx: Ctx, path: string, status: string) {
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
   * @param route its key, "GET activity"
   */
  refusal(req: Request, { db, actor, now }: Ctx, route: string, status: string) {
    const who = actor.sessionId || actor.id;
    const isSearch = route === "GET activity" && /[?&](q|who|kind)=[^&]/.test(new URL(req.url).search);
    if (isSearch && this.rates.isOver("search", who, now)) return fail("rate_limited");
    if (req.method === "GET" || route === "POST pack")
      return route !== "GET blob/:id" && this.rates.isOver("read", who, now) ? fail("rate_limited") : null;
    if (this.rates.isOver("device", who, now)) return fail("rate_limited");
    const isImporting = !!getMeta(db, "importing");
    const continuesImport = status === "active" && (route === "POST import" || route === "POST import/token");
    if (!lockedBecause(db) || WORKS_WHEN_LOCKED.has(route) || continuesImport) return null;
    return fail("read_only", isImporting ? "an import into this trip has not finished" : "this trip is archived");
  }

  /**
   * The answer, now and then with the cookie once more, so that a device in use stays signed in. Sockets too: some days
   * a phone only opens the socket.
   */
  withRenewedCookie(req: Request, actor: Actor & { renew?: boolean }, res: Response) {
    const cookie = actor.renew && !res.headers.has("Set-Cookie") && renewCookie(req, this.tripId);
    if (!cookie) return res;
    const headers = new Headers(res.headers);
    headers.set("Set-Cookie", cookie);
    return new Response(res.body, { status: res.status, headers, webSocket: res.webSocket });
  }

  /** The trip's settings. */
  config() {
    return (read(this.db, "trip", "config")?.data || {}) as any;
  }
  /** What a phone needs to install the trip as an app. */
  async manifest() {
    const listed = await this.registry.trip(this.tripId);
    return manifestOf({ tripId: this.tripId, slug: listed?.slug, config: this.config() });
  }

  /** Tell the open apps (LiveSockets.broadcast), and the Registry when the trip may have a new name or look. */
  broadcast: Ctx["broadcast"] = (msg, filter) => {
    if (msg.type === "epoch" || (msg.type === "doc" && msg.col === "trip" && msg.id === "config")) this.tellName();
    // a socket that stayed open asks nobody: before it hears anything, see that it still may
    if (msg.type !== "kick") this.closeVisits(endOldHostVisits(this.db, Date.now()));
    this.sockets.broadcast(msg, filter);
  };
  // The runtime calls these three for the sockets that are open.
  webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    this.sockets.said(ws, msg);
  }
  webSocketClose() {
    this.sockets.presence(); // (the runtime answers the close itself)
  }
  webSocketError() {
    this.sockets.presence();
  }

  /* ---------- for the front door and the Registry (never reachable from outside) ---------- */
  /** This trip in a few words for a device whose cookie works here; null otherwise. renew: send the cookie again. */
  async card(cookies: string): Promise<Card | null> {
    if (!this.open()) return null;
    const { db, tripId } = this;
    const status = getMeta(db, "status");
    const req = new Request(`https://trip/t/${tripId}/`, { headers: { Cookie: cookies } });
    const actor = await authenticate(db, req, { tripId, now: Date.now() });
    if (!actor) return null;
    const { title, city, start, end, color, preset, local } = this.config();
    const renew = !!actor.renew;
    if (status === "deleted") return { id: tripId, status, name: "", renew };
    const was = isHost(actor) ? visitorWas(db, actor.sessionId) : undefined; // (the trip is theirs all the same)
    return {
      id: tripId,
      renew,
      status: status as string,
      name: title || "",
      city,
      start,
      end,
      color,
      preset,
      local,
      role: was?.role ?? actor.role,
      person: was?.name ?? actor.name,
      ...(isHost(actor) && !was ? { visiting: true } : {}),
    };
  }
  /**
   * A new trip with its settings and an invitation for its first owner: all of it or nothing. start: what an assistant
   * of the site puts into it besides.
   */
  async create({
    config,
    owner,
    lang,
    tokenHash,
    start,
  }: {
    config: object;
    owner: unknown;
    lang?: unknown;
    tokenHash: string;
    start?: Start;
  }): Promise<{ ok: true; expires_at: number } | Failure> {
    const { db } = this;
    const now = Date.now();
    if (this.open()) return fail("exists");
    /** A failure undoes the transaction. */
    const orUndo = <T extends object>(result: T): Exclude<T, Failure> => {
      if ("error" in result) throw Object.assign(new Error(result.error as string), { failure: result });
      return result as Exclude<T, Failure>;
    };
    const host = { ...HOST, role: "owner" } as Actor;
    const body = config as any;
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
    } catch (e: any) {
      if (e.failure) return e.failure;
      throw e;
    }
    await this.ctx.storage.setAlarm(now + DAY_MS);
    return { ok: true, expires_at: invite.expires_at };
  }
  /**
   * The first owner's invitation once more, when the answer of create() got lost: the earlier one stops working. Not
   * once an owner has a passkey here.
   */
  firstLink({ tokenHash }: { tokenHash: string }): { ok: true; expires_at: number } | Failure {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    if (this.db.all("SELECT 1 FROM passkeys LIMIT 1").length)
      return fail("exists", "this trip was made and has its owner already");
    const invite = ownerInvite(this.db, { tokenHash, now: Date.now() });
    return "error" in invite ? invite : { ok: true, expires_at: invite.expires_at };
  }
  /** A new invitation for an owner, made by the host: for the named one, or the first. */
  ownerLink(o: { person?: string; tokenHash: string }) {
    if (!this.open()) return fail("not_found");
    if (getMeta(this.db, "status") === "deleted") return fail("trip_deleted");
    const invite = ownerInvite(this.db, { ...o, now: Date.now() });
    if ("error" in invite) return invite;
    this.broadcast({ type: "people" });
    return { person: { id: invite.person?.id, name: invite.person?.name }, expires_at: invite.expires_at };
  }
  /** For the host's overview of all trips (worker/host/overview.ts). */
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
  /** For the host's list of what happens in all trips (worker/host/activity.ts). Nothing once the trip is deleted. */
  lately(o: Parameters<typeof latelyIn>[1]) {
    return this.open() && getMeta(this.db, "status") !== "deleted" ? latelyIn(this.db, o) : [];
  }
  /** For the host's search: the people here whose name has this in it. */
  peopleCalled(q: string) {
    return this.open() && getMeta(this.db, "status") !== "deleted" ? peopleCalled(this.db, q) : [];
  }
  /**
   * The host opens this trip without joining it: worker/host/visits.ts.
   * @param req with the device's cookies
   */
  async hostVisit(
    req: Request,
    { tokenHash, passkeyAt, manage }: { tokenHash: string; passkeyAt: number; manage?: boolean },
  ) {
    if (!this.open()) return fail("not_found");
    const { db, tripId } = this;
    const now = Date.now();
    const here = await deviceSession(db, req, { tripId, now });
    if (getMeta(db, "status") === "deleted") return fail("trip_deleted");
    const device = deviceName(req.headers.get("User-Agent"));
    const visit = db.tx(() => openHostVisit(db, { here, hash: tokenHash, device, now, passkeyAt, manage }));
    if (here && visit.isNew) this.sockets.reconnect([here.session.id]); // (another tab of theirs, still open as the person)
    return visit;
  }
  /** The host's visits here end, on all their devices. */
  endHostVisits() {
    if (!this.open()) return;
    this.closeVisits(this.db.tx(() => leaveVisits(this.db, Date.now())));
  }
  /** After visits ended: the devices that are signed out hear so; the others connect again, as who they are now. */
  private closeVisits({ ended, back }: ReturnType<typeof leaveVisits>) {
    this.sockets.kickEnded(ended);
    this.sockets.reconnect(back);
  }
  /**
   * The host becomes one of this trip's people, an owner: an invitation for them. The list of people and the history
   * show it.
   */
  hostJoins(o: { name: unknown; lang?: unknown; tokenHash: string }) {
    if (!this.open()) return fail("not_found");
    const locked = lockedBecause(this.db);
    if (locked) return fail(locked);
    const invite = addOwner(this.db, { ...o, now: Date.now() });
    if ("error" in invite) return invite;
    if (invite.person) introduce((message) => this.broadcast(message), invite.person);
    this.broadcast({ type: "people" });
    return { person: { id: invite.person?.id, name: invite.person?.name }, expires_at: invite.expires_at };
  }
  /**
   * One tool call of an assistant of the whole site: worker/mcp/site.ts, which has checked its token. The first one
   * makes it a person of this trip, whom everybody sees and an owner can remove.
   *
   * @returns null: there is no such tool
   */
  async assistantCall({
    assistant,
    tool,
    args,
    url,
  }: {
    assistant: Connector;
    tool: string;
    args: unknown;
    url: string;
  }): Promise<Answer | null> {
    const { db } = this;
    const now = Date.now();
    if (!this.open() || getMeta(db, "status") === "deleted") return errorAnswer("trip_deleted: this trip was deleted");
    const here = siteAssistant(db, assistant, now);
    if ("error" in here) return errorAnswer(here.error === "unauthorized" ? GONE : `${here.error}: ${here.message}`);
    if (here.isNew) this.broadcast({ type: "people" });
    const actor = { ...here.actor, tokenHash: here.actor.id } as Assistant;
    const countAndCheck = (n = 1) => this.rates.isOver("assistant", actor.id, now, n);
    const ctx = { ...this.contextFor(actor, now), countAndCheck, url };
    return callTool(tool, args, ctx, true);
  }
  /**
   * Archive, delete, or bring back. The Registry calls this first and then keeps a copy; repeating it changes nothing.
   */
  async setStatus(status: string) {
    if (!this.open()) return fail("not_found");
    if (!STATUSES.includes(status as any)) return fail("invalid_argument", `status: one of ${STATUSES.join(", ")}`);
    const { db } = this;
    const now = Date.now();
    if (status !== getMeta(db, "status")) {
      if (getMeta(db, "erasing")) return fail("trip_deleted", "it can't be brought back any more: it is being erased");
      db.tx(() => {
        setMeta(db, "status", status);
        setMeta(db, "deleted_at", status === "deleted" ? now : null);
      });
      if (status !== "deleted") this.broadcast({ type: "status", status: status as TripStatus });
      else this.sockets.closeAll(4010, "deleted");
    }
    if ((await this.ctx.storage.getAlarm()) === null) await this.ctx.storage.setAlarm(now + DAY_MS);
    return { ok: true, deleted_at: Number(getMeta(db, "deleted_at")) || null };
  }
  /** Sign in with a code the Registry has used up. */
  async codeSignIn(req: Request, personId: string) {
    return this.signIn((trip) => signInWithCode(req, { ...trip, personId }));
  }
  /** Sign in with a passkey, against a challenge the Registry has used up. */
  async passkeySignIn(req: Request, response: any, challenge: Challenge) {
    return this.signIn((trip) => signInWithPasskey(req, { ...trip, response, challenge }));
  }
  async signIn<T>(how: (trip: Omit<Parameters<typeof signInWithCode>[1], "personId">) => Promise<T>) {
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
    this.closeVisits(endOldHostVisits(db, now));
    this.sockets.kickEnded(endIdleSessions(db, now));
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
        status: getMeta(db, "status") as string,
        deletedAt: Number(getMeta(db, "deleted_at")) || null,
        look: lookOf(config),
      });
    } catch (e) {
      console.error(e);
    }
  }
}
/** What the daily alarm cleans up. */
const PURGES = [purgeOps, purgeAccess, Rates.purge, archive.purgeArchive, meet.purgeMeet, media.purgeUploads];
