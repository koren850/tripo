// Changing places, and putting old versions back.
import { read, restore } from "../../trip/store.js";
import { announce, change, done, failed, keepHidden, plain, problem, withIds } from "../common.js";

const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const missing = (id) => failed(`No place with id "${id}"`);
/** What a tool was sent, ready for the store: names as ids, and without the id that get_place puts in a place. */
function sent(X, id, fields) {
  const { id: own, ...rest } = fields;
  return withIds(X.db, own === undefined || own === id ? rest : fields);
}

/** @type {Record<string, import("../common.js").Tool>} */
export const writing = {
  create_place: {
    description: "Add a new place. id = short lowercase slug (letters, digits, dashes). Fails if the id exists. Needs at least name, cat, lat, lng. See get_instructions for all fields.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, place: { type: "object" } }, required: ["id", "place"] },
    run(a, X) {
      if (!ID.test(String(a.id))) return failed("id must be a short lowercase slug (a-z, 0-9, dashes)");
      const p = a.place, id = String(a.id);
      if (!plain(p)) return failed("place must be an object");
      if (!p.name || !p.cat || typeof p.lat !== "number" || typeof p.lng !== "number") return failed("place needs name, cat, lat (number), lng (number)");
      const { body, message } = sent(X, id, p);
      if (message) return failed(message);
      const last = Number(X.db.all("SELECT MAX(CAST(json_extract(data, '$.order') AS REAL)) m FROM docs WHERE col = 'places'")[0]?.m) || 0;
      const r = change(X, { col: "places", id, mode: "create", body: { must: false, done: false, by: "assistant", order: last + 1, ...body } });
      if (r.error === "exists") return failed(`"${id}" already exists; use update_place`);
      if (r.error === "owner_only") return failed(`A place called "${id}" was deleted from this trip; use another id (${problem(r)})`);
      return done(X, r);
    },
  },
  update_place: {
    description: "Change some fields of a place; other fields stay. Set a field to null to remove it. E.g. {\"must\":true} to wishlist, {\"done\":true} to mark visited.",
    inputSchema: { type: "object", properties: { id: { type: "string" }, fields: { type: "object" } }, required: ["id", "fields"] },
    run(a, X) {
      if (!plain(a.fields)) return failed("fields must be an object");
      const id = String(a.id), { body, message } = sent(X, id, a.fields);
      if (message) return failed(message);
      const r = change(X, { col: "places", id, mode: "patch", body: keepHidden(X.db, read(X.db, "places", id)?.data, body) });
      return r.error === "not_found" ? missing(id) : done(X, r);
    },
  },
  delete_place: {
    description: "Delete a place. Only when one of the travellers asked for it.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run(a, X) {
      const id = String(a.id);
      return read(X.db, "places", id) ? done(X, change(X, { col: "places", id, mode: "delete" })) : missing(id);
    },
  },
  restore_version: {
    description: "Put a place (or the brief) back exactly as it was in a history entry (from get_history / get_activity). For a delete entry this undoes the delete. Only when one of the travellers asks.",
    inputSchema: { type: "object", properties: { entry: { type: "number" } }, required: ["entry"] },
    run(a, X) {
      const r = restore(X.db, { actor: X.actor, entry: Number(a.entry) });
      if ("error" in r) return failed(`Can't restore entry ${a.entry}: ${problem(r)}`);
      const { col, id, ...result } = r;
      return done(X, announce(X, col, id, result));
    },
  },
};
