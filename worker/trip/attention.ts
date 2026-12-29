// What a trip's owner should look at: people who can't get in, a phone that was refused, many places that somebody deleted,
// a trip that is nearly full, and the only passkey. Each is something the owner can put right themselves. What the site's
// host is told about all trips: numbers.ts. Synchronous, no I/O besides db.
import { type Actor, type DB, LIMITS } from "../../lib/schema.ts";
import { DAY_MS } from "../../lib/util.ts";
import { getMeta } from "./db.ts";
import { type Person, isHost, listPeople } from "./people.ts";

const REFUSED_DAYS = 7; // a refused phone is worth a word this long
const DELETED_DAYS = 3; // and so are many deletions
const MANY = 5; // places deleted by one person or assistant

/**
 * Who and what needs the owner. outside: no phone signed in and no invitation that works. late: was to become an owner
 * and made no passkey in time. refused: tried a new phone lately, and still has as many as they may. deleted: how many
 * places somebody else deleted lately that are still gone. onePasskey: there is one in all, and if it is lost nobody
 * can manage the trip.
 */
export function attentionOf(db: DB, actor: Actor, now: number) {
  const people = (listPeople(db, true, now) as any[]).filter((p) => !p.revoked_at);
  const travellers = people.filter((p) => p.role !== "assistant");
  const named = (list: Pick<Person, "id" | "name">[]) => list.map(({ id, name }) => ({ id, name }));
  const isLate = (p: Person) => p.role !== "owner" && !!p.owner_until && p.owner_until <= now;
  const refused = new Set(
    since(db, now - REFUSED_DAYS * DAY_MS, "col = 'people' AND action = 'blocked'").map((row) => row.doc_id),
  );
  return {
    // (someone with a passkey needs no invitation)
    outside: named(travellers.filter((p) => !p.devices.length && !p.invite && !p.passkeys && !isLate(p))),
    late: named(travellers.filter(isLate)),
    refused: named(travellers.filter((p) => refused.has(p.id) && p.devices.length >= p.max_devices)),
    deleted: deletedBy(db, now).filter(({ id }) => id !== actor.id),
    onePasskey: travellers.reduce((n, p) => n + p.passkeys, 0) === 1,
    bytes: Number(getMeta(db, "bytes") || 0),
    limit: LIMITS.tripBytes,
  };
}

/** The history's rows from a moment on that fit a condition. ("at" has no index, so it goes back from the newest.) */
const since = (db: DB, at: number, condition: string) =>
  db.all(
    `SELECT id, who_id, who, doc_id FROM activity
       WHERE id > COALESCE((SELECT id FROM activity WHERE at <= ? ORDER BY id DESC LIMIT 1), 0) AND ${condition}
       ORDER BY id DESC`,
    at,
  ) as any[];

/** Who deleted many places lately that are still gone and can be brought back. */
function deletedBy(db: DB, now: number) {
  const rows = since(
    db,
    now - DELETED_DAYS * DAY_MS,
    `col = 'places' AND action = 'delete' AND data IS NOT NULL
     AND EXISTS (SELECT 1 FROM docs d WHERE d.col = 'places' AND d.id = doc_id AND d.deleted = 1 AND d.version = activity.version)`,
  );
  const by: Map<string, { id: string; name: string; n: number }> = new Map();
  for (const { who_id: id, who: name } of rows) {
    if (!id || isHost({ id })) continue;
    const so = by.get(id) || { id, name, n: 0 };
    by.set(id, { ...so, n: so.n + 1 });
  }
  return [...by.values()].filter(({ n }) => n >= MANY);
}
