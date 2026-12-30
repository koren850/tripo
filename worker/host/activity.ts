// What happens on the whole site, and finding a person in it. Each trip is asked at that moment, and nothing of its answer is
// kept here: names of people and what they do stay in their trip.
//   GET api/host/activity?kind=trips&trip=<id>&q&before   {rows, more, silent, left}: the history of the trips and the host's
//                                                         log in one list, newest first
//   GET api/host/people?q&after=<trip id>                 {people, next, silent}: who has this name, in 40 trips at a time
import type { Registry } from "../registry.ts";
import { plainLetters } from "../../lib/util.ts";
import type { HostRoutes } from "./handle.ts";
import { answer, refuse } from "../http.ts";
import { tripObject } from "../router.ts";
import { AT_ONCE, soon } from "./ask.ts";
import { siteLog } from "./log.ts";

const ROWS = 50; // in one answer
const IN_TRIPS = ["owner set trip active", "owner set trip archived"]; // the trip's own history says these too, and who it was
const CURSOR = /^(\d{1,15})\.(\d{1,15})\.([\w-]*)$/;
const textOf = (query: URLSearchParams) => query.get("q")?.trim().slice(0, 100) || "";

/** The trips that were used last, first: by their last numbers. */
const byLastUse = ({ db }: Registry): string[] =>
  db
    .all(
      `SELECT id FROM trips WHERE status != 'deleted'
       ORDER BY MAX(COALESCE(json_extract(numbers, '$.active_at'), 0), COALESCE(json_extract(numbers, '$.changed_at'), 0),
         created_at) DESC, id`,
    )
    .map((row) => String(row.id));

/** Ask these trips the same. Returns the answers with the id of their trip, and how many didn't answer. */
async function askAll<T>({ vars }: Registry, ids: string[], question: (trip: any, id: string) => Promise<T[]>) {
  let silent = 0;
  const answers = await Promise.all(
    ids.map(async (id) => {
      const got = await soon(question(tripObject(vars, id), id));
      if (Array.isArray(got)) return got.map((row) => ({ ...row, trip_id: id }));
      silent++;
      return [];
    }),
  );
  return { found: answers.flat(), silent };
}

/** For the host, with a checked passkey. */
export const routes: HostRoutes = {
  "GET api/host/activity": async (req, { registry, db, currentSession }) => {
    const query = new URL(req.url).searchParams;
    const kind = query.get("kind") || "";
    if (kind && kind !== "trips") return refuse("invalid_argument", "kind: trips");
    const cursor = CURSOR.exec(query.get("before") || "");
    if (query.get("before") && !cursor) return refuse("invalid_argument", "before: `more` of the answer before");
    const q = textOf(query);
    const trip = query.get("trip") || "";
    /** Of rows of the same moment those of the trip with the lower id come first; the site's own log has the id "". */
    const before = (id: string) => {
      if (!cursor) return undefined;
      const [, at, row, last] = cursor;
      return { at: Number(at), id: id === last ? Number(row) : id > last ? Number.MAX_SAFE_INTEGER : 0 };
    };
    const all = byLastUse(registry);
    const ids = trip ? all.filter((id) => id === trip) : all.slice(0, AT_ONCE);
    // (whoever searches for a trip's name wants to see what happened in it)
    const isNamed = (id: string) => !!q && plainLetters(registry.trip(id)?.name || "").includes(plainLetters(q));
    const { found, silent } = await askAll(registry, ids, (object, id) =>
      object.lately({ limit: ROWS + 1, before: before(id), q: isNamed(id) ? "" : q }),
    );
    if (!currentSession()?.passkey_at) return refuse("unauthorized"); // signed out while the trips answered
    const own = kind ? [] : siteLog(db, { skip: IN_TRIPS, trip, q, before: before(""), limit: ROWS + 1 });
    const rows = [...found.map((row) => ({ ...row, from: row.trip_id })), ...own.map((row) => ({ ...row, from: "" }))]
      .sort((a, b) => b.at - a.at || (a.from < b.from ? -1 : a.from > b.from ? 1 : b.id - a.id))
      .slice(0, ROWS + 1);
    const last = rows.length > ROWS ? rows[ROWS - 1] : null;
    return answer({
      rows: rows.slice(0, ROWS).map(({ from: _from, ...row }) => row),
      more: last && `${last.at}.${last.id}.${last.from}`,
      silent,
      left: trip ? 0 : all.length - ids.length,
    });
  },
  "GET api/host/people": async (req, { registry, db, currentSession }) => {
    const query = new URL(req.url).searchParams;
    const q = textOf(query);
    if (!q) return refuse("invalid_argument", "q: a name, or a part of one");
    const ids = db
      .all(
        `SELECT id FROM trips WHERE status != 'deleted' AND id > ? ORDER BY id LIMIT ${AT_ONCE + 1}`,
        query.get("after") || "",
      )
      .map((row) => String(row.id));
    const asked = ids.slice(0, AT_ONCE);
    const { found, silent } = await askAll(registry, asked, (object) => object.peopleCalled(q));
    if (!currentSession()?.passkey_at) return refuse("unauthorized");
    return answer({ people: found, next: ids.length > AT_ONCE ? asked[AT_ONCE - 1] : null, silent });
  },
};
