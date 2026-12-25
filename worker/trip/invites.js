// Invitations: a personal one, the group link, and those that the host makes for a trip's owner. Synchronous, no I/O
// besides db. Using one: worker/join.js. The rules: docs/CONTRACTS.md, "Invitations".
import { LIMITS, fail } from "../../lib/schema.js";
import { DAY_MS } from "../../lib/util.js";
import { HOST, logAccess } from "./access-log.js";
import { OWNER_MS, addPerson, everyone, isWhole, personOf } from "./people.js";
/**
 * @typedef {import("../../lib/schema.js").DB} DB
 * @typedef {import("../../lib/schema.js").Role} Role
 * @typedef {import("../../lib/schema.js").Failure} Failure
 * @typedef {import("./people.js").Person} Person
 * @typedef {import("./access-log.js").Who} Who
 * @typedef {{id: string, token_hash: string, person_id: string | null, role: Role | null, enroll: number, created_at: number, expires_at: number, max_uses: number, uses: number, revoked_at: number | null}} Invite
 */

/** How many people can join with the group link. */
const GROUP_USES = { min: 1, max: 60, default: 20 };
/** Who the history names for the group link. */
const GROUP = { id: "group", name: "group" };

/** As part of a query: an invitation that still works at the moment given. */
const LIVE = "revoked_at IS NULL AND expires_at > ? AND uses < max_uses";
/**
 * The invitation with this secret, if it can be used now.
 * @param {DB} db @param {string} hash @param {number} now
 * @returns {Invite | undefined}
 */
export function liveInvite(db, hash, now) {
  const invite = /** @type {any} */ (db.all(`SELECT * FROM invites WHERE token_hash = ? AND ${LIVE}`, hash, now)[0]);
  return invite && (!invite.person_id || personOf(db, invite.person_id)) ? invite : undefined;
}
/**
 * Who made this invitation, if they are still on the trip: the history has it, written in the same moment. Not the host,
 * who has no name here.
 * @param {DB} db @param {Invite} invite
 */
export function inviterOf(db, invite) {
  const row = /** @type {any} */ (
    db.all(
      `SELECT who_id FROM activity WHERE col = 'people' AND action = 'new-link' AND doc_id = ? AND at = ?
       ORDER BY id DESC LIMIT 1`,
      invite.person_id || GROUP.id,
      invite.created_at,
    )[0]
  );
  return row && row.who_id !== invite.person_id ? personOf(db, row.who_id) : undefined;
}
/**
 * The invitations that still work, without their secrets (only a hash is kept).
 * @param {DB} db @param {number} now
 */
export const listInvites = (db, now) =>
  /** @type {any[]} */ (
    db.all(
      `SELECT id, person_id, role, created_at, expires_at, max_uses, uses FROM invites
       WHERE ${LIVE} ORDER BY created_at DESC`,
      now,
    )
  );
/** End every invitation of a person that still works. */
export const endInvites = (db, personId, now) =>
  db.run("UPDATE invites SET revoked_at = ? WHERE person_id = ? AND revoked_at IS NULL", now, personId);

/* ---------- making and ending one ---------- */
/**
 * What is wrong with how long an invitation is to work, or null.
 * @param {unknown} days
 */
export function badDays(days = LIMITS.inviteDays.default) {
  const { min, max } = LIMITS.inviteDays;
  return isWhole(days, min, max) ? null : fail("invalid_argument", `days: ${min} to ${max}`);
}
/**
 * Whether an invitation for this person is an owner's, which needs the passkey again.
 * @param {DB} db @param {string} id
 */
export const inviteIsGuarded = (db, id) => {
  const person = personOf(db, id);
  return person?.role === "owner" || !!person?.owner_until;
};

/**
 * Make an invitation: for a person (once; their earlier one stops working), or the group link (role, max_uses; the
 * earlier one stops working). One for an owner, or for someone who is to be one, lets them create a passkey (enroll).
 * @param {DB} db @param {{by: Who, now: number, tokenHash: string, person?: unknown, role?: unknown, days?: unknown, max_uses?: unknown}} o
 * @returns {{id: string, person: Person | null, expires_at: number} | Failure}
 */
export function makeInvite(db, { by, now, tokenHash, person, role, days = LIMITS.inviteDays.default, max_uses }) {
  const wrongDays = badDays(days);
  if (wrongDays) return wrongDays;
  if ((person === undefined) === (role === undefined))
    return fail("invalid_argument", "send person, or role for the group link");
  const invite = { by, now, tokenHash, expiresAt: now + /** @type {number} */ (days) * DAY_MS };
  return role === undefined ? invitePerson(db, person, invite) : inviteGroup(db, role, max_uses, invite);
}
/** What both kinds of invitation need. @typedef {{by: Who, now: number, tokenHash: string, expiresAt: number}} NewInvite */
/**
 * The group link: whoever has it joins with this role. The one before it ends.
 * @param {DB} db @param {unknown} role @param {unknown} maxUses @param {NewInvite} invite
 */
function inviteGroup(db, role, maxUses, invite) {
  const { by, now, expiresAt } = invite;
  const uses = maxUses ?? GROUP_USES.default;
  if (typeof role !== "string" || !["editor", "member", "viewer"].includes(role))
    return fail("invalid_argument", "role: editor, member or viewer");
  if (!isWhole(uses, GROUP_USES.min, GROUP_USES.max))
    return fail("invalid_argument", `max_uses: ${GROUP_USES.min} to ${GROUP_USES.max}`);
  return db.tx(() => {
    db.run("UPDATE invites SET revoked_at = ? WHERE person_id IS NULL AND revoked_at IS NULL", now);
    const id = saveInvite(db, invite, { role, uses: /** @type {number} */ (uses) });
    logAccess(db, {
      now,
      by,
      action: "new-link",
      person: GROUP,
      changes: { role: [null, role], max_uses: [null, uses] },
    });
    return { id, person: null, expires_at: expiresAt };
  });
}
/**
 * An invitation for one person, once. The one they had ends.
 * @param {DB} db @param {unknown} personId @param {NewInvite} invite
 */
function invitePerson(db, personId, invite) {
  const { by, now, expiresAt } = invite;
  const person = typeof personId === "string" ? personOf(db, personId) : undefined;
  if (!person) return fail("not_found");
  if (person.role === "assistant")
    return fail("invalid_argument", "an assistant has a connector token, not an invitation");
  return db.tx(() => {
    const isOwners = person.role === "owner" || !!person.owner_until;
    endInvites(db, person.id, now);
    const id = saveInvite(db, invite, { personId: person.id, enroll: isOwners ? 1 : 0, uses: 1 });
    if (person.owner_until)
      db.run("UPDATE people SET owner_until = ? WHERE id = ?", Math.max(now + OWNER_MS, expiresAt), person.id);
    logAccess(db, { now, by, action: "new-link", person });
    return { id, person, expires_at: expiresAt };
  });
}
/**
 * Write an invitation down. personId, or role for the group link. enroll: 1 for an owner's.
 * @param {DB} db @param {NewInvite} invite
 * @param {{personId?: string | null, role?: string | null, enroll?: number, uses: number}} o
 * @returns {string} its id
 */
function saveInvite(db, { now, tokenHash, expiresAt }, { personId = null, role = null, enroll = 0, uses }) {
  const id = crypto.randomUUID();
  db.run(
    `INSERT INTO invites (id, token_hash, person_id, role, enroll, created_at, expires_at, max_uses)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    tokenHash,
    personId,
    role,
    enroll,
    now,
    expiresAt,
    uses,
  );
  return id;
}

/**
 * End an invitation that still works. One that was just used can't be ended any more: that would tell the owner that
 * nobody came in, when someone did.
 * @param {DB} db @param {{by: Who, now: number, id: string}} o
 * @returns {{ok: true} | Failure}
 */
export function endInvite(db, { by, now, id }) {
  const invite = /** @type {any} */ (
    db.all(
      `SELECT i.person_id, p.name FROM invites i LEFT JOIN people p ON p.id = i.person_id
       WHERE i.id = ? AND i.revoked_at IS NULL AND i.expires_at > ? AND i.uses < i.max_uses`,
      id,
      now,
    )[0]
  );
  if (!invite) return fail("not_found");
  const person = invite.person_id ? { id: invite.person_id, name: invite.name } : GROUP;
  return db.tx(() => {
    db.run("UPDATE invites SET revoked_at = ? WHERE id = ?", now, id);
    logAccess(db, { now, by, action: "end-link", person });
    return { ok: true };
  });
}

/* ---------- for the host ---------- */
/**
 * An owner whom the host adds: a viewer who becomes an owner by creating a passkey, with an invitation. The first person
 * of a new trip (POST /api/trips), or the host, who joins one (POST /api/trips/:id/join-link).
 * @param {DB} db @param {{now: number, name: unknown, lang?: unknown, tokenHash: string}} o
 */
export function addOwner(db, { now, name, lang, tokenHash }) {
  return db.tx(() => {
    const person = addPerson(db, { by: HOST, now, name, role: "owner", lang });
    if ("error" in person) return person;
    return makeInvite(db, { by: HOST, now, tokenHash, person: person.id });
  });
}

/**
 * The host's way to give a trip back to its owner (POST /api/trips/:id/owner-link): the named one, or the first owner,
 * or who is to be the first. The history shows it.
 * @param {DB} db @param {{now: number, tokenHash: string, person?: string}} o
 */
export function ownerInvite(db, { now, tokenHash, person: personId }) {
  const owners = everyone(db)
    .filter((p) => !p.revoked_at && (p.role === "owner" || p.owner_until))
    .sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
  const owner = personId === undefined ? owners[0] : owners.find((p) => p.id === personId);
  return owner ? makeInvite(db, { by: HOST, now, tokenHash, person: owner.id }) : fail("not_found");
}
