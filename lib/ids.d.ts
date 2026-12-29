// Types for lib/ids.js.
import type { Collection } from "./schema.js";

/** The kinds of documents (docs.col). */
export const COLLECTIONS: Collection[];
/** The ids in the collection "trip": the settings and the trip info. */
export const TRIP_DOCS: string[];
/** What the doc route takes. */
export const DOC_COLLECTIONS: Collection[];
/** A trip's id. */
export const TRIP_ID: RegExp;
/** A person's id. No dots: a mark's id is <placeId>.<personId>. */
export const PERSON_ID: RegExp;
/** A document's id (the languages, marks and pins have stricter ones: validId). */
export const DOC_ID: RegExp;
/** The header x-op-id: random, made by the app once per edit. */
export const OP_ID: RegExp;
/** A photo's id; with -s its small version. */
export const BLOB_ID: RegExp;
/** "<tripId>~<secret>" (invitations, session cookies, assistants' tokens) → {tripId, secret}, or null. */
export function parseToken(token: unknown): { tripId: string; secret: string } | null;
/** The secret of the token of an assistant of the whole site, "site~<secret>", or null. */
export function parseSiteToken(token: unknown): string | null;
/** The token of an assistant of the whole site. */
export function siteToken(secret: string): string;
/** The cookie of one trip. __Host- : only over https, only for this address, for all of its paths. */
export function cookieName(tripId: string): string;
/** The cookie of the site's host. */
export const HOST_COOKIE: string;
/** The two ids in a mark's id, or null. */
export function parseMarkId(id: string): { placeId: string; personId: string } | null;
/** The three parts of a comment's id, or null. */
export function parseCommentId(id: string): { placeId: string; personId: string; key: string } | null;
/** Whose a mark or a comment is: the person's id, or null. */
export function personOf(col: string, id: string): string | null;
/** First path parts that mean something else. */
export const RESERVED_SLUGS: string[];
/** The shape of a page address. okSlug also refuses the reserved words. */
export const SLUG: RegExp;
/** Whether a trip may be called this (that no other trip is: ask the Registry). */
export function okSlug(slug: unknown): slug is string;
/** A first suggestion from the trip's city and start date: "lisbon-2027". The Registry adds -2, -3… when it is taken. */
export function suggestSlug(city?: string | null, start?: string | null): string;
/** Whether col/id names a document at all. */
export function validId(col: string, id: unknown): boolean;
