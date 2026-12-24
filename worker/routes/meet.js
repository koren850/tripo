// "Meet here": anyone but a viewer can drop one pin for everyone, with a short note. It ends by itself after 1 to 12 hours.
// Where someone was is never kept: the store writes no coordinates to the history and none in a removed pin; expired pins
// are not sent any more (docs.js) and are wiped by purgeMeet, once a day.
//   POST   meet {lat, lng, note?, hours?}   → your pin (a new one replaces it)
//   DELETE meet[?id=<personId>]             → remove yours (an owner: anyone's)
import { LIMITS } from "../../lib/schema.js";
import { addBytes, byteLength, getMeta, setMeta } from "../trip/db.js";
import { write } from "../trip/store.js";
import { callerNow, opId, readJson, refuse, result } from "./doc.js";

const HOURS = { min: 1, max: 12, default: 3 };
const within = (v, max) => Number.isFinite(v) && Math.abs(v) <= max;
const round = (v) => Math.round(v * 1e6) / 1e6;

/** @type {import("../../lib/schema.js").Handler} */
async function post(req, ctx) {
  const op = opId(req);
  if (op.error) return op.error;
  const { body: b, error } = await readJson(req);
  if (error) return error;
  if (!within(b.lat, 90) || !within(b.lng, 180)) return refuse("invalid_argument", "lat, lng");
  const { actor, error: gone } = callerNow(ctx);
  if (gone) return gone;
  const { db, now } = ctx;
  const note = typeof b.note === "string" ? b.note.trim().slice(0, LIMITS.note) : "";
  const hours = Number.isInteger(b.hours) && b.hours >= HOURS.min && b.hours <= HOURS.max ? b.hours : HOURS.default;
  const body = {
    name: `📍 ${actor.name}`,
    by: actor.name,
    lat: round(b.lat),
    lng: round(b.lng),
    at: now,
    until: now + hours * 3_600_000,
    ...(note ? { note } : {}),
  };
  return result(
    { ...ctx, actor },
    "meet",
    actor.id,
    write(db, { actor, col: "meet", id: actor.id, mode: "set", body, opId: op.opId }),
  );
}

/** @type {import("../../lib/schema.js").Handler} */
function remove(req, ctx) {
  const op = opId(req);
  if (op.error) return op.error;
  const id = new URL(req.url).searchParams.get("id") || ctx.actor.id;
  return result(ctx, "meet", id, write(ctx.db, { actor: ctx.actor, col: "meet", id, mode: "delete", opId: op.opId }));
}

/** Part of the object's daily purge: expired pins become deleted ones, without their data. Each takes the next seq, so
 *  that phones remove it from their copy too. @param {import("../../lib/schema.js").DB} db @param {number} now */
export function purgeMeet(db, now) {
  db.tx(() => {
    for (const { id, data } of /** @type {any[]} */ (
      db.all("SELECT id, data FROM docs WHERE col = 'meet' AND deleted = 0")
    )) {
      if (JSON.parse(data).until > now) continue;
      const seq = Number(getMeta(db, "seq") || 0) + 1;
      db.run(
        "UPDATE docs SET data = NULL, deleted = 1, version = version + 1, updated_at = ?, seq = ? WHERE col = 'meet' AND id = ?",
        now,
        seq,
        id,
      );
      setMeta(db, "seq", seq);
      addBytes(db, -byteLength(data));
    }
  });
}

/** @type {import("../../lib/schema.js").Routes} */
export const routes = { "POST meet": post, "DELETE meet": remove };
