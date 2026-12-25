// GET api/host/log?kind=access|trips&trip=<id>&q&before=<id> → {log, more}: what the host did and what happened to the site,
// newest first. What the people of a trip do is in that trip's own history.
import { answer, refuse } from "../http.js";
/** @typedef {import("./handle.js").HostRoutes} HostRoutes */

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

/** For the host, with a checked passkey. @type {HostRoutes} */
export const routes = {
  "GET api/host/log": (req, { db }) => {
    const query = new URL(req.url).searchParams;
    const kind = query.get("kind") || "";
    if (kind && kind !== "access" && kind !== "trips") return refuse("invalid_argument", "kind: access or trips");
    const before = query.get("before") || "";
    if (before && !/^\d{1,15}$/.test(before)) return refuse("invalid_argument", "before: the id of a row");
    /** @type {string[]} */ const where = [];
    /** @type {(string | number)[]} */ const values = [];
    const only = (sql, ...some) => {
      where.push(sql);
      values.push(...some);
    };
    if (kind) only(`action ${kind === "access" ? "IN" : "NOT IN"} (${marks(ACCESS_ACTIONS)})`, ...ACCESS_ACTIONS);
    if (before) only("id < ?", Number(before));
    const trip = query.get("trip");
    if (trip) only("trip_id = ?", trip);
    const text = query.get("q")?.trim().slice(0, 100);
    // instr, not LIKE: Cloudflare allows only 50 bytes in a pattern. lower() knows only a to z, so the text as typed counts too
    if (text) only("(instr(detail, ?) OR instr(lower(detail), ?))", text, text.toLowerCase());
    const rows = db.all(
      `SELECT id, at, action, detail, trip_id FROM log ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
       ORDER BY id DESC LIMIT ${ROWS + 1}`,
      ...values,
    );
    return answer({ log: rows.slice(0, ROWS), more: rows.length > ROWS });
  },
};
const marks = (list) => list.map(() => "?").join(", ");
