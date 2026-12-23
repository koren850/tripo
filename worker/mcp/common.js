// What the connector's tools share: answers, writing through the trip's one store, and people's names.
import { docMessage } from "../../lib/schema.js";
import { list, write } from "../trip/store.js";

/** What the object gives a route, plus the Worker's env (for the list of the app's texts) and the address that was called.
 *  @typedef {import("../../lib/schema.js").Ctx & {env?: {ASSETS?: {fetch: (r: Request) => Promise<Response>}}, url?: string, tooMany?: () => boolean}} McpCtx */
/** @typedef {import("../../lib/schema.js").Actor & {tokenHash?: string}} Assistant */
/** @typedef {{content: {type: "text", text: string}[], isError?: true}} Answer */
/** @typedef {{description: string, inputSchema: object, run: (a: any, X: McpCtx) => Answer | Promise<Answer>}} Tool */

/** @returns {Answer} */
export const text = (v) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 1) }] });
/** @returns {Answer} An error the model sees as one. */
export const failed = (message) => ({ content: [{ type: "text", text: message }], isError: true });
export const plain = (o) => !!o && typeof o === "object" && !Array.isArray(o);

/** Whether this assistant is still on the trip, with the token it came with. Asked again after every wait (a request's
 *  body, a photo's download): its owner may have removed it or made a new token meanwhile. @param {McpCtx} X */
export const stillHere = ({ db, actor }) => {
  const p = /** @type {any} */ (db.all("SELECT token_hash FROM people WHERE id = ? AND role = 'assistant' AND revoked_at IS NULL", actor.id)[0]), { tokenHash } = /** @type {Assistant} */ (actor);
  return !!p && (tokenHash === undefined || p.token_hash === tokenHash);
};
export const GONE = "unauthorized: the trip's owner removed this assistant or its token";

/* ---------- people: stored by id, spoken of by name ---------- */
const PEOPLE_LISTS = ["for", "guests"];
/** The trip's travellers now: no removed ones, no assistants. */
export const travellers = (db) => db.all("SELECT id, name, role FROM people WHERE revoked_at IS NULL AND role != 'assistant' ORDER BY created_at, id");

/** id → what the tools call this person: the name, or the id when the name could mean someone else too. */
function names(people) {
  const same = (n) => people.filter((p) => p.name.trim().toLowerCase() === n.trim().toLowerCase()).length;
  return new Map(people.map((p) => [p.id, same(p.name) === 1 && !people.some((q) => q.id === p.name) ? p.name : p.id]));
}
/** A place as the tools show it: names in for and guests. People who left the trip are not shown (nor are they in the app). */
export function withNames(db, place) {
  if (!place || !PEOPLE_LISTS.some((f) => Array.isArray(place[f]))) return place;
  return placeNamer(db)(place);
}
/** The same for many places, reading the people once. */
export function placeNamer(db) {
  const byId = names(travellers(db));
  return (place) => {
    const out = { ...place };
    for (const f of PEOPLE_LISTS) if (Array.isArray(out[f])) out[f] = out[f].flatMap((id) => byId.get(id) ?? []);
    return out;
  };
}
/** Whole for and guests lists (as ids) for a place that has some already. The tools don't show people who left, so a list
 *  they send never means to take those off: they stay, and are there again when the person comes back. null still clears. */
export function keepHidden(db, place, body) {
  const shown = new Set(travellers(db).map((p) => p.id)), out = { ...body };
  for (const f of PEOPLE_LISTS) {
    if (!Array.isArray(out[f]) || !Array.isArray(place?.[f])) continue;
    const seen = place[f].filter((id) => shown.has(id));
    // sent back as it was read: the order stays too
    out[f] = JSON.stringify(seen) === JSON.stringify(out[f]) ? place[f] : [...out[f], ...place[f].filter((id) => !shown.has(id))];
  }
  return out;
}
/** Names in a history row's changes. Here people who left keep their name: it says what happened then.
 *  The history cuts long values, also a list of many ids: then the names of the whole ids in it, and "…". */
export function changeNamer(db) {
  const byId = new Map(db.all("SELECT id, name FROM people").map((p) => [p.id, p.name]));
  const named = (ids) => ids.map((id) => byId.get(id) ?? id);
  const value = (v) => (Array.isArray(v) ? named(v) : typeof v === "string" && v.startsWith("[") ? [...named([...v.matchAll(/"([^"]*)"/g)].map((m) => m[1])), "…"] : v);
  return (changes) => {
    const out = { ...changes };
    for (const f of PEOPLE_LISTS) if (Array.isArray(out[f])) out[f] = out[f].map(value);
    return out;
  };
}
/** Names (or ids) in what a tool was sent → ids, also inside $add and $remove. Returns {body} or {message}. */
export function withIds(db, body) {
  const people = travellers(db), out = { ...body };
  const convert = (o) => {
    for (const f of PEOPLE_LISTS) {
      if (!Array.isArray(o[f])) continue; // null removes the field; anything else is refused by the store
      const ids = [];
      for (const who of o[f]) {
        const name = String(who).trim().toLowerCase();
        const found = people.filter((p) => p.id === who).slice(0, 1);
        if (!found.length) found.push(...people.filter((p) => p.name.trim().toLowerCase() === name));
        if (!found.length) return `${f}: nobody called "${who}" is on this trip (${people.map((p) => p.name).join(", ")})`;
        if (found.length > 1) return `${f}: ${found.length} people are called "${who}"; send the id: ${found.map((p) => p.id).join(" or ")}`;
        if (!ids.includes(found[0].id)) ids.push(found[0].id);
      }
      o[f] = ids;
    }
    return null;
  };
  for (const op of ["$add", "$remove"]) if (plain(out[op])) out[op] = { ...out[op] };
  const message = convert(out) || ["$add", "$remove"].map((op) => (plain(out[op]) ? convert(out[op]) : null)).find(Boolean);
  return message ? { message } : { body: out };
}

/* ---------- reading and writing ---------- */
/** Every place, with its id in it. @param {import("../../lib/schema.js").DB} db @returns {any[]} */
export const allPlaces = (db) => list(db, "places").map((r) => ({ ...r.data, id: r.id }));

/** Tell the open apps about a write that changed something. */
export function announce(X, col, id, result) {
  if (result.ok && result.action !== "none") X.broadcast(docMessage(X.actor, col, id, result, X.now));
  return result;
}
/** One write as this assistant: checked, logged and permitted by the store like anyone's, then sent to the open apps.
 *  @param {McpCtx} X @param {Omit<import("../../lib/schema.js").WriteRequest, "actor">} w */
export const change = (X, w) => announce(X, w.col, w.id, write(X.db, { actor: X.actor, ...w }));

export const problem = (r) => `${r.error}${r.message ? `: ${r.message}` : ""}`;
/** A write's answer: an error is reported as one, so the model sees that it failed. */
export function done(X, r) {
  if (r.error) return failed(problem(r));
  return text({ ...r, data: withNames(X.db, r.data), changes: changeNamer(X.db)(r.changes || {}) });
}
