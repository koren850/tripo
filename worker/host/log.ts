// GET api/host/log?kind=access|trips&trip=<id>&q&before=<id> → {log, more}: what the host did and what happened to the site,
// newest first. What the people of a trip do is in that trip's own history; activity.ts puts both in one list.
import type { DB } from "../../lib/schema.ts";
import type { HostRoutes } from "./handle.ts";
import { answer, refuse } from "../http.ts";

const ROWS = 50; // in one answer
/** The actions about who can manage the site. All others are about trips. */
export const ACCESS_ACTIONS = [
  "setup secret used",
  "host signed in",
  "host passkey created with the setup secret",
  "host passkey added",
  "host passkey removed",
  "host devices signed out",
  "assistant connected",
  "assistant disconnected",
  "assistant's address renewed",
  "assistant may use every trip",
  "assistant may use its own trips",
];

/**
 * Rows of the log, newest first. kind: access, trips or all. skip: actions to leave out. belowId: only older rows than
 * this one. before: the same by time.
 */
export function siteLog(
  db: DB,
  {
    kind,
    skip = [],
    trip,
    q,
    belowId,
    before,
    limit,
  }: {
    kind?: string;
    skip?: string[];
    trip?: string;
    q?: string;
    belowId?: number;
    before?: { at: number; id: number };
    limit: number;
  },
): any[] {
  const where: string[] = [];
  const values: (string | number)[] = [];
  const only = (sql: string, ...some: (string | number)[]) => {
    where.push(sql);
    values.push(...some);
  };
  if (kind) only(`action ${kind === "access" ? "IN" : "NOT IN"} (${marks(ACCESS_ACTIONS)})`, ...ACCESS_ACTIONS);
  if (skip.length) only(`action NOT IN (${marks(skip)})`, ...skip);
  if (belowId) only("id < ?", belowId);
  if (before) only("(at < ? OR (at = ? AND id < ?))", before.at, before.at, before.id);
  if (trip) only("trip_id = ?", trip);
  // instr, not LIKE: Cloudflare allows only 50 bytes in a pattern. lower() knows only a to z, so the text as typed counts too
  if (q) only("(instr(detail, ?) OR instr(lower(detail), ?))", q, q.toLowerCase());
  return db.all(
    `SELECT id, at, action, detail, trip_id FROM log ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY id DESC LIMIT ?`,
    ...values,
    limit,
  );
}
const marks = (list: unknown[]) => list.map(() => "?").join(", ");

/** For the host, with a checked passkey. */
export const routes: HostRoutes = {
  "GET api/host/log": (req, { db }) => {
    const query = new URL(req.url).searchParams;
    const kind = query.get("kind") || "";
    if (kind && kind !== "access" && kind !== "trips") return refuse("invalid_argument", "kind: access or trips");
    const before = query.get("before") || "";
    if (before && !/^\d{1,15}$/.test(before)) return refuse("invalid_argument", "before: the id of a row");
    const trip = query.get("trip") || "";
    const q = query.get("q")?.trim().slice(0, 100);
    const rows = siteLog(db, { kind, trip, q, belowId: Number(before) || undefined, limit: ROWS + 1 });
    return answer({ log: rows.slice(0, ROWS), more: rows.length > ROWS });
  },
};
