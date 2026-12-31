// Changing places, and putting old versions back.
import type { AnyDoc, DB } from "../../../lib/schema.ts";
import { isObject, plainWords } from "../../../lib/util.ts";
import { read, restore } from "../../trip/store.ts";
import {
  type McpCtx,
  type Tool,
  BASE_VERSION,
  MANY,
  MAX_CHARS,
  TOO_MANY,
  announce,
  answer,
  answerWithTripData,
  baseVersionOf,
  describeWrite,
  errorAnswer,
  keepHidden,
  problem,
  withIds,
  writeAndTell,
  writeAnswer,
} from "../common.ts";
import { ID as ID_SCHEMA, placeSchema } from "../schemas.ts";

/** What the id of a place looks like. */
const ID = /^[a-z0-9][a-z0-9-]{0,80}$/;
const NEEDS = "place needs name, cat, lat (number), lng (number)";
const NO_PLACE = (id: string) => `No place with id "${id}"`;
const LISTS = "{tags, for, guests, imgs, links: [values]}";

/** What a tool was sent, ready for the store: names as ids, and without the id that get_place puts in a place. */
function sent(ctx: McpCtx, id: string, fields: AnyDoc) {
  const { id: own, ...rest } = fields;
  return withIds(ctx.db, own === undefined || own === id ? rest : fields);
}
/** 8 hex digits that are the same for the same text (FNV-1a). */
function shortHash(text: string | undefined) {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(text)) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}
/** An id made of the name ("Café Exemplo" → "cafe-exemplo"). A name in another alphabet gets one made of the name
 *  and the spot, also when a number is left of it ("קפה 24" is not "בר 24"). Never a random one: a call that is sent
 *  again must find the place it made, not make a second. */
function idFrom({ name, lat, lng }: AnyDoc) {
  const slug = plainWords(name, 60);
  if (/[a-z]/.test(slug) || (slug && !/\p{L}/u.test(name))) return slug;
  const sameName = String(name).normalize("NFC").trim().toLowerCase();
  return `place-${shortHash(`${sameName}|${lat.toFixed(4)}|${lng.toFixed(4)}`)}`;
}

/** What came of a change. written: what write() returned; before: the place as it was; message: why nothing was
 *  saved. */
type Saved =
  | { id: string; written: any; before?: any; message?: undefined }
  | { message: string; id?: undefined; written?: undefined; before?: undefined };

/** Add a place. @param wanted the id asked for, if any. @param last the highest order any place has, where it is known */
function create(ctx: McpCtx, wanted: unknown, place: any, last = lastOrder(ctx.db)): Saved {
  const isGiven = wanted !== undefined && wanted !== null;
  if (isGiven && !ID.test(String(wanted))) return { message: "id must be a short lowercase slug (a-z, 0-9, dashes)" };
  if (!isObject(place)) return { message: "place must be an object" };
  if (!place.name || !place.cat || typeof place.lat !== "number" || typeof place.lng !== "number")
    return { message: NEEDS };
  const id = isGiven ? String(wanted) : idFrom(place);
  const { body, message } = sent(ctx, id, place);
  if (message) return { message };
  const defaults = { must: false, done: false, by: "assistant", order: last + 1 };
  const written = writeAndTell(ctx, { col: "places", id, mode: "create", body: { ...defaults, ...body } }) as any;
  if (!written.error) return { id, written };
  if (written.error === "exists") {
    const orOwnId = isGiven ? "" : ", or send an id of your own if this is another place";
    return { message: `"${id}" already exists; use update_place${orOwnId}` };
  }
  if (written.error === "owner_only")
    return { message: `A place called "${id}" was deleted from this trip; use another id (${problem(written)})` };
  return { message: problem(written) };
}
/** The highest order any place has. It reads every place: once for a whole call. */
function lastOrder(db: DB) {
  const sql = "SELECT MAX(CAST(json_extract(data, '$.order') AS REAL)) AS last FROM docs WHERE col = 'places'";
  return Number(db.all(sql)[0]?.last) || 0;
}
/** Change a place. */
function update(ctx: McpCtx, id: string, fields: any, base: { baseVersion?: number }): Saved {
  const before = read(ctx.db, "places", id)?.data;
  if (!before) return { message: NO_PLACE(id) };
  const { body, message } = sent(ctx, id, fields);
  if (message) return { message };
  const written = writeAndTell(ctx, {
    col: "places",
    id,
    mode: "patch",
    body: keepHidden(ctx.db, before, body!),
    ...base,
  }) as any;
  return written.error ? { message: problem(written) } : { id, written, before };
}

/** One item of upsert_places: what its answer says of it, and which number of the answer it counts in.
 *  @param seen the ids of the items before it. @param last the highest order any place has */
function upsert(
  ctx: McpCtx,
  item: any,
  seen: Set<string>,
  last: number,
): { counts: "created" | "updated" | "unchanged" | "failed"; ok: boolean; id?: string; [more: string]: any } {
  const wrong = (id: string | null, error: string) => ({
    counts: "failed" as const,
    ...(id === null ? {} : { id: id.slice(0, 81) }),
    ok: false,
    error: error.slice(0, 500),
  });
  if (!isObject(item)) return wrong(null, "send an object with the place's fields");
  const { id: own, base_version, ...fields } = item;
  const id = own === undefined || own === null ? null : String(own);
  if (id !== null && seen.has(id)) return wrong(id, "this id is in the list twice; only the first was used");
  const isKnown = id !== null && !!read(ctx.db, "places", id);
  const notNull = () => Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== null));
  const saved = isKnown ? update(ctx, id, fields, baseVersionOf({ base_version })) : create(ctx, id, notNull(), last);
  if (saved.message !== undefined) return wrong(id, saved.message);
  seen.add(saved.id);
  const { ok, ...what } = describeWrite(ctx, saved.id, saved.written, { before: saved.before, max: 80 });
  return { counts: COUNTS[saved.written.action] || "updated", ok, ...what };
}
/** In which number of the answer a write counts. */
const COUNTS: Record<string, "created" | "unchanged"> = { create: "created", none: "unchanged" };

/** What upsert_places leaves out when an answer gets too long: the last one first. */
const DETAILS = [["changed", "translationsRemoved"], ["changes"]];
/** The rows of upsert_places within one answer's limit. What happened to each place is always there; which fields
 *  changed, and then their values, only while there is room. Returns {rows, short: something was left out}. */
function withinLimit(results: AnyDoc[]) {
  const pick = (result: AnyDoc, keys: string[]) =>
    Object.fromEntries(keys.filter((key: string) => key in result).map((key) => [key, result[key]]));
  const isDetail = (key: string) => DETAILS.flat().includes(key);
  const rows = results.map((result) =>
    pick(
      result,
      Object.keys(result).filter((key) => !isDetail(key)),
    ),
  );
  let left = MAX_CHARS - 200 - JSON.stringify(rows).length; // 200: the counts around them
  let short = false;
  for (const keys of DETAILS)
    for (const [i, result] of results.entries()) {
      const more = pick(result, keys);
      if (!Object.keys(more).length) continue;
      const size = JSON.stringify(more).length;
      if (size > left) {
        short = true;
        continue;
      }
      left -= size;
      Object.assign(rows[i], more);
    }
  return { rows, short };
}

export const writing: Record<string, Tool> = {
  create_place: {
    kind: { title: "Add a place", adds: true },
    description:
      "Add a new place. Without id, one is made from the name. Fails if the id exists. Needs at least name, cat, lat, lng. See get_instructions for what belongs in each field. For several places use upsert_places.",
    inputSchema: (config) => ({
      type: "object",
      properties: { id: ID_SCHEMA, place: { ...placeSchema(config), required: ["name", "cat", "lat", "lng"] } },
      required: ["place"],
    }),
    run(args, ctx) {
      const { id, written, message } = create(ctx, args.id, args.place);
      return message === undefined ? writeAnswer(ctx, id, written) : errorAnswer(message);
    },
  },
  update_place: {
    kind: { title: "Change a place", repeat: true },
    description:
      'Change some fields of a place; other fields stay. Set a field to null to remove it. E.g. {"must":true} to recommend it to the group (★), {"done":true} to mark visited. To add or take away single items of a list use add and remove, so that nobody else\'s change is lost. The answer has the new version and each changed field before and after.',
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
    run(args, ctx) {
      const { fields, add, remove } = args;
      if (fields !== undefined && !isObject(fields)) return errorAnswer("fields must be an object");
      for (const [key, value] of Object.entries({ add, remove }))
        if (value !== undefined && value !== null && !isObject(value)) return errorAnswer(`${key}: ${LISTS}`);
      if (!fields && !add && !remove) return errorAnswer("send fields, add or remove");
      // $add and $remove may also be in fields: both count
      const lists = (op: string, own: AnyDoc | undefined) =>
        own ? { [op]: { ...(isObject(fields?.[op]) ? fields[op] : {}), ...own } } : {};
      const patch = { ...fields, ...lists("$add", add), ...lists("$remove", remove) };
      const { id, written, before, message } = update(ctx, String(args.id), patch, baseVersionOf(args));
      return message === undefined ? writeAnswer(ctx, id, written, { before }) : errorAnswer(message);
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
    run({ places }, ctx) {
      if (!Array.isArray(places) || !places.length || places.length > MANY)
        return errorAnswer(`places: a list of 1 to ${MANY}`);
      // Each place is a change like any other. (The call itself is counted already: that was the first.)
      if (places.length > 1 && ctx.countAndCheck?.(places.length - 1)) return errorAnswer(TOO_MANY);
      const seen = new Set<string>();
      let last = lastOrder(ctx.db);
      const count = { created: 0, updated: 0, unchanged: 0, failed: 0 };
      const results = places.map((place, i) => {
        const { counts, ...result } = upsert(ctx, place, seen, last);
        count[counts]++;
        if (counts === "created") last = Math.max(last + 1, Number(place.order) || 0);
        return { item: i + 1, ...result };
      });
      const { rows, short } = withinLimit(results);
      const showsValues = rows.some((row) => "changes" in row);
      const result = (showsValues ? answerWithTripData : answer)(
        { ...count, results: rows },
        short && "Too much changed to show it all here: get_history has every change of a place.",
        count.failed > 0 && "Send only the failed ones again, corrected.",
      );
      return count.failed === places.length ? { ...result, isError: true } : result;
    },
  },
  delete_place: {
    kind: { title: "Delete a place", repeat: true },
    description:
      "Delete a place. Only when one of the travellers asked for it, and only if the owner lets assistants delete. restore_version can bring it back.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run(args, ctx) {
      const id = String(args.id);
      if (!read(ctx.db, "places", id)) return errorAnswer(NO_PLACE(id));
      return writeAnswer(ctx, id, writeAndTell(ctx, { col: "places", id, mode: "delete" }));
    },
  },
  restore_version: {
    kind: { title: "Put an old version back" },
    description:
      "Put a place (or the brief) back exactly as it was in a history entry (from get_history / get_activity). For a delete entry this undoes the delete. Only when one of the travellers asks.",
    inputSchema: { type: "object", properties: { entry: { type: "number" } }, required: ["entry"] },
    run({ entry }, ctx) {
      const restored = restore(ctx.db, { actor: ctx.actor, entry: Number(entry) });
      if ("error" in restored) return errorAnswer(`Can't restore entry ${entry}: ${problem(restored)}`);
      const { col, id, ...written } = restored;
      return writeAnswer(ctx, id, announce(ctx, col, id, written));
    },
  },
};
