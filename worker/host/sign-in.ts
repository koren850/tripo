// The ways in that need no session yet: the setup secret, an "add this phone" code, and a passkey alone. The last two are
// for the people of the trips too: the Registry only finds the trip, and the trip's own object signs them in.
// Guessing is limited per internet address (TRIES).
import type { HostCtx, HostRoutes } from "./handle.ts";
import type { Registry } from "../registry.ts";
import { answer, refuse } from "../http.ts";
import { checkAnswer, getOptions, passkeyHome, takeChallenge } from "../passkeys.ts";
import { tripObject } from "../router.ts";
import { readCode, sha256 } from "../tokens.ts";
import { MIN_SECRET } from "./page.ts";
import { HOST_ACCOUNT } from "./passkeys.ts";
import { answerWithCookie, openSession } from "./sessions.ts";

/** Tries for one address (an IPv6 network counts as one). */
const TRIES = { setup: { max: 10, minutes: 15 }, code: { max: 10, minutes: 10 }, passkey: { max: 60, minutes: 10 } };
/** What one sign-in with a passkey counts: asking for the options, and the answer. */
const PASSKEY_TRIES = 2;

export const routes: HostRoutes = {
  "POST setup": signInWithSecret,
  "POST api/code": async (req, { registry, now, body }) => {
    const code = readCode(body.code);
    const tries = await triesKey(req, "code");
    const hash = code && (await sha256(code));
    if (!registry.mayTry(tries, now, TRIES.code)) return refuse("rate_limited");
    const taken = hash && registry.takeCode(hash, now);
    if (!taken) return refuse("unauthorized");
    registry.wasRight(tries);
    const { tripId, personId } = taken;
    const signedIn = await tripObject(registry.vars, tripId).codeSignIn(signInRequest(req), personId);
    if ("error" in signedIn) return answer(signedIn);
    return answerWithCookie({ id: tripId, slug: registry.trip(tripId)?.slug ?? null }, signedIn.cookie);
  },
  "POST api/passkey/options": async (req, { registry, db, now }) => {
    if (!registry.mayTry(await triesKey(req, "passkey"), now, TRIES.passkey)) return refuse("rate_limited");
    return answer(getOptions(db, req, { now }));
  },
  "POST api/passkey": async (req, ctx) => {
    const { registry, db, now } = ctx;
    const { response, host: onlyHost } = ctx.body;
    const tries = await triesKey(req, "passkey");
    if (!registry.mayTry(tries, now, TRIES.passkey)) return refuse("rate_limited");
    const challenge = takeChallenge(db, response, { purpose: "signin", now });
    const home = challenge && passkeyHome(response);
    if (!home) return refuse("unauthorized");
    if (home === HOST_ACCOUNT.id) {
      if (!(await checkAnswer(db, req, response, challenge, now))) return refuse("unauthorized");
      registry.wasRight(tries, PASSKEY_TRIES);
      registry.log(now, "host signed in");
      return answerWithCookie({ host: true }, await openSession(req, ctx, { passkeyAt: now }));
    }
    if (onlyHost === true) return refuse("forbidden", "this passkey is for a trip"); // before the device is anyone else there
    const signedIn = await tripObject(registry.vars, home).passkeySignIn(signInRequest(req), response, challenge);
    if ("error" in signedIn) return refuse("unauthorized");
    registry.wasRight(tries, PASSKEY_TRIES);
    return answerWithCookie({ id: home, slug: registry.trip(home)?.slug ?? null }, signedIn.cookie);
  },
};

/** POST /setup {secret}: a session that can only create a host passkey. */
async function signInWithSecret(req: Request, ctx: HostCtx) {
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
  return answerWithCookie({ ok: true, passkey: "create" }, await openSession(req, ctx, { enroll: 1 }));
}

/**
 * Whether the host's passkey was made with the setup secret that is set now. Then it opens nothing any more, so a
 * secret that leaks later is worth nothing. Another secret, which only someone with the Cloudflare account can set,
 * opens setup again.
 */
export async function isUsedUp({ db, vars }: Registry) {
  const used = (db.all("SELECT v FROM meta WHERE k = 'setup_used'")[0] as any)?.v;
  return !!used && used === (await sha256(vars.SETUP_SECRET || ""));
}

/* ---------- limits on guessing ---------- */
/** The network of an IPv6 address: its first 64 bits, with "::" written out. */
function networkOf(ip: string) {
  const [start, end] = ip.split("::");
  const left = start.split(":").filter(Boolean);
  const right = (end || "").split(":").filter(Boolean);
  const zeros = end === undefined ? [] : Array(Math.max(0, 8 - left.length - right.length)).fill("0");
  return [...left, ...zeros, ...right]
    .slice(0, 4)
    .map((group) => group.replace(/^0+(?=.)/, ""))
    .join(":");
}
/** What limits on guessing count by. Hashed: the table holds no addresses. */
async function triesKey(req: Request, what: keyof typeof TRIES) {
  const ip = req.headers.get("CF-Connecting-IP") || "";
  const who = ip.includes(":") ? networkOf(ip) : ip;
  return `${what}:${(await sha256(who)).slice(0, 32)}`;
}

/** Only what a sign-in in a trip's object looks at: the body has been read here, and can't be sent on. */
export const signInRequest = (req: Request) =>
  new Request(req.url, {
    headers: { Cookie: req.headers.get("Cookie") || "", "User-Agent": req.headers.get("User-Agent") || "" },
  });
