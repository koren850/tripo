// The host: whoever runs this install. Runs inside the Registry. The rules: docs/CONTRACTS.md, "Signing in"; the routes: docs/API.md.
//   GET    /setup                       the host's page (setup-page.js): works before anything else does
//   POST   /setup {secret}              a session that can only create a host passkey. Also the way back in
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
import { readJson } from "./doc.js";
import { answer, joinUrl } from "./people.js";
import { page } from "./setup-page.js";
/**
 * @typedef {import("../registry.js").Registry} Registry
 * @typedef {{id: string, token_hash: string, created_at: number, last_seen: number | null, revoked_at: number | null, passkey_at: number | null, enroll: number}} HostSession
 * @typedef {{reg: Registry, db: import("../../lib/schema.js").DB, now: number, params: Record<string, string>, body: any, me: () => HostSession | null}} HostCtx
 *   me: this device's session, read again each time (after a wait it may have ended)
 */

const HOST = { id: "host", name: "Host" }; // person_id in the Registry's tables
const MIN_SECRET = 20;
const MAX_BODY = 20_000;
const TOUCH_MS = 15 * 60_000;
/** Tries for one address (an IPv6 network counts as one). */
const TRIES = { setup: { max: 10, minutes: 15 }, code: { max: 10, minutes: 10 }, passkey: { max: 30, minutes: 10 } };
const no = (error, message) => answer(fail(error, message));
const withCookie = (r, cookie) => {
  const res = answer(r);
  res.headers.append("Set-Cookie", cookie);
  return res;
};

/** What limits on guessing count by. Hashed: the table holds no addresses. */
async function triesKey(req, what) {
  const ip = req.headers.get("CF-Connecting-IP") || "";
  let net = ip;
  if (ip.includes(":")) {
    // the first 64 bits, with "::" written out
    const [a, b] = ip.split("::");
    const left = a.split(":").filter(Boolean);
    const right = (b || "").split(":").filter(Boolean);
    net = (
      b === undefined ? left : [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right]
    )
      .slice(0, 4)
      .map((x) => x.replace(/^0+(?=.)/, ""))
      .join(":");
  }
  return `${what}:${(await sha256(net)).slice(0, 32)}`;
}
/** Only what a sign-in in a trip's object looks at: the body has been read here, and can't be sent on. */
const bare = (req) =>
  new Request(req.url, {
    headers: { Cookie: req.headers.get("Cookie") || "", "User-Agent": req.headers.get("User-Agent") || "" },
  });
const tripOf = (reg, id) => reg.vars.TRIP.get(reg.vars.TRIP.idFromName(id));

/* ---------- the host's sessions ---------- */
const hostHash = async (req) => {
  const t = readCookie(req, HOST_COOKIE);
  return t && /^[\w-]{16,100}$/.test(t) ? sha256(t) : null;
};
const sessionBy = (db, hash) =>
  /** @type {HostSession | null} */ (
    (hash && db.all("SELECT * FROM sessions WHERE token_hash = ? AND revoked_at IS NULL", hash)[0]) || null
  );
/** A new session on this device; the one that was here ends. @param {HostCtx} ctx */
async function openSession({ db, now, me }, { passkeyAt = null, enroll = 0 }) {
  const token = randomText();
  const hash = await sha256(token);
  db.tx(() => {
    const old = me();
    db.run(
      "DELETE FROM sessions WHERE revoked_at IS NOT NULL OR COALESCE(last_seen, created_at) < ?",
      now - 400 * 86_400_000,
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
/** Why this session may create a passkey, or null: "enroll" (from the setup secret: it replaces the older ones) or "add". */
const mayCreate = (s, now) => (s?.enroll ? "enroll" : isFresh(s, now) ? "add" : null);
const REFUSED = "the passkey was not accepted: try again";

/* ---------- without a session ---------- */
/** @type {Record<string, (req: Request, ctx: HostCtx) => Response | Promise<Response>>} */
const OPEN = {
  "POST setup": async (req, ctx) => {
    const { reg, now, body } = ctx;
    const secret = reg.vars.SETUP_SECRET;
    // An install without its secret is closed, not open to whoever comes first.
    if (typeof secret !== "string" || secret.length < MIN_SECRET)
      return no("forbidden", `setup is closed: set the secret SETUP_SECRET (at least ${MIN_SECRET} characters) first`);
    const k = await triesKey(req, "setup");
    const [sent, right] = await Promise.all([sha256(String(body.secret ?? "")), sha256(secret)]);
    if (!reg.mayTry(k, now, TRIES.setup)) return no("rate_limited");
    if (sent !== right) return no("unauthorized"); // hashes: how long comparing takes says nothing about the secret
    reg.wasRight(k);
    reg.log(now, "setup secret used");
    return withCookie({ ok: true, passkey: "create" }, await openSession(ctx, { enroll: 1 }));
  },
  "POST api/code": async (req, { reg, now, body }) => {
    const code = readCode(body.code);
    const k = await triesKey(req, "code");
    const hash = code && (await sha256(code));
    if (!reg.mayTry(k, now, TRIES.code)) return no("rate_limited");
    const c = hash && reg.takeCode(hash, now);
    if (!c) return no("unauthorized");
    reg.wasRight(k);
    const r = await tripOf(reg, c.tripId).codeSignIn(bare(req), c.personId);
    return "error" in r ? answer(r) : withCookie({ id: c.tripId, slug: reg.trip(c.tripId)?.slug ?? null }, r.cookie);
  },
  "POST api/passkey/options": async (req, { reg, db, now }) => {
    if (!reg.mayTry(await triesKey(req, "passkey"), now, TRIES.passkey)) return no("rate_limited");
    return answer(getOptions(db, req, { now }));
  },
  "POST api/passkey": async (req, ctx) => {
    const {
      reg,
      db,
      now,
      body: { response },
    } = ctx;
    const k = await triesKey(req, "passkey");
    if (!reg.mayTry(k, now, TRIES.passkey)) return no("rate_limited");
    const challenge = takeChallenge(db, response, { purpose: "signin", now });
    const home = challenge && passkeyHome(response);
    if (!home) return no("unauthorized");
    if (home === "host") {
      if (!(await checkAnswer(db, req, response, challenge, now))) return no("unauthorized");
      reg.wasRight(k);
      reg.log(now, "host signed in");
      return withCookie({ host: true }, await openSession(ctx, { passkeyAt: now }));
    }
    const r = await tripOf(reg, home).passkeySignIn(bare(req), response, challenge);
    if ("error" in r) return no("unauthorized");
    reg.wasRight(k);
    return withCookie({ id: home, slug: reg.trip(home)?.slug ?? null }, r.cookie);
  },
};

/* ---------- any host session, also one that has only used the setup secret ---------- */
/** @type {typeof OPEN} */
const SESSION = {
  "GET api/host": (_req, { db, now, me }) => {
    const s = me();
    const passkey = s.enroll ? "create" : s.passkey_at ? undefined : "confirm";
    return answer({
      ...(passkey ? { passkey } : { log: db.all("SELECT at, action, detail FROM log ORDER BY id DESC LIMIT 50") }),
      fresh: isFresh(s, now),
    });
  },
  "DELETE api/host": (_req, { db, me }) => {
    db.run("DELETE FROM sessions WHERE id = ?", me().id);
    return withCookie({ ok: true }, clearCookie(HOST_COOKIE));
  },
  "POST api/host/passkeys/options": (req, { db, now, me, body: { purpose } }) => {
    const s = me();
    if (purpose === "confirm") return answer(getOptions(db, req, { personId: HOST.id, sessionId: s.id, now }));
    if (purpose !== "create") return no("invalid_argument", "purpose: create or confirm");
    const why = mayCreate(s, now);
    return why
      ? answer(
          createOptions(db, req, { prefix: HOST.id, person: HOST, sessionId: s.id, replace: why === "enroll", now }),
        )
      : no("passkey_needed");
  },
  "POST api/host/passkeys": async (req, { reg, db, now, me, body: { response, label } }) => {
    if (!mayCreate(me(), now)) return no("passkey_needed"); // before the challenge is used up: the app then sends the same answer again
    const challenge = takeChallenge(db, response, { purpose: "create", sessionId: me().id, now });
    const key = challenge && (await checkCreated(req, response, challenge));
    if (!key) return no("invalid_argument", REFUSED);
    const name = typeof label === "string" && label.trim() ? label.trim().slice(0, 60) : null;
    // The check took a moment, so whether this session may do it is looked at again, together with the change.
    return answer(
      db.tx(() => {
        const s = me();
        const why = mayCreate(s, now);
        const have = passkeysOf(db, HOST.id);
        if (!why) return fail("passkey_needed");
        if (have.some((p) => p.id === key.id)) return fail("exists");
        if (why === "add" && have.length >= MAX_PASSKEYS)
          return fail("invalid_argument", `at most ${MAX_PASSKEYS} passkeys`);
        if (why === "enroll") {
          // the setup secret: whoever had access before has none now
          db.run("DELETE FROM passkeys");
          db.run("DELETE FROM sessions WHERE id != ?", s.id);
          db.run("UPDATE tokens SET revoked_at = ? WHERE revoked_at IS NULL", now);
        }
        savePasskey(db, HOST.id, key, { label: name, now });
        db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, s.id);
        reg.log(
          now,
          why === "enroll" ? "host passkey created with the setup secret" : "host passkey added",
          why === "enroll" ? `replaced ${have.length}` : name,
        );
        return { ok: true, id: key.id };
      }),
    );
  },
  "POST api/host/passkeys/confirm": async (req, { db, now, me, body: { response } }) => {
    const challenge = takeChallenge(db, response, { purpose: "confirm", sessionId: me().id, now });
    const key = challenge && (await checkAnswer(db, req, response, challenge, now));
    const s = me();
    if (!key || !s) return no("forbidden", REFUSED);
    db.run("UPDATE sessions SET passkey_at = ?, enroll = 0 WHERE id = ?", now, s.id);
    return answer({ ok: true });
  },
};

/* ---------- the host, with a checked passkey ---------- */
/** 80 bits from the request's own id (random when it has none), so that a repeated request finds the trip it made. */
const tripIdOf = async (op) => {
  const h = await sha256(`trip:${op}`);
  return Array.from(
    { length: 16 },
    (_, i) => "abcdefghijklmnopqrstuvwxyz234567"[parseInt(h.slice(2 * i, 2 * i + 2), 16) % 32],
  ).join("");
};
/** The suggested address, or with -2, -3… Never one that still leads to another trip. */
export function freeSlug(reg, city, start) {
  const slug = suggestSlug(city, start);
  for (let n = 1; ; n++) {
    const s = n === 1 ? slug : `${slug.slice(0, 35)}-${n}`;
    if (okSlug(s) && !reg.find(s)) return s;
  }
}
const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);
/** Change the trip first (it is the truth), then the copy here. @param {HostCtx} ctx @param {string} status */
async function setStatus({ reg, now, params }, status) {
  const id = params.id;
  if (!reg.trip(id)) return no("not_found");
  const r = await tripOf(reg, id).setStatus(status);
  const name = reg.trip(id)?.name;
  if ("error" in r) {
    // Listed, but its making was cut off: there is nothing to keep.
    if (r.error === "not_found" && status === "deleted") {
      reg.forget(id);
      return answer({ ok: true });
    }
    return answer(r);
  }
  const t = reg.trip(id);
  if (t && (t.status !== status || t.deleted_at !== r.deleted_at)) {
    reg.setStatus(id, status, r.deleted_at);
    reg.log(now, `trip ${status}`, name);
  }
  return answer({ ok: true, status });
}
/** @type {typeof OPEN} */
const HOSTS = {
  "GET api/host/passkeys": (_req, { db }) =>
    answer({
      passkeys: passkeysOf(db, HOST.id).map(({ id, label, created_at, last_used }) => ({
        id,
        label,
        created_at,
        last_used,
      })),
    }),
  "GET api/trips": (_req, { reg }) => answer({ trips: reg.trips() }),
  "POST api/trips": async (req, { reg, now, body: { name, slug, owner = "Owner", lang, config = {} } }) => {
    const title = typeof name === "string" ? name.trim() : "";
    if (!title || title.length > 60) return no("invalid_argument", "name: 1 to 60 characters");
    if (!plain(config)) return no("invalid_argument", "config: the trip's settings");
    if (slug !== undefined && !okSlug(slug))
      return no("invalid_argument", "slug: 3 to 40 of a-z, 0-9 and -, and not a word the app uses");
    const op = req.headers.get("x-op-id");
    if (op !== null && !OP_ID.test(op)) return no("invalid_argument", "x-op-id: 8 to 64 letters, digits, - or _");
    const id = await tripIdOf(op ?? randomText());
    const { token, hash } = await newToken(id);
    /** @type {string | undefined} */ let before; // the trip that this address led to
    const listed = !!reg.trip(id);
    if (!listed) {
      // From here to `add` nothing waits, so two trips never get one address. Listed first: a trip nobody can find would stay for ever.
      if (slug !== undefined && reg.taken(slug)) return no("exists", "another trip has this address");
      const at = slug ?? freeSlug(reg, config.city || title, config.start);
      before = reg.find(at)?.id;
      reg.add({ id, slug: at, name: title, now });
    }
    const create = () => tripOf(reg, id).create({ config: { ...config, title }, owner, lang, tokenHash: hash });
    // An answer that got lost doesn't say whether the trip was made: ask once more. When that fails too the trip stays
    // listed, so that this request repeated, or the host, finds it.
    let r = await create().catch(create);
    if ("error" in r && r.error !== "exists") {
      reg.forget(id, before);
      return answer(r);
    } // nothing was made
    if ("error" in r)
      r = await tripOf(reg, id).firstLink({ tokenHash: hash }); // it was made before: a new invitation
    else reg.log(now, "trip created", title);
    if ("error" in r) {
      if (!listed && r.error === "trip_deleted") reg.forget(id, before); // in the trash or being erased: not back on the list
      return answer(r);
    }
    const t = reg.trip(id);
    if (!t) {
      await tripOf(reg, id).setStatus("deleted");
      return no("trip_deleted");
    } // the host deleted it meanwhile
    return answer({ id, slug: t.slug, join: joinUrl(req, token), expires_at: r.expires_at });
  },
  "PATCH api/trips/:id": (_req, ctx) =>
    ["active", "archived"].includes(ctx.body.status)
      ? setStatus(ctx, ctx.body.status)
      : no("invalid_argument", "status: active or archived"),
};
/** Asks for the passkey again. @type {typeof OPEN} */
const FRESH = {
  "DELETE api/host/passkeys/:id": (_req, { reg, db, now, params }) => {
    const have = passkeysOf(db, HOST.id);
    if (!have.some((k) => k.id === params.id)) return no("not_found");
    if (have.length < 2) return no("invalid_argument", "the last passkey can't be removed");
    db.run("DELETE FROM passkeys WHERE id = ?", params.id);
    reg.log(now, "host passkey removed");
    return answer({ ok: true });
  },
  "DELETE api/trips/:id": (_req, ctx) => setStatus(ctx, "deleted"),
  "POST api/trips/:id/owner-link": async (req, { reg, now, params: { id }, body: { person } }) => {
    if (person !== undefined && typeof person !== "string") return no("invalid_argument", "person: an owner's id");
    const t = reg.trip(id);
    if (!t) return no("not_found");
    const { token, hash } = await newToken(id);
    const r = await tripOf(reg, id).ownerLink({ person, tokenHash: hash });
    if ("error" in r) return answer(r);
    reg.log(now, "owner's invitation made", `${t.name}: ${r.person.name}`);
    return answer({ join: joinUrl(req, token), ...r });
  },
};

const level = (routes, need) => Object.fromEntries(Object.entries(routes).map(([k, run]) => [k, { need, run }]));
/** Every route here with what it needs: 0 nothing, 1 a host session, 2 with a checked passkey, 3 checked in the last minutes. */
export const ROUTES = table(level(OPEN, 0), level(SESSION, 1), level(HOSTS, 2), level(FRESH, 3));

/** @param {Request} req @param {Registry} reg @returns {Promise<Response>} */
export async function handle(req, reg) {
  const { pathname } = new URL(req.url);
  const { db } = reg;
  const now = Date.now();
  if (pathname === "/setup" && (req.method === "GET" || req.method === "HEAD"))
    return page(req, reg.vars.SETUP_SECRET || "", MIN_SECRET);
  const found = match(ROUTES, req.method, pathname.slice(1));
  if (!found) return no("not_found");
  if (found === "bad") return no("bad_path");
  const hash = await hostHash(req);
  const me = () => sessionBy(db, hash);
  let body = {};
  if (req.method !== "GET" && (req.headers.get("Content-Length") ?? "1") !== "0" && req.body) {
    const sent = await readJson(req, MAX_BODY);
    if (sent.error) return sent.error;
    body = sent.body;
  }
  // After the body: a request held open must not outlive the session it started with.
  const { need, run } = found.handler;
  const s = me();
  if (need > 0 && !s) return no("unauthorized");
  if (need > 1 && !s.passkey_at) return no("passkey_needed");
  if (need > 2 && !isFresh(s, now)) return no("passkey_needed");
  const renew = s && (s.last_seen || 0) <= now - TOUCH_MS;
  if (renew) db.run("UPDATE sessions SET last_seen = ? WHERE id = ?", now, s.id);
  const res = await run(req, { reg, db, now, params: found.params, body, me });
  if (renew && !res.headers.has("Set-Cookie"))
    res.headers.append("Set-Cookie", setCookie(HOST_COOKIE, /** @type {string} */ (readCookie(req, HOST_COOKIE))));
  return res;
}
