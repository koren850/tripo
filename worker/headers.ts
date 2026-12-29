// Security headers, the same for what the Worker answers and for the static files (static/_headers, which Cloudflare
// serves without running the Worker; test/unit/headers.test.mjs checks that both are equal).
import { GEOCODER, TILE_HOST } from "../lib/geo.ts";

/** What a page may load and send, and where to. */
const CSP = {
  "default-src": "'self'",
  "script-src": "'self'",
  "style-src": "'self' 'unsafe-inline'",
  "img-src": `'self' data: blob: ${TILE_HOST}`,
  "font-src": "'self'",
  "connect-src": `'self' ${TILE_HOST} ${new URL(GEOCODER.url).origin}`,
  "worker-src": "'self'",
  "manifest-src": "'self'",
  "base-uri": "'none'",
  "form-action": "'self'",
  "frame-ancestors": "'none'",
  "object-src": "'none'",
};
/** Every header. A new outside host goes in CSP above, in static/_headers and in PRIVACY.md. */
export const SECURITY = {
  "Content-Security-Policy": Object.entries(CSP)
    .map(([directive, sources]) => `${directive} ${sources}`)
    .join("; "),
  "Strict-Transport-Security": "max-age=31536000",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(self), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Robots-Tag": "noindex, nofollow",
};

/** The response with the security headers. Nothing the Worker answers is stored unless it says so itself. */
export function secure(res: Response) {
  if (res.status === 101) return res; // a socket: passed on untouched
  const out = new Response(res.body, res);
  for (const [name, value] of Object.entries(SECURITY)) if (!out.headers.has(name)) out.headers.set(name, value); // /join has a stricter Referrer-Policy
  if (!out.headers.has("Cache-Control")) out.headers.set("Cache-Control", "no-store");
  return out;
}
