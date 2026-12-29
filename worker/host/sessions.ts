// The host's sessions: which device is signed in as whoever runs this site. They are in the Registry, apart from those of
// the trips. A session from the setup secret (`enroll`) can only create a passkey.
//   GET    api/host/sessions       the devices, the one used last first
//   DELETE api/host/sessions/:id   sign one out
//   DELETE api/host/sessions       sign all others out
import type { HostCtx, HostRoutes } from "./handle.ts";
import { type DB, HOST_COOKIE } from "../../lib/schema.ts";
import { DAY_MS } from "../../lib/util.ts";
import { answer, refuse } from "../http.ts";
import { COOKIE_DAYS, TOUCH_MS, randomText, readCookie, setCookie, sha256 } from "../tokens.ts";
import { deviceName } from "../trip/sessions.ts";
import { endVisits } from "./visits.ts";

export type HostSession = {
  id: string;
  token_hash: string;
  created_at: number;
  last_seen: number | null;
  revoked_at: number | null;
  passkey_at: number | null;
  enroll: number;
  device: string | null;
};

/** How long a session from the setup secret waits for its passkey. A page left open must not make one days later. */
const ENROLL_MS = 15 * 60_000;

/** This device's session, as a function to call each time it is needed: after a wait the session may have ended. */
export async function sessionReader(db: DB, req: Request): Promise<() => HostSession | null> {
  const token = readCookie(req, HOST_COOKIE);
  const hash = token && /^[\w-]{16,100}$/.test(token) ? await sha256(token) : null;
  return () => {
    if (!hash) return null;
    const rows = db.all(
      "SELECT * FROM sessions WHERE token_hash = ? AND revoked_at IS NULL AND (enroll = 0 OR created_at > ?)",
      hash,
      Date.now() - ENROLL_MS,
    );
    return (rows[0] as HostSession | undefined) || null;
  };
}

/** A new session on this device; the one that was here ends. Returns its cookie. */
export async function openSession(
  req: Request,
  { db, now, currentSession }: HostCtx,
  { passkeyAt = null, enroll = 0 }: { passkeyAt?: number | null; enroll?: number },
) {
  const token = randomText();
  const hash = await sha256(token);
  db.tx(() => {
    const old = currentSession();
    db.run(
      "DELETE FROM sessions WHERE revoked_at IS NOT NULL OR COALESCE(last_seen, created_at) < ?",
      now - COOKIE_DAYS * DAY_MS,
    );
    db.run(
      "INSERT INTO sessions (id, token_hash, created_at, last_seen, passkey_at, enroll, device) VALUES (?, ?, ?, ?, ?, ?, ?)",
      crypto.randomUUID(),
      hash,
      now,
      now,
      passkeyAt,
      enroll,
      deviceName(req.headers.get("User-Agent")),
    );
    if (old) db.run("DELETE FROM sessions WHERE id = ?", old.id);
  });
  return setCookie(HOST_COOKIE, token);
}

/** The answer to a result, with a cookie. */
export function answerWithCookie(result: object, cookie: string) {
  const res = answer(result);
  res.headers.append("Set-Cookie", cookie);
  return res;
}

/**
 * Now and then, note that the session is in use, and on what (sessions from before that was kept don't say). Whether
 * its cookie should be sent again, so that it lasts.
 */
export function touch(req: Request, db: DB, session: HostSession | null, now: number) {
  if (!session || (session.last_seen || 0) > now - TOUCH_MS) return false;
  const device = deviceName(req.headers.get("User-Agent"));
  db.run("UPDATE sessions SET last_seen = ?, device = ? WHERE id = ?", now, device, session.id);
  return true;
}
/** Send the cookie again, unless the answer sets or removes it itself. */
export function renewCookie(req: Request, res: Response) {
  const token = readCookie(req, HOST_COOKIE);
  if (token && !res.headers.has("Set-Cookie")) res.headers.append("Set-Cookie", setCookie(HOST_COOKIE, token));
}

/* ---------- the list of the host's devices ---------- */
/** For the host, with a checked passkey. Signing out needs no newer check: it only takes access away. */
export const routes: HostRoutes = {
  "GET api/host/sessions": (_req, { db, currentSession }) => {
    const here = currentSession()?.id;
    const sessions = db.all(
      `SELECT id, device, created_at, last_seen FROM sessions
       WHERE revoked_at IS NULL AND enroll = 0 ORDER BY COALESCE(last_seen, created_at) DESC`,
    );
    return answer({ sessions: sessions.map((session) => ({ ...session, here: session.id === here })) });
  },
  "DELETE api/host/sessions/:id": (_req, ctx) => {
    const { db, params, currentSession } = ctx;
    if (params.id === currentSession()?.id) return refuse("invalid_argument", "this device: use DELETE api/host");
    const [ended] = db.all("DELETE FROM sessions WHERE id = ? RETURNING device", params.id);
    if (!ended) return refuse("not_found");
    return signedOut(ctx, 1, ended.device as string | null);
  },
  "DELETE api/host/sessions": (_req, ctx) => {
    const ended = ctx.db.all(
      "DELETE FROM sessions WHERE id != ? RETURNING enroll, revoked_at",
      ctx.currentSession()?.id ?? "",
    );
    // (one from the setup secret goes too, and isn't a device that the list showed)
    const devices = ended.filter((session) => !session.enroll && !session.revoked_at).length;
    return devices ? signedOut(ctx, devices, null) : answer({ ok: true, signedOut: 0 });
  },
};
/**
 * Other devices of the host are out: so are the trips they had opened. (No trip knows from which device it was opened,
 * so this device opens them again too.)
 * @param device the only one
 */
function signedOut({ registry, now }: HostCtx, count: number, device: string | null) {
  registry.log(now, "host devices signed out", device ?? String(count));
  endVisits(registry);
  return answer({ ok: true, signedOut: count });
}
