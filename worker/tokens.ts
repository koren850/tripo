// Random secrets, their hashes, and cookies. For a trip (sessions, invitations, connector tokens) and for the Registry
// (the host's sessions, codes).
import { CODE } from "../lib/schema.ts";
import { toHex } from "../lib/util.ts";

const digest = async (text: string | undefined) =>
  new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
/** Bytes as base64url, without "=". */
export const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
/**
 * A random secret, as base64url.
 * @param length in bytes
 */
export const randomText = (length: number = 24) => base64url(crypto.getRandomValues(new Uint8Array(length)));
/** The id of a new photo. */
export const newPhotoId = () => toHex(crypto.getRandomValues(new Uint8Array(16)));

/** What the tables keep instead of a secret, as hex. */
export const sha256 = async (text: string) => toHex(await digest(text));

/** The same secret again for the same text, for what may be asked twice (a form that is sent twice). */
export const secretFrom = async (text: string) => base64url((await digest(text)).slice(0, 24));

/**
 * A new secret of a trip: the token to hand out ("<tripId>~<secret>") and the hash to keep, which is of the secret
 * alone.
 */
export async function newToken(tripId: string, secret: string = randomText()) {
  return { token: `${tripId}~${secret}`, hash: await sha256(secret) };
}

/** The token in an address, after /join/ or /mcp/. Some apps write its ~ as %7E. */
export const tokenInPath = (part?: string) => part?.replace(/%7e/i, "~");

/** An "add this phone" code. The alphabet has 32 letters, so every byte gives one fairly. */
export const newCode = () =>
  [...crypto.getRandomValues(new Uint8Array(CODE.length))]
    .map((byte) => CODE.alphabet[byte % CODE.alphabet.length])
    .join("");
/** A code as people type it (small letters, spaces, dashes), or null. */
export function readCode(text: unknown) {
  const code = typeof text === "string" ? text.toUpperCase().replace(/[\s-]/g, "") : "";
  return code.length === CODE.length && [...code].every((c) => CODE.alphabet.includes(c)) ? code : null;
}

/* ---------- cookies ---------- */
const YEAR = 365 * 86_400; // in seconds; renewed while the device is used. Browsers allow at most 400 days
/** No browser keeps a cookie longer, so a session that was not used for so long is of no use. */
export const COOKIE_DAYS = 400;
/** How often it is written down that a session, or an assistant's address, is in use. Its cookie is renewed then
 *  too. */
export const TOUCH_MS = 15 * 60_000;
const FLAGS = "Path=/; Secure; HttpOnly; SameSite=Lax"; // __Host- names need Secure and Path=/, and no Domain
/** A cookie the request brings, or null. */
export function readCookie(req: Request, name: string): string | null {
  for (const part of (req.headers.get("Cookie") || "").split(";")) {
    const at = part.indexOf("=");
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
}
/** The Set-Cookie that keeps a token on the device. */
export const setCookie = (name: string, token: string) => `${name}=${token}; Max-Age=${YEAR}; ${FLAGS}`;
/** The Set-Cookie that removes it. */
export const clearCookie = (name: string) => `${name}=; Max-Age=0; ${FLAGS}`;

/** Whether a request that changes something comes from this site's own pages. A script sends neither header. */
export function sameSite(req: Request) {
  const origin = req.headers.get("Origin");
  const from = req.headers.get("Sec-Fetch-Site");
  if (origin) return origin === new URL(req.url).origin;
  return !from || from === "same-origin";
}

/** The token of an "Authorization: Bearer …" header, or undefined. */
export const bearerOf = (req: Request) => /^Bearer\s+(\S+)$/i.exec(req.headers.get("Authorization") || "")?.[1];
