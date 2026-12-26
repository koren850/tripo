// What a trip tells the site's host about itself: numbers for their overview of all trips, and the names of its people for
// the page about one trip. Reading only, and only what the host could also see by opening the trip. The Registry asks
// (worker/host/overview.js); nobody else can.
import { LIMITS } from "../../lib/schema.js";
import { DAY_MS } from "../../lib/util.js";
import { getMeta } from "./db.js";
import { read } from "./store.js";
/** @typedef {import("../../lib/schema.js").DB} DB */

const WEEK = 7 * DAY_MS;
const MOST_LANGUAGES = 40; // of a title: a trip can have as many as fit into its settings

/**
 * The trip in numbers. The Registry keeps a copy, so there are no names of people in it.
 * @param {DB} db @param {number} now
 */
export function numbersOf(db, now) {
  const one = (sql, ...values) => /** @type {any} */ (db.all(sql, ...values)[0]);
  const people = one(
    `SELECT COALESCE(SUM(role != 'assistant'), 0) people, COALESCE(SUM(role = 'assistant'), 0) assistants,
       COALESCE(SUM(role = 'owner' AND id IN (SELECT person_id FROM passkeys)), 0) owners
     FROM people WHERE revoked_at IS NULL`,
  );
  // (the host's own visits have no row among the people, so they aren't counted)
  const devices = one(
    `SELECT COUNT(*) n, MAX(COALESCE(s.last_seen, s.created_at)) last,
       COUNT(DISTINCT CASE WHEN COALESCE(s.last_seen, s.created_at) > ? THEN s.person_id END) here
     FROM sessions s JOIN people p ON p.id = s.person_id AND p.revoked_at IS NULL
     WHERE s.revoked_at IS NULL`,
    now - WEEK,
  );
  const changes = one(
    `SELECT COALESCE(SUM(col != 'people' AND action != 'import'), 0) week,
       COALESCE(SUM(col = 'people' AND action = 'blocked'), 0) refused
     FROM activity WHERE id > COALESCE((SELECT id FROM activity WHERE at <= ?1 ORDER BY id DESC LIMIT 1), 0) AND at > ?1`,
    now - WEEK,
  ); // (from the newest row back to the first older one: "at" has no index, and a long history costs a read for each row)
  const changed = one("SELECT at FROM activity WHERE col != 'people' ORDER BY id DESC LIMIT 1");
  const places = one(
    `SELECT COUNT(*) n FROM docs
     WHERE col = 'places' AND deleted = 0 AND COALESCE(json_extract(data, '$.cat'), '') != 'stay'`,
  );
  const photos = one("SELECT COUNT(*) n FROM blobs WHERE id NOT LIKE '%-s'"); // (…-s: the small copy of one)
  return {
    ...lookOf(read(db, "trip", "config")?.data || {}),
    people: Number(people.people),
    assistants: Number(people.assistants),
    owners: Number(people.owners), // with a passkey: they can manage the trip
    waiting: ownerIsInvited(db, now), // nobody can yet, but an owner's invitation still works
    devices: Number(devices.n),
    here: Number(devices.here), // how many people used the trip in the last seven days
    active_at: Number(devices.last) || null,
    changed_at: Number(changed?.at) || null,
    changes: Number(changes.week), // in the last seven days, as are the refused devices
    refused: Number(changes.refused),
    places: Number(places.n),
    photos: Number(photos.n),
    bytes: Number(getMeta(db, "bytes") || 0),
    limit: LIMITS.tripBytes,
    importing: !!getMeta(db, "importing"),
  };
}

/** How the trip looks in a list: its city, dates, colour, kind and titles. @param {any} config its settings */
export const lookOf = ({ city, start, end, color, preset, local }) => ({
  city,
  start,
  end,
  color,
  preset,
  local: titlesOf(local),
});
/** The trip's title and city in its other languages, and nothing else of what is translated. */
function titlesOf(local) {
  if (!local) return undefined;
  const languages = Object.entries(local).slice(0, MOST_LANGUAGES);
  return Object.fromEntries(languages.map(([lang, { title, city }]) => [lang, { title, city }]));
}
/** Whether an invitation that makes someone an owner still waits to be used. @param {DB} db @param {number} now */
const ownerIsInvited = (db, now) =>
  db.all(
    `SELECT 1 FROM invites i JOIN people p ON p.id = i.person_id AND p.revoked_at IS NULL
     WHERE (p.role = 'owner' OR p.owner_until > ?1) AND i.revoked_at IS NULL AND i.expires_at > ?1
       AND i.uses < i.max_uses
     LIMIT 1`,
    now,
  ).length > 0;

/**
 * The trip's people for the host's page about it. will_own: becomes an owner by creating a passkey.
 * @param {DB} db
 */
export const peopleForHost = (db) =>
  db
    .all(
      `SELECT p.id, p.name, p.role, COUNT(s.id) devices, MAX(COALESCE(s.last_seen, s.created_at)) active_at,
         EXISTS (SELECT 1 FROM passkeys k WHERE k.person_id = p.id) passkey, p.owner_until IS NOT NULL will_own
       FROM people p LEFT JOIN sessions s ON s.person_id = p.id AND s.revoked_at IS NULL
       WHERE p.revoked_at IS NULL
       GROUP BY p.id ORDER BY p.created_at, p.id`,
    )
    .map((person) => ({ ...person, passkey: !!person.passkey, will_own: !!person.will_own }));
