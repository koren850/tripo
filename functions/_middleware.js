// Private access + security headers for every response.
// People (table `people`, managed in the app by the owner) open their personal link /join/<token> once per device:
// that creates a device session, and the device keeps the session's own token in an HttpOnly cookie (1 year).
// Claude connector: /mcp/<token> of a person with role "claude". Only hashes are stored (lib/people.js).
import { personForLink, personForSession, createSession, touch, linkRetired, ownerName, devicesInUse, deviceName } from "../lib/people.js";
import { logStmt, broadcast } from "../lib/store.js";
import { tripLangs, serverStrings, SERVER_KEYS } from "../lib/langs.js";
import { acceptedLangs, bestLang } from "../lib/shared.js";
const COOKIE = "pt";

const SECURITY = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join("; "),
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

function withHeaders(res, extra = {}) {
  if (res.status === 101) return res; // WebSocket upgrade: pass through untouched
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries({ ...SECURITY, ...extra })) r.headers.set(k, v);
  return r;
}

const cookie = (token) => `${COOKIE}=${token}; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Lax`;
function readCookie(req) {
  const m = (req.headers.get("Cookie") || "").match(/(?:^|;\s*)pt=([A-Za-z0-9_-]{16,100})/);
  return m ? m[1] : null;
}

// The locked page speaks the visitor's language when the trip has it (dictionaries live in the trip's database).
// kind: "private" (no or unknown link), "expired" (a link that was replaced or whose person was removed),
// "signedout" (this device had a session that was signed out), "full" (the link is already signed in on as many devices
// as it may be). All but "private" name the owner to ask.
const LOCKED = { private: SERVER_KEYS.slice(0, 2), expired: SERVER_KEYS.slice(2, 4), signedout: SERVER_KEYS.slice(4, 6), full: SERVER_KEYS.slice(6, 8) };
const locked = async (req, env, kind = "private") => {
  const al = req?.headers.get("Accept-Language") || "";
  // Only look up the trip's languages when the visitor reads something other than English.
  const wantsOther = acceptedLangs(al).some((x) => !x.startsWith("en"));
  const langs = env && wantsOther ? await tripLangs(env, { fresh: false }).catch(() => ["en"]) : ["en"];
  const l = bestLang(al, langs);
  const keys = LOCKED[kind] || LOCKED.private;
  let [h, p] = env ? await serverStrings(env, l, keys) : keys;
  if (kind !== "private") { const o = (env && (await ownerName(env))) || "the trip owner"; p = p.replace("{owner}", o); }
  const esc = (x) => x.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<!doctype html><html lang="${l}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Trip map</title><body style="font:16px system-ui;padding:40px 20px;text-align:center;color:#14202b;background:#f4f6f8">
<h1 style="font-size:22px">${esc(h)}</h1><p>${esc(p)}</p></body></html>`;
};

const deny = async (isApi, req, env, kind) => withHeaders(new Response(isApi ? JSON.stringify({ error: "unauthorized" }) : await locked(req, env, kind), {
  status: 401, headers: { "content-type": isApi ? "application/json" : "text/html; charset=utf-8", "Cache-Control": "no-store" },
}));

export async function onRequest(ctx) {
  const { request, env, next } = ctx;
  const url = new URL(request.url);
  const join = url.pathname.match(/^\/join\/([A-Za-z0-9_-]{16,})\/?$/);
  if (join) {
    const p = await personForLink(env, join[1]);
    if (!p || p.role === "claude") {
      const kind = !p && (await linkRetired(env, join[1])) ? "expired" : "private";
      return withHeaders(new Response(await locked(request, env, kind), { status: kind === "expired" ? 410 : 403, headers: { "content-type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }));
    }
    // Already signed in on this device as the same person: keep that session (no duplicate device entries).
    const existing = await personForSession(env, readCookie(request));
    if (existing && existing.id === p.id) return withHeaders(new Response(null, { status: 302, headers: { Location: "/", "Cache-Control": "no-store" } }));
    // Each link works on a limited number of devices (set per person by the owner): a leaked link can't add more. The
    // attempt is logged, so the owner sees it in Activity.
    if ((await devicesInUse(env, p.id)) >= (p.maxDevices ?? 2)) {
      const cf = request.cf || {}, where = [cf.city, cf.country].filter(Boolean).join(", ");
      const dev = deviceName(request.headers.get("User-Agent") || "");
      ctx.waitUntil(logStmt(env, Date.now(), "🔒", "blocked", "people", p.id, p.name, { device: [dev + (where ? ` · ${where}` : ""), null] }).run()
        .then(() => broadcast(env, { type: "security" })).catch(() => {}));
      return withHeaders(new Response(await locked(request, env, "full"), { status: 403, headers: { "content-type": "text/html; charset=utf-8", "Cache-Control": "no-store" } }));
    }
    const token = await createSession(env, p, request);
    // Every new sign-in is in the history (who, which device, where), and the owner's screens refresh.
    const cf = request.cf || {}, where = [cf.city, cf.country].filter(Boolean).join(", ");
    ctx.waitUntil(logStmt(env, Date.now(), p.name, "signin", "people", p.id, p.name, { device: [deviceName(request.headers.get("User-Agent") || "") + (where ? ` · ${where}` : ""), null] }).run()
      .then(() => broadcast(env, { type: "people" })).catch(() => {}));
    return withHeaders(new Response(null, { status: 302, headers: { Location: "/", "Set-Cookie": cookie(token), "Cache-Control": "no-store" } }));
  }

  if (url.pathname.startsWith("/mcp/") || url.pathname === "/mcp") {
    const m = url.pathname.match(/^\/mcp\/([A-Za-z0-9_-]{16,100})\/?$/);
    const p = m && (await personForLink(env, m[1]));
    if (!p || p.role !== "claude") return deny(true);
    ctx.data.user = p.name; ctx.data.role = "claude"; ctx.data.personId = p.id;
    return withHeaders(await next(), { "Cache-Control": "no-store" });
  }

  const raw = readCookie(request);
  let person = await personForSession(env, raw), setCookie = null;
  if (!person && raw) {
    // Devices signed in before device sessions existed hold the personal link itself: move them to a session.
    const p = await personForLink(env, raw);
    if (p && p.role !== "claude") {
      // Upgrade on one request per page load (not on each of the many tile/photo requests that arrive together).
      if (url.pathname === "/" || url.pathname === "/api/docs") {
        const token = await createSession(env, p, request);
        setCookie = cookie(token);
        person = await personForSession(env, token);
      } else person = { ...p, sessionId: null };
    }
  }
  const who = person && person.role !== "claude" ? person.name : null;
  const isApi = url.pathname.startsWith("/api/");
  // A device whose cookie no longer works was signed out (or its person removed): say so, and who to ask.
  if (!who) return deny(isApi, request, env, raw ? "signedout" : "private");

  // Cross-site protection: anything that changes data (and the live socket) must come from this site.
  const changes = !["GET", "HEAD", "OPTIONS"].includes(request.method) || request.headers.get("Upgrade") === "websocket";
  if (changes) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return withHeaders(Response.json({ error: "bad_origin" }, { status: 403 }));
    if (!origin && request.headers.get("Sec-Fetch-Site") && request.headers.get("Sec-Fetch-Site") !== "same-origin")
      return withHeaders(Response.json({ error: "bad_origin" }, { status: 403 }));
  }

  ctx.data.user = who; ctx.data.role = person.role; ctx.data.personId = person.id; ctx.data.sessionId = person.sessionId; ctx.data.lang = person.lang || "en";
  const t = touch(env, person.sessionId, request);
  if (t) ctx.waitUntil(t);
  const res = await next();
  if (res.status === 101) return res;
  const p = url.pathname;
  // The page and manifest must always be revalidated so updates show up. (sw.js, precache.json and the hashed assets
  // are served without a Function: static/_routes.json, their headers in static/_headers.)
  const extra = p === "/" || p.endsWith(".html") || p.endsWith(".webmanifest")
    ? { "Cache-Control": "no-cache" }
    : p.startsWith("/assets/") ? { "Cache-Control": "public, max-age=31536000, immutable" } : {};
  const out = withHeaders(res, extra);
  if (setCookie) out.headers.append("Set-Cookie", setCookie);
  return out;
}
