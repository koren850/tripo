// Random secrets, their hashes, and cookies. For a trip (sessions, invitations, connector tokens) and for the Registry
// (the host's sessions, codes).
import { CODE } from "../lib/schema.js";
import { toHex } from "../lib/util.js";

const digest = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
/**
 * Bytes as base64url, without "=".
 * @param {Uint8Array} bytes
 */
export const base64url = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
/**
 * A random secret, as base64url.
 * @param {number} [length] in bytes
 */
export const randomText = (length = 24) => base64url(crypto.getRandomValues(new Uint8Array(length)));
/** The id of a new photo. */
export const newPhotoId = () => toHex(crypto.getRandomValues(new Uint8Array(16)));

/**
 * What the tables keep instead of a secret, as hex.
 * @param {string} text
 */
export const sha256 = async (text) => toHex(await digest(text));

/**
 * The same secret again for the same text, for what may be asked twice (a form that is sent twice).
 * @param {string} text
 */
export const secretFrom = async (text) => base64url((await digest(text)).slice(0, 24));

/**
 * A new secret of a trip: the token to hand out ("<tripId>~<secret>") and the hash to keep, which is of the secret
 * alone.
 * @param {string} tripId @param {string} [secret]
 */
export async function newToken(tripId, secret = randomText()) {
  return { token: `${tripId}~${secret}`, hash: await sha256(secret) };
}

/**
 * The token in an address, after /join/ or /mcp/. Some apps write its ~ as %7E.
 * @param {string} [part]
 */
export const tokenInPath = (part) => part?.replace(/%7e/i, "~");

/** An "add this phone" code. The alphabet has 32 letters, so every byte gives one fairly. */
export const newCode = () =>
  [...crypto.getRandomValues(new Uint8Array(CODE.length))]
    .map((byte) => CODE.alphabet[byte % CODE.alphabet.length])
    .join("");
/**
 * A code as people type it (small letters, spaces, dashes), or null.
 * @param {unknown} text
 */
export function readCode(text) {
  const code = typeof text === "string" ? text.toUpperCase().replace(/[\s-]/g, "") : "";
  return code.length === CODE.length && [...code].every((c) => CODE.alphabet.includes(c)) ? code : null;
}

/* ---------- cookies ---------- */
const YEAR = 365 * 86_400; // in seconds; renewed while the device is used. Browsers allow at most 400 days
/** No browser keeps a cookie longer, so a session that was not used for so long is of no use. */
export const COOKIE_DAYS = 400;
/** How often it is written down that a session, or an assistant's address, is in use. Its cookie is renewed then too. */
export const TOUCH_MS = 15 * 60_000;
const FLAGS = "Path=/; Secure; HttpOnly; SameSite=Lax"; // __Host- names need Secure and Path=/, and no Domain
/**
 * A cookie the request brings, or null.
 * @param {Request} req @param {string} name
 * @returns {string | null}
 */
export function readCookie(req, name) {
  for (const part of (req.headers.get("Cookie") || "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}
/**
 * The Set-Cookie that keeps a token on the device.
 * @param {string} name @param {string} token
 */
export const setCookie = (name, token) => `${name}=${token}; Max-Age=${YEAR}; ${FLAGS}`;
/**
 * The Set-Cookie that removes it.
 * @param {string} name
 */
export const clearCookie = (name) => `${name}=; Max-Age=0; ${FLAGS}`;

/**
 * Whether a request that changes something comes from this site's own pages. A script sends neither header.
 * @param {Request} req
 */
export function sameSite(req) {
  const origin = req.headers.get("Origin");
  const from = req.headers.get("Sec-Fetch-Site");
  if (origin) return origin === new URL(req.url).origin;
  return !from || from === "same-origin";
}

/**
 * The token of an "Authorization: Bearer …" header, or undefined.
 * @param {Request} req
 */
export const bearerOf = (req) => /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "")?.[1];
