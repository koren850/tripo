// A small site for auth-runtime.mjs only: the auth code of one trip and the Registry's part of signing in, in real
// Durable Objects and without compatibility flags, as in the app. /__owner-link stands for what the host does.
import { DurableObject } from "cloudflare:workers";
import { REGISTRY_SQL } from "../../../lib/schema.js";
import { authenticate, signInWithCode, signInWithPasskey } from "../../../worker/auth.js";
import { join } from "../../../worker/join.js";
import { getOptions, passkeyHome, takeChallenge } from "../../../worker/passkeys.js";
import { newToken, readCode, sha256 } from "../../../worker/tokens.js";
import { doDb } from "../../../worker/trip/db.js";
import { createTrip } from "../../../worker/trip/migrations.js";
import { firstOwner, ownerInvite } from "../../../worker/trip/invites.js";
import * as invites from "../../../worker/routes/invites.js";
import * as me from "../../../worker/routes/me.js";
import * as passkeys from "../../../worker/routes/passkeys.js";
import * as people from "../../../worker/routes/people.js";

const TRIP = "trip01";
const ROUTES = Object.entries({ ...people.routes, ...invites.routes, ...me.routes, ...passkeys.routes }).map(
  ([k, handler]) => {
    const [method, path] = k.split(" ");
    return { method, handler, re: new RegExp(`^${path.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`) };
  },
);
const page = (title) =>
  new Response(`<!doctype html><title>${title}</title><h1>${title}</h1>`, { headers: { "content-type": "text/html" } });

export class Trip extends DurableObject {
  /** An invitation for the first owner; again: the host's recovery invitation. */
  async ownerLink() {
    const db = doDb(this.ctx.storage);
    const now = Date.now();
    const { token, hash } = await newToken(TRIP);
    createTrip(db);
    const r = db.all("SELECT 1 FROM people").length
      ? ownerInvite(db, { now, tokenHash: hash })
      : firstOwner(db, { now, name: "Olga", tokenHash: hash });
    return "error" in r ? r : { join: `/join/${token}` };
  }
  signInWithCode(req, personId) {
    return signInWithCode(req, { db: doDb(this.ctx.storage), tripId: TRIP, personId, now: Date.now() });
  }
  signInWithPasskey(req, response, challenge) {
    return signInWithPasskey(req, { db: doDb(this.ctx.storage), tripId: TRIP, response, challenge, now: Date.now() });
  }
  async fetch(req) {
    const db = doDb(this.ctx.storage);
    const now = Date.now();
    const { pathname } = new URL(req.url);
    const broadcast = () => {};
    if (pathname.startsWith("/join/"))
      return join(req, { db, tripId: TRIP, secret: pathname.split("~")[1], now, broadcast });
    const actor = await authenticate(db, req, { tripId: TRIP, now });
    if (!actor) return Response.json({ error: "unauthorized" }, { status: 401 });
    if (pathname === `/t/${TRIP}/`) return page(`${actor.name}: ${actor.role}`);
    const path = pathname.slice(`/t/${TRIP}/api/`.length);
    if (path === "whoami") return Response.json(actor);
    for (const r of ROUTES) {
      const m = r.method === req.method && r.re.exec(path);
      if (m)
        return r.handler(
          req,
          /** @type {any} */ ({
            db,
            actor,
            now,
            broadcast,
            params: { ...m.groups, tripId: TRIP },
            saveCode: (c) => this.env.REGISTRY.get(this.env.REGISTRY.idFromName("registry")).saveCode(c),
          }),
        );
    }
    return new Response(null, { status: 404 });
  }
}
export class Registry extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.db = doDb(ctx.storage);
    for (const s of REGISTRY_SQL) this.db.run(s);
  }
  saveCode({ hash, tripId, personId, expiresAt }) {
    this.db.run("INSERT INTO codes VALUES (?, ?, ?, ?)", hash, tripId, personId, expiresAt);
  }
  takeCode(hash) {
    return this.db.all("DELETE FROM codes WHERE code_hash = ? RETURNING person_id", hash)[0];
  }
  options(req) {
    return getOptions(this.db, req, { now: Date.now() });
  }
  take(response) {
    return takeChallenge(this.db, response, { purpose: "signin", now: Date.now() });
  }
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    const trip = env.TRIP.get(env.TRIP.idFromName(TRIP));
    const registry = env.REGISTRY.get(env.REGISTRY.idFromName("registry"));
    const signedIn = (r) =>
      r?.cookie
        ? Response.json({ ok: true }, { headers: { "Set-Cookie": r.cookie } })
        : Response.json({ error: "unauthorized" }, { status: 401 });
    if (pathname === "/") return page("Sign in");
    if (pathname === "/__owner-link") return Response.json(await trip.ownerLink());
    if (pathname === "/api/passkey/options") return Response.json(await registry.options(new Request(req.url)));
    if (pathname === "/api/passkey") {
      const { response } = await req.json();
      const challenge = passkeyHome(response) === TRIP && (await registry.take(response));
      return signedIn(
        challenge &&
          (await trip.signInWithPasskey(new Request(req.url, { headers: req.headers }), response, challenge)),
      );
    }
    if (pathname === "/api/code") {
      const code = readCode((await req.json()).code);
      const c = code && (await registry.takeCode(await sha256(code)));
      return signedIn(c && (await trip.signInWithCode(new Request(req.url, { headers: req.headers }), c.person_id)));
    }
    return trip.fetch(req);
  },
};
