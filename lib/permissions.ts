// Who may do what: the roles, the passkey that makes an owner one, and who may write which document. The store asks
// writeRefusal for every edit; routes and the connector add no rules of their own. docs/CONTRACTS.md, "Roles".
import type { Actor, Doc, Failure, Mode, Role } from "./types.ts";
import { personOf } from "./ids.ts";
import { LIMITS, fail } from "./limits.ts";
import { isObject } from "./util.ts";

/** What a person can be in a trip. */
export const ROLES: Role[] = ["owner", "editor", "member", "viewer", "assistant"];

/* ---------- owners prove who they are with a passkey ---------- */
/** The role a session acts with. Only a session that has checked the owner's passkey is an owner; until then an owner
 *  can only look. person: {role}, session: {passkey_at}. */
export const actingRole = (person: { role: Role }, session: { passkey_at?: number | null } | null | undefined): Role =>
  person.role === "owner" && !session?.passkey_at ? "viewer" : person.role;
/** Whether the passkey was checked in the last few minutes (the actions that need this are listed in
 *  docs/CONTRACTS.md). */
export const isFresh = (session: { passkey_at?: number | null } | null | undefined, now: number): boolean =>
  !!session?.passkey_at && now >= session.passkey_at && now - session.passkey_at <= LIMITS.freshMs;

/* ---------- who may write what ---------- */
/** Whether a patch of a place holds only what a member may send: whether it is done, and notes on it (and their
 *  translations). langs: the trip's languages (null: not checked). */
function isMembersPatch(body: Doc, langs: string[] | null) {
  const isNotesTranslation = (tr: unknown) =>
    isObject(tr) &&
    Object.entries(tr).every(
      ([lang, texts]) =>
        isObject(texts) && (!langs || langs.includes(lang)) && Object.keys(texts).every((field) => field === "notes"),
    );
  return Object.entries(body).every(
    ([field, value]) => field === "done" || field === "notes" || (field === "tr" && isNotesTranslation(value)),
  );
}

/**
 * Why this actor can't make this write (a Failure), or null when they may.
 * w: {col, id, mode, body (cleaned), deleted: the document is deleted now (pass it for every mode),
 * theirs: this person added the place, and if it is deleted, deleted it themselves; allow: the trip's config.assistant,
 * what its owner lets an assistant do; langs: the trip's languages (null: not checked),
 * the only ones a member may write notes in}.
 */
export function writeRefusal(
  actor: Actor,
  {
    col,
    id,
    mode,
    body = null,
    deleted = false,
    theirs = false,
    allow = null,
    langs = null,
  }: {
    col: string;
    id: string;
    mode: Mode;
    body?: Doc | null;
    deleted?: boolean;
    theirs?: boolean;
    allow?: { delete?: boolean; settings?: boolean } | null;
    langs?: string[] | null;
  },
): Failure | null {
  const role = actor?.role;
  const readOnly = fail("read_only");
  const ownerOnly = fail("owner_only");
  if (!ROLES.includes(role) || role === "viewer") return readOnly;
  if (col === "marks" || col === "comments" || col === "meet") {
    const whose = col === "meet" ? id : personOf(col, id);
    const isOwn = whose && whose === actor.id && role !== "assistant" && whose !== "host"; // (the host isn't in the trip)
    return isOwn || (role === "owner" && mode === "delete") ? null : readOnly;
  }
  if (role === "owner") return null;
  // create, set and restore would bring a deleted document back; a patch of a deleted place is the store's 404
  const deleting = mode === "delete" || (deleted && !(col === "places" && mode === "patch"));
  const isContent = col === "places" || (col === "trip" && id === "brief");
  if (role === "assistant") {
    if (body && !isContent && "assistant" in body) return ownerOnly; // never its own permissions
    if (deleting && allow?.delete !== true)
      return fail("owner_only", "the owner can let assistants delete, in the trip's settings");
    if (isContent || allow?.settings === true) return null;
    return fail("owner_only", "the owner can let assistants change settings, in the trip's settings");
  }
  if (role === "member")
    return col === "places" && mode === "patch" && body && isMembersPatch(body, langs) ? null : readOnly;
  // An editor: all content. They delete only places that they added, and take back only their own delete.
  const isOwnDelete = theirs && col === "places" && (mode === "delete" || mode === "restore");
  return isContent && (!deleting || isOwnDelete) ? null : ownerOnly;
}
