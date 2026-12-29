// What things are called: documents, people, photos, the tokens and cookies of a trip, and its page address.
import type { Collection } from "./types.ts";
import { isLangCode } from "./languages.ts";
import { plainWords } from "./util.ts";

/* ---------- documents ---------- */
/** The kinds of documents (docs.col). */
export const COLLECTIONS: Collection[] = ["trip", "places", "marks", "comments", "meet", "i18n"];
/** The ids in the collection "trip": the settings and the trip info. */
export const TRIP_DOCS: string[] = ["config", "brief"];
/** What the doc route takes. Meet pins (POST meet) and languages (admin/strings) have their own routes. */
export const DOC_COLLECTIONS: Collection[] = ["trip", "places", "marks", "comments"];

/** A trip's id. */
export const TRIP_ID: RegExp = /^[a-z0-9]{6,24}$/;
export const PERSON_ID: RegExp = /^[A-Za-z0-9_-]{1,64}$/; // no dots: a mark's id is <placeId>.<personId>
/** A document's id (the languages, marks, comments and pins have stricter ones: validId). */
export const DOC_ID: RegExp = /^[A-Za-z0-9_\-.~:@+]{1,200}$/;
/** The two ids in the id of a mark (someone's "want to go" on a place), "<placeId>.<personId>", or null. Split at
 *  the last dot: a place's id may have dots, a person's never has. */
export function parseMarkId(id: string): { placeId: string; personId: string } | null {
  const at = String(id).lastIndexOf(".");
  const placeId = String(id).slice(0, at);
  const personId = String(id).slice(at + 1);
  return at > 0 && DOC_ID.test(placeId) && PERSON_ID.test(personId) ? { placeId, personId } : null;
}
const COMMENT_KEY = /^[A-Za-z0-9_-]{1,40}$/;
/** The three parts in the id of a comment on a place, "<placeId>.<personId>.<key>", or null: whose it is stands in its
 *  name, like a mark's, so that nobody can write one as somebody else. */
export function parseCommentId(id: string): { placeId: string; personId: string; key: string } | null {
  const at = String(id).lastIndexOf(".");
  const mark = parseMarkId(String(id).slice(0, Math.max(at, 0)));
  const key = String(id).slice(at + 1);
  return mark && COMMENT_KEY.test(key) ? { ...mark, key } : null;
}
/** Whose a mark or a comment is: the person's id, or null. */
export const personOf = (col: string, id: string): string | null =>
  (col === "comments" ? parseCommentId(id) : parseMarkId(id))?.personId ?? null;
/** Whether col/id names a document at all. */
export function validId(col: string, id: unknown): boolean {
  if (typeof id !== "string") return false;
  if (col === "trip") return TRIP_DOCS.includes(id);
  if (col === "places") return DOC_ID.test(id);
  if (col === "marks") return !!parseMarkId(id);
  if (col === "comments") return !!parseCommentId(id);
  if (col === "meet") return PERSON_ID.test(id);
  return col === "i18n" && isLangCode(id) && id !== "en";
}

/* ---------- edits, photos, tokens, cookies ---------- */
/** x-op-id: random, made by the app once per edit. */
export const OP_ID: RegExp = /^[A-Za-z0-9_-]{8,64}$/;
/** A photo's id; with -s its small version. */
export const BLOB_ID: RegExp = /^[0-9a-f]{32}(-s)?$/;
const SECRET = /^[A-Za-z0-9_-]{16,100}$/;
/** "<tripId>~<secret>" (invitations, session cookies, assistants' tokens) → {tripId, secret}, or null. */
export function parseToken(token: unknown): { tripId: string; secret: string } | null {
  const [tripId, secret, more] = typeof token === "string" ? token.split("~") : [];
  return more === undefined && TRIP_ID.test(tripId || "") && SECRET.test(secret || "") ? { tripId, secret } : null;
}
const SITE = "site"; // too short for a trip's id
/** The secret of the token of an assistant of the whole site, "site~<secret>", or null. */
export function parseSiteToken(token: unknown): string | null {
  const [site, secret, more] = typeof token === "string" ? token.split("~") : [];
  return more === undefined && site === SITE && SECRET.test(secret || "") ? secret : null;
}
/** The token of an assistant of the whole site. */
export const siteToken = (secret: string): string => `${SITE}~${secret}`;
/** The cookie of one trip. __Host- : only over https, only for this address, for all of its paths. */
export const cookieName = (tripId: string): string => `__Host-tm_${tripId}`;
/** The cookie of the site's host. */
export const HOST_COOKIE = "__Host-tm_host";

/* ---------- a trip's page: /<slug>/ ---------- */
/** First path parts that mean something else. Files need no entry: a slug has no dot. */
export const RESERVED_SLUGS: string[] = [
  "t",
  "api",
  "join",
  "setup",
  "mcp",
  "assets",
  "home",
  "new",
  "admin",
  "settings",
  "people",
  "login",
  "signin",
  "about",
  "help",
  "privacy",
  "static",
  "public",
  "cdn-cgi",
  "index",
  "sw",
  "manifest",
  "favicon",
];
/** The shape of a page address. okSlug also refuses the reserved words. */
export const SLUG: RegExp = /^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/;
/** Whether a trip may be called this (that no other trip is: ask the Registry). */
export const okSlug = (slug: unknown): slug is string =>
  typeof slug === "string" && SLUG.test(slug) && !RESERVED_SLUGS.includes(slug);
/** A first suggestion from the trip's city and start date: "lisbon-2027". The Registry adds -2, -3… when it is
 *  taken. */
export function suggestSlug(city?: string | null, start?: string | null): string {
  const plain = plainWords(city || "", 30);
  const year = /^\d{4}/.exec(String(start || ""))?.[0];
  // A trip without a city is called by its name, which often ends in the year; and of "ליסבון 2027" only that is left.
  const words = /[a-z]/.test(plain) ? plain.replace(new RegExp(`-${year}$`), "") : "";
  const slug = [words || "trip", year].filter(Boolean).join("-");
  return okSlug(slug) ? slug : `trip-${slug}`;
}
