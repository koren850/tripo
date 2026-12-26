// Types for lib/permissions.js.
import type { Actor, Doc, Failure, Mode, Role } from "./schema.js";

/** What a person can be in a trip. */
export const ROLES: Role[];
/** The role a session acts with. */
export function actingRole(person: { role: Role }, session: { passkey_at?: number | null } | null | undefined): Role;
/** Whether the passkey was checked in the last few minutes (the actions that need this are listed in docs/CONTRACTS.md). */
export function isFresh(session: { passkey_at?: number | null } | null | undefined, now: number): boolean;
/** Why this actor can't make this write, or null when they may. w: {col, id, mode, body (cleaned), deleted: the document is
 *  deleted now (pass it for every mode), theirs: this person added the place, and if it is deleted, deleted it themselves; allow: the trip's config.assistant, what its owner lets an assistant do; langs: the
 *  trip's languages (null: not checked), the only ones a member may write notes in}. */
export function writeRefusal(
  actor: Actor,
  w: {
    col: string;
    id: string;
    mode: Mode;
    body?: Doc | null;
    deleted?: boolean;
    theirs?: boolean;
    allow?: { delete?: boolean; settings?: boolean } | null;
    langs?: string[] | null;
  },
): Failure | null;
