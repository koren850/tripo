// What the host sees of all trips at once: each one in numbers, without opening it, and one trip with its people. The trip's
// own object knows (worker/trip/numbers.js); the Registry keeps its last answer, so that the overview of hundreds of trips
// is one request, and a trip that can't be reached is still shown as it was.
//   GET api/host/overview   {trips: {<id>: Numbers and `at`, `failed`}, waiting, passkeys, devices}
//   GET api/trips/:id       {trip, addresses, numbers, people}
import { fail } from "../../lib/schema.js";
import { answer, refuse } from "../http.js";
import { passkeysOf } from "../passkeys.js";
import { tripObject } from "../router.js";
import { lookOf } from "../trip/numbers.js";
import { HOST_ACCOUNT } from "./passkeys.js";
/** @typedef {import("../registry.js").Registry} Registry @typedef {import("../../lib/schema.js").DB} DB @typedef {import("./handle.js").HostRoutes} HostRoutes */

const FRESH_MS = 3 * 60_000; // a trip's numbers are used this long before it is asked again
const AT_ONCE = 40; // trips asked in one request; the page asks again while others wait
const PATIENCE_MS = 6000; // for one trip: it must not hold up the others

/** How all trips look, as far as they have told it, by id. @param {DB} db */
export const looks = (db) =>
  Object.fromEntries(
    db
      .all("SELECT id, numbers FROM trips WHERE numbers IS NOT NULL")
      .map((row) => [row.id, lookOf(JSON.parse(String(row.numbers)))]),
  );
/** The host is about to change something in this trip (joins it, opens it): the next overview asks it again, however new its
 *  last answer is. @param {DB} db @param {string} id */
export const askAgain = (db, id) =>
  db.run("UPDATE trips SET numbers_at = 0 WHERE id = ? AND numbers_at IS NOT NULL", id);

/** For the host, with a checked passkey. @type {HostRoutes} */
export const routes = {
  "GET api/host/overview": async (_req, { registry, db, now, currentSession }) => {
    const waiting = await refreshNumbers(registry, now);
    if (!currentSession()?.passkey_at) return refuse("unauthorized"); // signed out while the trips answered
    const rows = db.all("SELECT id, numbers, numbers_at FROM trips WHERE numbers_at IS NOT NULL");
    const count = (sql) => Number(/** @type {any} */ (db.all(sql)[0]).n);
    return answer({
      trips: Object.fromEntries(
        rows.map((row) => [row.id, { ...JSON.parse(String(row.numbers)), at: row.numbers_at }]),
      ),
      waiting,
      passkeys: passkeysOf(db, HOST_ACCOUNT.id).length,
      devices: count("SELECT COUNT(*) n FROM sessions WHERE revoked_at IS NULL AND enroll = 0"),
    });
  },
  "GET api/trips/:id": async (_req, { registry, db, now, params: { id }, currentSession }) => {
    if (!registry.trip(id)) return refuse("not_found");
    const details = await soon(tripObject(registry.vars, id).details());
    if (!currentSession()?.passkey_at) return refuse("unauthorized");
    const trip = registry.trip(id);
    if (!trip) return refuse("not_found"); // erased meanwhile
    const old = db.all("SELECT slug FROM slugs WHERE trip_id = ? AND current = 0 ORDER BY slug", id);
    const addresses = old.map((row) => row.slug);
    if ("error" in details) return answer({ trip, addresses, numbers: lastNumbers(db, id), people: null });
    // The lists say the same from now on. (Unless a later request has asked it meanwhile.)
    db.run(
      "UPDATE trips SET numbers = ?, numbers_at = ? WHERE id = ? AND COALESCE(numbers_at, 0) <= ?",
      JSON.stringify(details.numbers),
      now,
      id,
      now,
    );
    return answer({ trip, addresses, ...details });
  },
};

/** What a trip that doesn't answer now said last. @param {DB} db @param {string} id */
function lastNumbers(db, id) {
  const row = db.all("SELECT numbers FROM trips WHERE id = ?", id)[0];
  return { ...JSON.parse(String(row?.numbers ?? "{}")), failed: true };
}
/**
 * Ask the trips whose numbers are old, those that waited longest first. A trip that doesn't answer keeps its last numbers,
 * marked `failed`. Returns how many still wait.
 * @param {Registry} registry @param {number} now
 */
async function refreshNumbers({ db, vars }, now) {
  const due = db.all(
    `SELECT id, numbers, numbers_at FROM trips WHERE status != 'deleted' AND COALESCE(numbers_at, 0) < ?
     ORDER BY COALESCE(numbers_at, 0), id`,
    now - FRESH_MS,
  );
  const asked = due.slice(0, AT_ONCE);
  await Promise.all(
    asked.map(async (row) => {
      const answered = await soon(tripObject(vars, String(row.id)).numbers());
      const numbers =
        "error" in answered ? { ...JSON.parse(String(row.numbers ?? "{}")), failed: true } : answered.numbers;
      // unless another request has asked it meanwhile: its answer may be the newer one
      db.run(
        "UPDATE trips SET numbers = ?, numbers_at = ? WHERE id = ? AND numbers_at IS ?",
        JSON.stringify(numbers),
        now,
        row.id,
        row.numbers_at,
      );
    }),
  );
  return due.length - asked.length;
}

/**
 * A trip's answer, or `unavailable` when it breaks or takes too long.
 * @template T @param {Promise<T>} asked @returns {Promise<T | import("../../lib/schema.js").Failure>}
 */
async function soon(asked) {
  let timer;
  const late = new Promise((_, giveUp) => {
    timer = setTimeout(() => giveUp(new Error("a trip takes too long to answer")), PATIENCE_MS);
  });
  try {
    return await /** @type {Promise<T>} */ (Promise.race([asked, late]));
  } catch (e) {
    console.error(e);
    return fail("unavailable");
  } finally {
    clearTimeout(timer);
  }
}
