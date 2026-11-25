// Who can open the map (D1). Only SHA-256 hashes of secrets are stored, so a database leak reveals no working link.
//
//   people   — a person and their personal link (token_hash). Roles: owner (manages people), editor, viewer (read-only),
//              claude (the MCP connector). The owner adds/removes people and makes new links in the app.
//   retired_links — hashes of links that stopped working (a new link replaced them, or the person was removed), so the
//              page can say "this link has expired" instead of "private".
//   sessions — one row per signed-in device. Opening a personal link creates a session; the device's cookie holds the
//              session's own random token (not the link). The owner sees every device and can sign any one out.
export const ROLES = new Set(["owner", "editor", "viewer", "claude"]);
const CACHE_MS = 10_000;
export const IDLE_DAYS = 30; // devices unused this long are signed out (trip setting idleDays; 0 = never)
const cache = new Map(); // hash → { v, exp }   (per isolate; a revoked device/link stops working within 10 s)

export async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const newToken = () => {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};
export const forgetCache = () => cache.clear();
const remember = (h, v) => { cache.set(h, { v, exp: Date.now() + CACHE_MS }); if (cache.size > 300) cache.delete(cache.keys().next().value); return v; };
const recall = (h) => { const x = cache.get(h); return x && x.exp > Date.now() ? x : null; };
const okToken = (t) => typeof t === "string" && t.length >= 16 && t.length <= 100;

/** Person for a personal link token (used by /join and the Claude connector). */
export async function personForLink(env, token) {
  if (!okToken(token)) return null;
  const h = "L" + (await sha256(token));
  const hit = recall(h); if (hit) return hit.v;
  const row = await env.DB.prepare("SELECT id, name, role, max_devices FROM people WHERE token_hash = ?1 AND revoked_at IS NULL").bind(h.slice(1)).first();
  return remember(h, row ? { id: row.id, name: row.name, role: row.role, maxDevices: row.max_devices ?? 2 } : null);
}

/** Person + session for a device cookie. */
export async function personForSession(env, token) {
  if (!okToken(token)) return null;
  const h = "S" + (await sha256(token));
  const hit = recall(h); if (hit) return hit.v;
  const row = await env.DB.prepare(
    `SELECT s.id sid, s.last_seen, p.id, p.name, p.role, p.lang,
       (SELECT json_extract(data, '$.idleDays') FROM docs WHERE col = 'trip' AND id = 'config' AND deleted = 0) idle
     FROM sessions s JOIN people p ON p.id = s.person_id
     WHERE s.token_hash = ?1 AND s.revoked_at IS NULL AND p.revoked_at IS NULL`
  ).bind(h.slice(1)).first();
  // A device unused for longer than the trip's idleDays (default 30; 0 = never) is signed out: it needs the link again.
  const idle = Number.isInteger(row?.idle) ? row.idle : IDLE_DAYS;
  if (row && idle > 0 && row.last_seen && row.last_seen < Date.now() - idle * 86_400_000) {
    await env.DB.prepare("UPDATE sessions SET revoked_at = ?1 WHERE id = ?2").bind(Date.now(), row.sid).run().catch(() => {});
    return remember(h, null);
  }
  return remember(h, row ? { id: row.id, name: row.name, role: row.role, lang: row.lang, sessionId: row.sid } : null);
}

/** A short, human description of the device from its User-Agent. */
export function deviceName(ua = "") {
  const os = /iPhone/.test(ua) ? "iPhone" : /iPad/.test(ua) ? "iPad" : /Android/.test(ua) ? (ua.match(/Android [\d.]+; ([^;)]+?)(?: Build|\))/)?.[1]?.trim() || "Android") :
    /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows PC" : /Linux/.test(ua) ? "Linux" : "Device";
  const br = /EdgA?\//.test(ua) ? "Edge" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return br ? `${os} · ${br}` : os;
}

/** Create a session for a person (after they opened their link). Returns the cookie token. */
export async function createSession(env, person, request) {
  const token = newToken(), now = Date.now(), cf = request.cf || {};
  const ua = (request.headers.get("User-Agent") || "").slice(0, 300);
  const place = [cf.city, cf.country].filter(Boolean).join(", ").slice(0, 80) || null;
  await env.DB.prepare(
    "INSERT INTO sessions (id, token_hash, person_id, created_at, last_seen, user_agent, device, place) VALUES (?1, ?2, ?3, ?4, ?4, ?5, ?6, ?7)"
  ).bind(crypto.randomUUID(), await sha256(token), person.id, now, ua, deviceName(ua), place).run();
  return token;
}

/** Note that a device was active (at most once every 5 minutes per device and isolate). */
const seen = new Map();
export function touch(env, sessionId, request) {
  if (!sessionId) return null;
  const now = Date.now();
  if ((seen.get(sessionId) || 0) > now - 300_000) return null;
  seen.set(sessionId, now);
  const cf = request.cf || {}, place = [cf.city, cf.country].filter(Boolean).join(", ").slice(0, 80) || null;
  return env.DB.prepare("UPDATE sessions SET last_seen = ?1, place = COALESCE(?2, place) WHERE id = ?3").bind(now, place, sessionId).run().catch(() => {});
}

const NAME = /^[\p{L}\p{M}\p{N} .'’-]{1,40}$/u; // \p{M}: combining marks (Hindi, Thai, Vietnamese…)
export const validName = (n) => typeof n === "string" && NAME.test(n.trim());

/** Everyone, for the owner: people with their devices. Others get names and roles only. */
export async function listPeople(env, forOwner) {
  const { results: people } = await env.DB.prepare(
    "SELECT id, name, role, lang, max_devices, created_at, created_by, revoked_at FROM people ORDER BY revoked_at IS NOT NULL, created_at"
  ).all();
  if (!forOwner) return people.filter((p) => !p.revoked_at).map(({ id, name, role, lang }) => ({ id, name, role, lang }));
  const { results: sessions } = await env.DB.prepare(
    "SELECT id, person_id, created_at, last_seen, device, place, revoked_at FROM sessions WHERE revoked_at IS NULL ORDER BY last_seen DESC"
  ).all();
  return people.map((p) => ({ ...p, devices: sessions.filter((s) => s.person_id === p.id) }));
}

/** Was this once a real link (replaced or its person removed)? Then the page says "expired" rather than "private". */
export async function linkRetired(env, token) {
  if (!okToken(token)) return false;
  const row = await env.DB.prepare("SELECT 1 FROM retired_links WHERE token_hash = ?1").bind(await sha256(token)).first().catch(() => null);
  return !!row;
}
/** The trip owner's name (for "ask <owner> for a new link"). */
let ownerMemo = { v: null, exp: 0 };
export async function ownerName(env) {
  if (ownerMemo.exp > Date.now()) return ownerMemo.v;
  const row = await env.DB.prepare("SELECT name FROM people WHERE role = 'owner' AND revoked_at IS NULL ORDER BY created_at LIMIT 1").first().catch(() => null);
  ownerMemo = { v: row?.name || null, exp: Date.now() + 60_000 };
  return ownerMemo.v;
}
/** Statement that remembers a person's current link as retired (run before it changes or the person is removed). */
export const retireStmt = (env, personId, now, why) =>
  env.DB.prepare("INSERT OR IGNORE INTO retired_links (token_hash, person_id, retired_at, why) SELECT token_hash, id, ?2, ?3 FROM people WHERE id = ?1").bind(personId, now, why);

/** Devices a person may be signed in on at once. */
export const MAX_DEVICES = { min: 1, max: 5, default: 2 };
/** How many devices this person is signed in on now (read fresh: the limit is checked against it). */
export async function devicesInUse(env, personId) {
  const r = await env.DB.prepare("SELECT COUNT(*) n FROM sessions WHERE person_id = ?1 AND revoked_at IS NULL").bind(personId).first();
  return r?.n || 0;
}

/** The trip's first owner (its creator): other admins can't change their access. */
export async function firstOwnerId(env) {
  const r = await env.DB.prepare("SELECT id FROM people WHERE role = 'owner' AND revoked_at IS NULL ORDER BY created_at LIMIT 1").first();
  return r?.id || null;
}
