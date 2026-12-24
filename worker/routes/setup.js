// The host: whoever runs this install. Runs inside the Registry. The rules: docs/CONTRACTS.md, "Signing in"; the routes: docs/API.md.
//   GET    /setup                       the host's page (setup-page.js): works before anything else does
//   POST   /setup {secret}              a session that can only create a host passkey. Each secret makes one:
//                                      after that setup is closed, until whoever runs the site sets another secret on Cloudflare
//   GET    /api/host                    {passkey?: "create" | "confirm", fresh, log?} · DELETE: sign out this device
//   *      /api/host/passkeys…          as in a trip (worker/routes/passkeys.js)
//   GET    /api/trips                   {trips: [{id, slug, name, status, created_at, deleted_at}]}
//   POST   /api/trips {name, slug?, owner?, lang?, config?}  an empty trip → {id, slug, join, expires_at}; owner: the first owner's name.
//                                      With x-op-id a repeat answers with the trip it made, and a new invitation
//   PATCH  /api/trips/:id {status}      archive, or bring back · DELETE (fresh): into the trash
//   POST   /api/trips/:id/owner-link {person?}  (fresh) an owner's invitation → {join, person, expires_at}
// Without a session:
//   POST   /api/code {code}             an "add this phone" code → {id, slug}
//   POST   /api/passkey/options · POST /api/passkey {response}  sign in with a passkey alone → {id, slug} or {host: true}
import { HOST_COOKIE, OP_ID, fail, isFresh, okSlug, suggestSlug } from "../../lib/schema.js";
import { DAY_MS, isObject } from "../../lib/util.js";
import { answer, joinUrl, readJson, refuse } from "../http.js";
import {
  MAX_PASSKEYS,
  checkAnswer,
  checkCreated,
  createOptions,
  getOptions,
  passkeyHome,
  passkeysOf,
  savePasskey,
  takeChallenge,
} from "../passkeys.js";
import { match, table } from "../router.js";
import { clearCookie, newToken, randomText, readCode, readCookie, setCookie, sha256 } from "../tokens.js";
import { page } from "./setup-page.js";
/**
 * @typedef {import("../registry.js").Registry} Registry
 * @typedef {{id: string, token_hash: string, created_at: number, last_seen: number | null, revoked_at: number | null, passkey_at: number | null, enroll: number}} HostSession
 * @typedef {{registry: Registry, db: import("../../lib/schema.js").DB, now: number, params: Record<string, string>, body: any, currentSession: () => HostSession | null}} HostCtx
 *   currentSession: this device's session, read again each time (after a wait it may have ended)
 * @typedef {Record<string, (req: Request, ctx: HostCtx) => Response | Promise<Response>>} HostRoutes
 */

const HOST = { id: "host", name: "Host" }; // person_id in the Registry's tables
const MIN_SECRET = 20; // characters
const MAX_BODY = 20_000;
const TOUCH_MS = 15 * 60_000; // how often a device's last use is written down
/** Tries for one address (an IPv6 network counts as one). */
const TRIES = { setup: { max: 10, minutes: 15 }, code: { max: 10, minutes: 10 }, passkey: { max: 30, minutes: 10 } };
const withCookie = (result, cookie) => {
  const res = answer(result);
  res.headers.append("Set-Cookie", cookie);
  return res;
};

/** The network of an IPv6 address: its first 64 bits, with "::" written out. */
function networkOf(ip) {
  const [start, end] = ip.split("::");
  const left = start.split(":").filter(Boolean);
  const right = (end || "").split(":").filter(Boolean);
  const zeros = end === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill("0");
  return [...left, ...zeros, ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}
/** What limits on guessing count by. Hashed: the table holds no addresses. @param {Request} req @param {keyof typeof TRIES} what */
async function triesKey(req, what) {
  const ip = req.headers.get("CF-Connecting-IP") || "";
  const who = ip.includes(":") ? networkOf(ip) : ip;
  return `${what}:${(await sha256(who)).slice(0, 32)}`;
}
/** Only what a sign-in in a trip's object looks at: the body has been read here, and can't be sent on. */
const signInRequest = (req) =>
  new Request(req.url, {
    headers: { Cookie: req.headers.get("Cookie") || "", "User-Agent": req.headers.get("User-Agent") || "" },
  });
/** The object of a trip. (any: TypeScript gives up on the types of calls between objects.)
 *  @param {Registry} registry @param {string} id @returns {any} */
const tripOf = (registry, id) => registry.vars.TRIP.get(registry.vars.TRIP.idFromName(id));

/* ---------- the host's sessions ---------- */
const SESSION_DAYS = 400; // no browser keeps a cookie longer
/** The hash of this device's cookie, or null. */
const cookieHash = async (req) => {
  const token = readCookie(req, HOST_COOKIE);
  return token && /^[\w-]{16,100}$/.test(token) ? sha256(token) : null;
};
const sessionWith = (db, hash) => {
  if (!hash) return null;
  const rows = db.all("SELECT * FROM sessions WHERE token_hash = ? AND revoked_at IS NULL", hash);
  return /** @type {HostSession | undefined} */ (rows[0]) || null;
};
/** A new session on this device; the one that was here ends. Returns its cookie.
 *  @param {HostCtx} ctx @param {{passkeyAt?: number | null, enroll?: number}} o */
async function openSession({ db, now, currentSession }, { passkeyAt = null, enroll = 0 }) {
  const token = randomText();
  const hash = await sha256(token);
  db.tx(() => {
    const old = currentSession();
    db.run(
      "DELETE FROM sessions WHERE revoked_at IS NOT NULL OR COALESCE(last_seen, created_at) < ?",
      now - SESSION_DAYS * DAY_MS,
    );
    db.run(
      "INSERT INTO sessions (id, token_hash, created_at, last_seen, passkey_at, enroll) VALUES (?, ?, ?, ?, ?, ?)",
      crypto.randomUUID(),
      hash,
      now,
      now,
      passkeyAt,
      enroll,
    );
    if (old) db.run("DELETE FROM sessions WHERE id = ?", old.id);
  });
  return setCookie(HOST_COOKIE, token);
}
/** Why this session may create a passkey, or null: "enroll" (from the setup secret: it replaces the older ones) or "add".
 *  @param {HostSession | null} session @param {number} now */
function mayCreate(session, now) {
  if (session?.enroll) return "enroll";
  return isFresh(session, now) ? "add" : null;
}
const REFUSED = "the passkey was not accepted: try again";

/** Whether the host's passkey was made with the setup secret that is set now. Then it opens nothing any more, so a secret
 *  that leaks later is worth nothing. Another secret, which only someone with the Cloudflare account can set, opens setup again.
 *  @param {Registry} registry */
async function isUsedUp({ db, vars }) {
  const used = /** @type {any} */ (db.all("SELECT v FROM meta WHERE k = 'setup_used'")[0])?.v;
  return !!used && used === (await sha256(vars.SETUP_SECRET || ""));
}

/* ---------- without a session ---------- */
/** @type {HostRoutes} */
const FOR_ANYONE = {
  "POST setup": async (req, ctx) => {
    const { registry, now, body } = ctx;
    const secret = registry.vars.SETUP_SECRET;
    // An install without its secret is closed, not open to whoever comes first.
    if (typeof secret !== "string" || secret.length < MIN_SECRET)
      return refuse(
        "forbidden",
        `setup is closed: set the secret SETUP_SECRET (at least ${MIN_SECRET} characters) first`,
      );
    if (await isUsedUp(registry))
      return refuse("forbidden", "setup is closed: this setup secret was used already. Set another SETUP_SECRET first");
    const tries = await triesKey(req, "setup");
    const [sentHash, rightHash] = await Promise.all([sha256(String(body.secret ?? "")), sha256(secret)]);
    if (!registry.mayTry(tries, now, TRIES.setup)) return refuse("rate_limited");
    if (sentHash !== rightHash) return refuse("unauthorized"); // hashes: how long comparing takes says nothing about the secret
    registry.wasRight(tries);
    registry.log(now, "setup secret used");
    return withCookie({ ok: true, passkey: "create" }, await openSession(ctx, { enroll: 1 }));
  },
  "POST api/code": async (req, { registry, now, body }) => {
    const code = readCode(body.code);
    const tries = await triesKey(req, "code");
    const hash = code && (await sha256(code));
    if (!registry.mayTry(tries, now, TRIES.code)) return refuse("rate_limited");
    const taken = hash && registry.takeCode(hash, now);
    if (!taken) return refuse("unauthorized");
    registry.wasRight(tries);
    const { tripId, personId } = taken;
    const signedIn = await tripOf(registry, tripId).codeSignIn(signInRequest(req), personId);
    if ("error" in signedIn) return answer(signedIn);
    return withCookie({ id: tripId, slug: registry.trip(tripId)?.slug ?? null }, signedIn.cookie);
  },
  "POST api/passkey/options": async (req, { registry, db, now }) => {
    if (!registry.mayTry(await triesKey(req, "passkey"), now, TRIES.passkey)) return refuse("rate_limited");
    return answer(getOptions(db, req, { now }));
  },
  "POST api/passkey": async (req, ctx) => {
    const { registry, db, now } = ctx;
    const { response } = ctx.body;
    const tries = await triesKey(req, "passkey");
    if (!registry.mayTry(tries, now, TRIES.passkey)) return refuse("rate_limited");
    const challenge = takeChallenge(db, response, { purpose: "signin", now });
    const home = challenge && passkeyHome(response);
    if (!home) return refuse("unauthorized");
    if (home === HOST.id) {
      if (!(await checkAnswer(db, req, response, challenge, now))) return refuse("unauthorized");
      registry.wasRight(tries);
      registry.log(now, "host signed in");
      return withCookie({ host: true }, await openSession(ctx, { passkeyAt: now }));
    }
    const signedIn = await tripOf(registry, home).passkeySignIn(signInRequest(req), response, challenge);
    if ("error" in signedIn) return refuse("unauthorized");
    registry.wasRight(tries);
    return withCookie({ id: home, slug: registry.trip(home)?.slug ?? null }, signedIn.cookie);
  },
};

/* ---------- any host session, also one that has only used the setup secret ---------- */
/** What the page should ask of this session now. @param {HostSession} session */
function passkeyNeed({ enroll, passkey_at }) {
  if (enroll) return "create";
  return passkey_at ? undefined : "confirm";
}
/** @type {HostRoutes} */
const FOR_SESSIONS = {
  "GET api/host": (_req, { db, now, currentSession }) => {
    const session = currentSession();
    const passkey = passkeyNeed(session);
    return answer({
      ...(passkey ? { passkey } : { log: db.all("SELECT at, action, detail FROM log ORDER BY id DESC LIMIT 50") }),
      fresh: isFresh(session, now),
    });
  },
  "DELETE api/host": (_req, { db, currentSession }) => {
    db.run("DELETE FROM sessions WHERE id = ?", currentSession().id);
    return withCookie({ ok: true }, clearCookie(HOST_COOKIE));
  },
  "POST api/host/passkeys/options": (req, { db, now, currentSession, body: { purpose } }) => {
    const session = currentSession();
    const sessionId = session.id;
    if (purpose === "confirm") return answer(getOptions(db, req, { personId: HOST.id, sessionId, now }));
    if (purpose !== "create") return refuse("invalid_argument", "purpose: create or confirm");
    const why = mayCreate(session, now);
    if (!why) return refuse("passkey_needed");
    return answer(createOptions(db, req, { prefix: HOST.id, person: HOST, sessionId, replace: why === "enroll", now }));
  },
  "POST api/host/passkeys": async (req, ctx) => {
    const { db, now, currentSession } = ctx;
    const { response, label } = ctx.body;
    if (!mayCreate(currentSession(), now)) return refuse("passkey_needed"); // before the challenge is used up: the app then sends the same answer again
    const challenge = takeChallenge(db, response, { purpose: "create", sessionId: currentSession().id, now });
    const key = challenge && (await checkCreated(req, response, challenge));
    if (!key) return refuse("invalid_argument", REFUSED);
    const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 60) : null;
    const secretHash = await sha256(ctx.registry.vars.SETUP_SECRET || "");
    return answer(db.tx(() => saveHostPasskey(ctx, key, name, secretHash)));
  },
  "POST api/host/passkeys/confirm": async (req, { db, now, currentSession, body: { response } }) => {
    const challenge = takeChallenge(db, response, { purpose: "confirm", sessionId: currentSession().id, now });
    const key = challenge && (await checkAnswer(db, req, response, challenge, now));
    const session = currentSession();
    if (!key || !session) return refuse("forbidden", REFUSED);
    db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, session.id);
    return answer({ ok: true });
  },
};
/** Checking the new passkey took a moment, so whether this session may do it is looked at again, together with the change.
 *  Call it in a transaction. @param {HostCtx} ctx @param {any} key what checkCreated() returned @param {string | null} label
 *  @param {string} secretHash of the setup secret, which is used up by the passkey it makes */
function saveHostPasskey({ registry, db, now, currentSession }, key, label, secretHash) {
  const session = currentSession();
  const why = mayCreate(session, now);
  const existing = passkeysOf(db, HOST.id);
  if (!why) return fail("passkey_needed");
  if (existing.some((passkey) => passkey.id === key.id)) return fail("exists");
  if (why === "add" && existing.length >= MAX_PASSKEYS)
    return fail("invalid_argument", `at most ${MAX_PASSKEYS} passkeys`);
  if (why === "enroll") {
    // the setup secret: whoever had access before has none now
    db.run("DELETE FROM passkeys");
    db.run("DELETE FROM sessions WHERE id != ?", session.id);
    db.run("UPDATE tokens SET revoked_at = ? WHERE revoked_at IS NULL", now);
    db.run("INSERT OR REPLACE INTO meta (k, v) VALUES ('setup_used', ?)", secretHash);
  }
  savePasskey(db, HOST.id, key, { label, now });
  db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, session.id);
  if (why === "enroll") registry.log(now, "host passkey created with the setup secret", `replaced ${existing.length}`);
  else registry.log(now, "host passkey added", label);
  return { ok: true, id: key.id };
}

/* ---------- the host, with a checked passkey ---------- */
/** 80 bits from the request's own id (random when it has none), so that a repeated request finds the trip it made. */
const tripIdFrom = async (opId) => {
  const hash = await sha256(`trip:${opId}`);
  const byte = (i) => parseInt(hash.slice(2 * i, 2 * i + 2), 16);
  return Array.from({ length: 16 }, (_, i) => "abcdefghijklmnopqrstuvwxyz234567"[byte(i) % 32]).join("");
};
/** The suggested address, or with -2, -3… Never one that still leads to another trip.
 *  @param {Registry} registry @param {string | undefined} city @param {string | undefined} start */
export function freeSlug(registry, city, start) {
  const suggested = suggestSlug(city, start);
  for (let n = 1; ; n++) {
    const slug = n === 1 ? suggested : `${suggested.slice(0, 35)}-${n}`;
    if (okSlug(slug) && !registry.find(slug)) return slug;
  }
}
/** Change the trip first (it is the truth), then the copy here. @param {HostCtx} ctx @param {string} status */
async function setStatus({ registry, now, params: { id } }, status) {
  if (!registry.trip(id)) return refuse("not_found");
  const result = await tripOf(registry, id).setStatus(status);
  const listed = registry.trip(id);
  if ("error" in result) {
    // Listed, but its making was cut off: there is nothing to keep.
    if (result.error === "not_found" && status === "deleted") {
      registry.forget(id);
      return answer({ ok: true });
    }
    return answer(result);
  }
  if (listed && (listed.status !== status || listed.deleted_at !== result.deleted_at)) {
    registry.setStatus(id, status, result.deleted_at);
    registry.log(now, `trip ${status}`, listed.name);
  }
  return answer({ ok: true, status });
}

/** POST /api/trips: an empty trip with its settings, and an invitation for its first owner.
 *  @param {Request} req @param {HostCtx} ctx */
async function createTrip(req, { registry, now, body: { name, slug, owner = "Owner", lang, config = {} } }) {
  const title = typeof name === "string" ? name.trim() : "";
  if (!title || title.length > 60) return refuse("invalid_argument", "name: 1 to 60 characters");
  if (!isObject(config)) return refuse("invalid_argument", "config: the trip's settings");
  if (slug !== undefined && !okSlug(slug))
    return refuse("invalid_argument", "slug: 3 to 40 of a-z, 0-9 and -, and not a word the app uses");
  const opId = req.headers.get("x-op-id");
  if (opId !== null && !OP_ID.test(opId)) return refuse("invalid_argument", "x-op-id: 8 to 64 letters, digits, - or _");
  const id = await tripIdFrom(opId ?? randomText());
  const { token, hash } = await newToken(id);

  /** @type {string | undefined} */ let before; // the trip that this address led to
  const wasListed = !!registry.trip(id);
  if (!wasListed) {
    // From here to `add` nothing waits, so two trips never get one address. Listed first: a trip nobody can find would stay for ever.
    if (slug !== undefined && registry.taken(slug)) return refuse("exists", "another trip has this address");
    const address = slug ?? freeSlug(registry, config.city || title, config.start);
    before = registry.find(address)?.id;
    registry.add({ id, slug: address, name: title, now });
  }

  const create = () => tripOf(registry, id).create({ config: { ...config, title }, owner, lang, tokenHash: hash });
  // An answer that got lost doesn't say whether the trip was made: ask once more. When that fails too the trip stays
  // listed, so that this request repeated, or the host, finds it.
  let made = await create().catch(create);
  if ("error" in made && made.error !== "exists") {
    registry.forget(id, before); // nothing was made
    return answer(made);
  }
  if ("error" in made)
    made = await tripOf(registry, id).firstLink({ tokenHash: hash }); // it was made before: a new invitation
  else registry.log(now, "trip created", title);
  if ("error" in made) {
    if (!wasListed && made.error === "trip_deleted") registry.forget(id, before); // in the trash or being erased: not back on the list
    return answer(made);
  }
  const listed = registry.trip(id);
  if (!listed) {
    // the host deleted it meanwhile
    await tripOf(registry, id).setStatus("deleted");
    return refuse("trip_deleted");
  }
  return answer({ id, slug: listed.slug, join: joinUrl(req, token), expires_at: made.expires_at });
}

/** @type {HostRoutes} */
const FOR_HOST = {
  "GET api/host/passkeys": (_req, { db }) =>
    answer({
      passkeys: passkeysOf(db, HOST.id).map(({ id, label, created_at, last_used }) => ({
        id,
        label,
        created_at,
        last_used,
      })),
    }),
  "GET api/trips": (_req, { registry }) => answer({ trips: registry.trips() }),
  "POST api/trips": createTrip,
  "PATCH api/trips/:id": (_req, ctx) =>
    ["active", "archived"].includes(ctx.body.status)
      ? setStatus(ctx, ctx.body.status)
      : refuse("invalid_argument", "status: active or archived"),
};
/** Asks for the passkey again. @type {HostRoutes} */
const FOR_FRESH_HOST = {
  // Whoever has the device of that passkey may be signed in there still: every other device of the host is signed out too.
  "DELETE api/host/passkeys/:id": (_req, { registry, db, now, params, currentSession }) => {
    const existing = passkeysOf(db, HOST.id);
    if (!existing.some((key) => key.id === params.id)) return refuse("not_found");
    if (existing.length < 2) return refuse("invalid_argument", "the last passkey can't be removed");
    db.tx(() => {
      db.run("DELETE FROM passkeys WHERE id = ?", params.id);
      db.run("DELETE FROM sessions WHERE id != ?", currentSession().id);
      registry.log(now, "host passkey removed");
    });
    return answer({ ok: true });
  },
  "DELETE api/trips/:id": (_req, ctx) => setStatus(ctx, "deleted"),
  "POST api/trips/:id/owner-link": async (req, { registry, now, params: { id }, body: { person } }) => {
    if (person !== undefined && typeof person !== "string") return refuse("invalid_argument", "person: an owner's id");
    const trip = registry.trip(id);
    if (!trip) return refuse("not_found");
    const { token, hash } = await newToken(id);
    const link = await tripOf(registry, id).ownerLink({ person, tokenHash: hash });
    if ("error" in link) return answer(link);
    registry.log(now, "owner's invitation made", `${trip.name}: ${link.person.name}`);
    return answer({ join: joinUrl(req, token), ...link });
  },
};

/** What a route needs: nothing, a host session, one with a checked passkey, one checked in the last minutes. */
const NEEDS = { nothing: 0, session: 1, passkey: 2, freshPasskey: 3 };
const needing = (need, routes) => Object.fromEntries(Object.entries(routes).map(([key, run]) => [key, { need, run }]));
/** Every route here with what it needs (NEEDS). */
export const ROUTES = table(
  needing(NEEDS.nothing, FOR_ANYONE),
  needing(NEEDS.session, FOR_SESSIONS),
  needing(NEEDS.passkey, FOR_HOST),
  needing(NEEDS.freshPasskey, FOR_FRESH_HOST),
);

/** Any request to the Registry: the host's page and routes. @param {Request} req @param {Registry} registry @returns {Promise<Response>} */
export async function handle(req, registry) {
  const { pathname } = new URL(req.url);
  const { db } = registry;
  const now = Date.now();
  if (pathname === "/setup" && (req.method === "GET" || req.method === "HEAD"))
    return page(req, registry.vars.SETUP_SECRET || "", MIN_SECRET, await isUsedUp(registry));
  const found = match(ROUTES, req.method, pathname.slice(1));
  if (!found) return refuse("not_found");
  if (found === "bad") return refuse("bad_path");
  const hash = await cookieHash(req);
  const currentSession = () => sessionWith(db, hash);
  let body = {};
  const hasBody = req.method !== "GET" && (req.headers.get("Content-Length") ?? "1") !== "0" && req.body;
  if (hasBody) {
    const sent = await readJson(req, MAX_BODY);
    if (sent.error) return sent.error;
    body = sent.body;
  }
  // After the body: a request held open must not outlive the session it started with.
  const { need, run } = found.handler;
  const session = currentSession();
  if (need >= NEEDS.session && !session) return refuse("unauthorized");
  if (need >= NEEDS.passkey && !session.passkey_at) return refuse("passkey_needed");
  if (need >= NEEDS.freshPasskey && !isFresh(session, now)) return refuse("passkey_needed");
  const shouldRenew = session && (session.last_seen || 0) <= now - TOUCH_MS;
  if (shouldRenew) db.run("UPDATE sessions SET last_seen = ? WHERE id = ?", now, session.id);
  const res = await run(req, { registry, db, now, params: found.params, body, currentSession });
  if (shouldRenew && !res.headers.has("Set-Cookie"))
    res.headers.append("Set-Cookie", setCookie(HOST_COOKIE, /** @type {string} */ (readCookie(req, HOST_COOKIE))));
  return res;
}
