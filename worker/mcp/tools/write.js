// Changing places, and putting old versions back.
import { read, restore } from "../../trip/store.js";
import {
  BASE_VERSION,
  MAX_CHARS,
  announce,
  based,
  change,
  done,
  failed,
  keepHidden,
  outcome,
  plain,
  problem,
  stored,
  text,
  withIds,
} from "../common.js";
import { ID as ID_SCHEMA, placeSchema } from "../schemas.js";

const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const MANY = 25;
const NEEDS = "place needs name, cat, lat (number), lng (number)";
const NO_PLACE = (id) => `No place with id "${id}"`;
const LISTS = "{tags, for, guests, imgs, links: [values]}";
/** What a tool was sent, ready for the store: names as ids, and without the id that get_place puts in a place. */
function sent(X, id, fields) {
  const { id: own, ...rest } = fields;
  return withIds(X.db, own === undefined || own === id ? rest : fields);
}
/** 8 hex digits that are the same for the same text (FNV-1a). */
function shortHash(s) {
  let h = 0x811c9dc5;
  for (const b of new TextEncoder().encode(s)) h = Math.imul(h ^ b, 0x01000193) >>> 0;
  return h.toString(16).padStart(8, "0");
}
/** An id made of the name ("Café Exemplo" → "cafe-exemplo"). A name in another alphabet gets one made of the name and the
 *  spot. Never a random one: a call that is sent again must find the place it made, not make a second. */
const idFrom = ({ name, lat, lng }) =>
  String(name)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 60)
    .replace(/^-+|-+$/g, "") ||
  `place-${shortHash(`${String(name).normalize("NFC").trim().toLowerCase()}|${lat.toFixed(4)}|${lng.toFixed(4)}`)}`;

/** Add a place: {id, r: what write() returned} or {message}. @param {import("../common.js").McpCtx} X @param {unknown} wanted the id asked for, if any */
function create(X, wanted, p) {
  const given = wanted !== undefined && wanted !== null;
  if (given && !ID.test(String(wanted))) return { message: "id must be a short lowercase slug (a-z, 0-9, dashes)" };
  if (!plain(p)) return { message: "place must be an object" };
  if (!p.name || !p.cat || typeof p.lat !== "number" || typeof p.lng !== "number") return { message: NEEDS };
  const id = given ? String(wanted) : idFrom(p);
  const { body, message } = sent(X, id, p);
  if (message) return { message };
  const last =
    Number(
      X.db.all("SELECT MAX(CAST(json_extract(data, '$.order') AS REAL)) m FROM docs WHERE col = 'places'")[0]?.m,
    ) || 0;
  const r = /** @type {any} */ (
    change(X, {
      col: "places",
      id,
      mode: "create",
      body: { must: false, done: false, by: "assistant", order: last + 1, ...body },
    })
  );
  if (r.error === "exists")
    return {
      message: `"${id}" already exists; use update_place${given ? "" : ", or send an id of your own if this is another place"}`,
    };
  if (r.error === "owner_only")
    return { message: `A place called "${id}" was deleted from this trip; use another id (${problem(r)})` };
  return r.error ? { message: problem(r) } : { id, r };
}
/** Change a place: {id, r, before} or {message}. @param {import("../common.js").McpCtx} X */
function update(X, id, fields, base) {
  const before = read(X.db, "places", id)?.data;
  if (!before) return { message: NO_PLACE(id) };
  const { body, message } = sent(X, id, fields);
  if (message) return { message };
  const r = /** @type {any} */ (
    change(X, { col: "places", id, mode: "patch", body: keepHidden(X.db, before, body), ...base })
  );
  return r.error ? { message: problem(r) } : { id, r, before };
}

/** The rows of upsert_places within one answer's limit. What happened to each place is always there; which fields changed,
 *  and then their values, only while there is room. Returns {rows, short: something was left out}. */
function withinLimit(results) {
  const DETAILS = [["changed", "translationsRemoved"], ["changes"]];
  const details = DETAILS.flat();
  const rows = results.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !details.includes(k))));
  let left = MAX_CHARS - 200 - JSON.stringify(rows).length;
  let short = false; // 200: the counts around them
  for (const keys of DETAILS)
    results.forEach((r, i) => {
      const more = Object.fromEntries(keys.filter((k) => k in r).map((k) => [k, r[k]]));
      const size = JSON.stringify(more).length;
      if (!Object.keys(more).length) return;
      if (size > left) {
        short = true;
        return;
      }
      left -= size;
      Object.assign(rows[i], more);
    });
  return { rows, short };
}

/** @type {Record<string, import("../common.js").Tool>} */
export const writing = {
  create_place: {
    kind: { title: "Add a place", adds: true },
    description:
      "Add a new place. Without id, one is made from the name. Fails if the id exists. Needs at least name, cat, lat, lng. See get_instructions for what belongs in each field. For several places use upsert_places.",
    inputSchema: (config) => ({
      type: "object",
      properties: { id: ID_SCHEMA, place: { ...placeSchema(config), required: ["name", "cat", "lat", "lng"] } },
      required: ["place"],
    }),
    run(a, X) {
      const { id, r, message } = create(X, a.id, a.place);
      return message ? failed(message) : done(X, /** @type {string} */ (id), r);
    },
  },
  update_place: {
    kind: { title: "Change a place", repeat: true },
    description:
      'Change some fields of a place; other fields stay. Set a field to null to remove it. E.g. {"must":true} to wishlist, {"done":true} to mark visited. To add or take away single items of a list use add and remove, so that nobody else\'s change is lost. The answer has the new version and each changed field before and after.',
    inputSchema: (config) => ({
      type: "object",
      properties: {
        id: { type: "string" },
        fields: placeSchema(config, { patch: true }),
        add: { type: "object", description: `items to add to lists: ${LISTS}` },
        remove: { type: "object", description: `items to take off lists: ${LISTS}; links by their url` },
        base_version: { ...BASE_VERSION, description: `${BASE_VERSION.description} (for a place this guards notes)` },
      },
      required: ["id"],
    }),
    run(a, X) {
      if (a.fields !== undefined && !plain(a.fields)) return failed("fields must be an object");
      for (const k of ["add", "remove"])
        if (a[k] !== undefined && a[k] !== null && !plain(a[k])) return failed(`${k}: ${LISTS}`);
      if (!a.fields && !a.add && !a.remove) return failed("send fields, add or remove");
      const lists = (op, own) => (own ? { [op]: { ...(plain(a.fields?.[op]) ? a.fields[op] : {}), ...own } } : {});
      const { id, r, before, message } = update(
        X,
        String(a.id),
        { ...a.fields, ...lists("$add", a.add), ...lists("$remove", a.remove) },
        based(a),
      );
      return message ? failed(message) : done(X, /** @type {string} */ (id), r, { before });
    },
  },
  upsert_places: {
    kind: { title: "Add or change several places", repeat: true },
    description: `Add or change up to ${MANY} places in one call. Each item is a place's fields with its id: an id the trip has changes only the fields sent (null removes one), a new id (or none) adds a place and needs name, cat, lat, lng. Each is saved on its own: one that is wrong doesn't stop the others, and the answer says for each what happened. Sending the same call again adds nothing twice. An item may carry base_version, like update_place.`,
    inputSchema: (config) => ({
      type: "object",
      properties: {
        places: { type: "array", minItems: 1, maxItems: MANY, items: placeSchema(config, { patch: true, id: true }) },
      },
      required: ["places"],
    }),
    run({ places }, X) {
      if (!Array.isArray(places) || !places.length || places.length > MANY)
        return failed(`places: a list of 1 to ${MANY}`);
      const seen = new Set();
      const count = { created: 0, updated: 0, unchanged: 0, failed: 0 };
      const results = places.map((item, i) => {
        const wrong = (id, error) => {
          count.failed++;
          return {
            item: i + 1,
            ...(id === undefined ? {} : { id: id.slice(0, 81) }),
            ok: false,
            error: error.slice(0, 500),
          };
        };
        if (!plain(item)) return wrong(undefined, "send an object with the place's fields");
        const { id: own, base_version, ...fields } = item;
        const id = own === undefined || own === null ? null : String(own);
        if (id !== null && seen.has(id)) return wrong(id, "this id is in the list twice; only the first was used");
        const {
          id: at,
          r,
          before,
          message,
        } = id !== null && read(X.db, "places", id)
          ? update(X, id, fields, based({ base_version }))
          : create(X, id, Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null)));
        if (message) return wrong(id ?? undefined, message);
        seen.add(at);
        count[r.action === "create" ? "created" : r.action === "none" ? "unchanged" : "updated"]++;
        const { ok, ...what } = outcome(X, /** @type {string} */ (at), r, { before, max: 80 });
        return { item: i + 1, ok, ...what };
      });
      const { rows, short } = withinLimit(results);
      const shows = rows.some((r) => "changes" in r);
      const answer = (shows ? stored : text)(
        { ...count, results: rows },
        short && "Too much changed to show it all here: get_history has every change of a place.",
        count.failed > 0 && "Send only the failed ones again, corrected.",
      );
      return count.failed === places.length ? { ...answer, isError: true } : answer;
    },
  },
  delete_place: {
    kind: { title: "Delete a place", repeat: true },
    description:
      "Delete a place. Only when one of the travellers asked for it, and only if the owner lets assistants delete. restore_version can bring it back.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run(a, X) {
      const id = String(a.id);
      return read(X.db, "places", id)
        ? done(X, id, change(X, { col: "places", id, mode: "delete" }))
        : failed(NO_PLACE(id));
    },
  },
  restore_version: {
    kind: { title: "Put an old version back" },
    description:
      "Put a place (or the brief) back exactly as it was in a history entry (from get_history / get_activity). For a delete entry this undoes the delete. Only when one of the travellers asks.",
    inputSchema: { type: "object", properties: { entry: { type: "number" } }, required: ["entry"] },
    run(a, X) {
      const r = restore(X.db, { actor: X.actor, entry: Number(a.entry) });
      if ("error" in r) return failed(`Can't restore entry ${a.entry}: ${problem(r)}`);
      const { col, id, ...result } = r;
      return done(X, id, announce(X, col, id, result));
    },
  },
};
