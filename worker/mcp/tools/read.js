// Reading places and the history. (Sign-ins and devices are the owner's alone: the store leaves them out.)
// Every answer fits a client's limits: rows are short, and what doesn't fit comes with the next call.
import { PLACE_FIELDS, PLACE_TR_FIELDS, byAssistant } from "../../../lib/schema.js";
import { distanceM } from "../../../lib/geo.js";
import { tripCategories } from "../../../lib/shared.js";
import { activity, list, read } from "../../trip/store.js";
import {
  MAX_CHARS,
  allPlaces,
  changeNamer,
  failed,
  fit,
  placeNamer,
  plain,
  settings,
  stored,
  withIds,
  withNames,
  within,
} from "../common.js";

/** What a row shows unless `fields` says otherwise. Values that are false or empty are left out. */
const ROW = [
  "name",
  "cat",
  "sub",
  "short",
  "lat",
  "lng",
  "must",
  "done",
  "book",
  "booked",
  "status",
  "confidence",
  "day",
  "guests",
  "stayType",
  "from",
  "to",
  "srcLang",
];
const FIELDS = [...Object.keys(PLACE_FIELDS), "updatedAt", "updatedBy"];
const empty = (v) =>
  v === undefined ||
  v === null ||
  v === false ||
  v === "" ||
  (Array.isArray(v) && !v.length) ||
  (plain(v) && !Object.keys(v).length);
const PAGE = { limit: 100, max: 200 };

/** The next page starts after a row, not at a number: places added or changed meanwhile move nothing. */
const cursorOf = (r) => `${r.key}~${r.p.id}`;
function readCursor(c) {
  const at = typeof c === "string" ? c.indexOf("~") : -1;
  const key = at > 0 ? Number(c.slice(0, at)) : NaN;
  return Number.isFinite(key) ? { key, id: /** @type {string} */ (c).slice(at + 1) } : null;
}
const inOrder = (a, b) => a.key - b.key || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** One page of places, by the trip's own order, or by distance when `near` is given. */
function page(db, places, a, near = null) {
  const fields = a.fields === undefined ? ROW : a.fields;
  if (!Array.isArray(fields) || fields.some((f) => !FIELDS.includes(f) && f !== "id"))
    return failed(`fields: a list of ${FIELDS.join(", ")}`);
  const after = a.cursor === undefined || a.cursor === null || a.cursor === "" ? null : readCursor(a.cursor);
  if (!after && a.cursor) return failed("cursor: send the `next` of the page before, as it is");
  const named = placeNamer(db);
  const far = (p) =>
    near && typeof p.lat === "number" && typeof p.lng === "number" ? Math.round(distanceM(near, p)) : 1e9;
  const all = places
    .map((p) => ({ p, id: p.id, key: near ? far(p) : typeof p.order === "number" ? p.order : 1e15 }))
    .sort(inOrder);
  const rest = after ? all.filter((r) => inOrder(r, after) > 0) : all;
  const limit = within(a.limit, 1, PAGE.max, PAGE.limit);
  const row = ({ p, key }) => {
    const q = named(p);
    return {
      id: p.id,
      ...Object.fromEntries(fields.filter((f) => f !== "id" && !empty(q[f])).map((f) => [f, q[f]])),
      ...(near ? { metres: key } : {}),
    };
  };
  const shown = fit(rest.slice(0, limit).map(row), limit);
  const more = rest.length > shown.length;
  return stored(
    { count: all.length, places: shown, ...(more ? { next: cursorOf(rest[shown.length - 1]) } : {}) },
    more &&
      `${shown.length} of ${all.length} places are here. For the next ones, call this again with the same arguments and cursor: the value of "next".`,
  );
}
const PAGING = {
  fields: {
    type: "array",
    items: { type: "string", enum: FIELDS },
    description: `what each place shows, instead of ${ROW.join(", ")}. id always comes; false and empty values are left out`,
  },
  limit: {
    type: "integer",
    minimum: 1,
    maximum: PAGE.max,
    description: `places in one answer (default ${PAGE.limit}; fewer when they are long)`,
  },
  cursor: { type: "string", description: "for the next page: the `next` of the one before" },
};

const day = (ms) => new Date(ms).toISOString();
/** History rows that fit, and how to get the older ones. */
function history(rows, limit, row) {
  const shown = fit(rows.map(row), limit);
  const last = /** @type {any} */ (shown[shown.length - 1]);
  const more = shown.length < rows.length || rows.length === limit;
  return stored(
    shown,
    more && last && `For older ones, call this again with the same arguments and before: ${last.entry}.`,
  );
}
const BEFORE = {
  type: "integer",
  minimum: 1,
  description: "only entries older than this entry number (for the next page)",
};

/** Whether a place lacks its text in a language. Texts are in srcLang (English without it), translations in tr. */
const untranslated = (p, l) => (p.srcLang || "en") !== l && PLACE_TR_FIELDS.some((f) => p[f] && !p.tr?.[l]?.[f]);
const YES_NO = ["must", "done", "book", "booked"];

const BY = ["assistant", "people"];
const KINDS = ["places", "deleted", "settings"];
/** What is wrong with the values of list_places' filters, or null: a filter that is dropped or misread would look like one
 *  that found everything, or nothing. a: the arguments without empty ones. */
function wrongFilter(db, a, places) {
  const one = (k, allowed) =>
    a[k] === undefined || allowed.includes(a[k]) ? null : `${k}: one of ${allowed.join(", ")}`;
  for (const k of YES_NO)
    if (a[k] !== undefined && typeof a[k] !== "boolean") return `${k}: true or false (not as a text)`;
  for (const k of ["cat", "sub", "tag", "for", "day", "untranslated"])
    if (a[k] !== undefined && typeof a[k] !== "string") return `${k}: a text`;
  const bad =
    one("status", PLACE_FIELDS.status.values) ||
    one("confidence", PLACE_FIELDS.confidence.values) ||
    one("by", BY) ||
    one("missing", Object.keys(PLACE_FIELDS));
  if (bad) return bad;
  // also what only places have: a category the trip no longer has, a language it stopped using
  const cats = tripCategories(settings(db));
  const used = (k) => places.some((p) => p[k] === a[k]);
  if (a.cat && a.cat !== "trip" && !Object.hasOwn(cats, a.cat) && !used("cat"))
    return `cat: one of ${Object.keys(cats).join(", ")}`;
  if (a.sub && !used("sub")) {
    const subs = Object.entries(cats)
      .filter(([k]) => !a.cat || k === a.cat || (k === "stay" && a.cat === "trip"))
      .flatMap(([, c]) => c.subs.map(([s]) => s));
    if (!subs.includes(a.sub)) return `sub: ${subs.length ? `one of ${subs.join(", ")}` : "this category has none"}`;
  }
  if (a.day && !/^\d{4}-\d{2}-\d{2}$/.test(a.day)) return "day: YYYY-MM-DD";
  if (a.untranslated) {
    const langs = ["en", ...list(db, "i18n").map((l) => l.id)];
    if (!langs.includes(a.untranslated) && !places.some((p) => p.srcLang === a.untranslated || p.tr?.[a.untranslated]))
      return `untranslated: a language of this trip: ${langs.join(", ")}`;
  }
  if (
    a.near !== undefined &&
    !(
      Number.isFinite(a.near.lat) &&
      Number.isFinite(a.near.lng) &&
      (a.near.km === undefined || a.near.km === null || (Number.isFinite(a.near.km) && a.near.km > 0))
    )
  )
    return "near: {lat, lng} as numbers, and km (a number above 0) if you want a limit";
  return null;
}

/** @type {Record<string, import("../common.js").Tool>} */
export const reading = {
  list_places: {
    kind: { title: "List places", reads: true },
    description:
      "The trip's places, one short row each, in pages: {count (all that fit the filters), places, next}. Filters can be combined; without any, every place. get_place gives everything about one.",
    inputSchema: {
      type: "object",
      properties: {
        cat: { type: "string", description: "a category key (get_instructions lists this trip's)" },
        sub: { type: "string", description: "a sub-category key" },
        tag: { type: "string" },
        must: { type: "boolean", description: "Only wishlisted (true) or not (false)" },
        done: { type: "boolean" },
        book: { type: "boolean", description: "needs booking" },
        booked: { type: "boolean" },
        status: { type: "string", enum: PLACE_FIELDS.status.values },
        confidence: { type: "string", enum: PLACE_FIELDS.confidence.values },
        for: { type: "string", description: "the name of a person it suits" },
        by: { type: "string", enum: BY, description: "who added it" },
        day: { type: "string", description: "planned for this day, YYYY-MM-DD" },
        near: {
          type: "object",
          description: "nearest first, with the distance in metres (a straight line)",
          properties: {
            lat: { type: "number" },
            lng: { type: "number" },
            km: { type: "number", description: "no further than this" },
          },
          required: ["lat", "lng"],
        },
        missing: {
          type: "string",
          enum: Object.keys(PLACE_FIELDS),
          description: "only places without this field, e.g. short, img or hours",
        },
        untranslated: {
          type: "string",
          description:
            "a language code of this trip (see list_languages): only places missing a translation in that language (for any translated text field)",
        },
        ...PAGING,
      },
    },
    run(sent, { db }) {
      const a = Object.fromEntries(Object.entries(sent).filter(([, v]) => v !== undefined && v !== null && v !== ""));
      const places = allPlaces(db);
      if (a.by === "claude") a.by = "assistant"; // its old name
      const wrong = wrongFilter(db, a, places);
      if (wrong) return failed(wrong);
      let who = null;
      if (a.for) {
        const { body, message } = withIds(db, { for: [a.for] });
        if (message) return failed(message);
        who = body.for[0];
      }
      const near = a.near || null;
      const max = near?.km ? near.km * 1000 : null;
      return page(
        db,
        places.filter(
          (p) =>
            (!a.cat || p.cat === a.cat || (a.cat === "stay" && p.cat === "trip")) &&
            ["sub", "status", "confidence", "day"].every((k) => !a[k] || p[k] === a[k]) &&
            (!a.tag ||
              (Array.isArray(p.tags) && p.tags.some((t) => String(t).toLowerCase() === String(a.tag).toLowerCase()))) &&
            (!who || (Array.isArray(p.for) && p.for.includes(who))) &&
            (!a.by || byAssistant(p) === (a.by === "assistant")) &&
            (!a.missing || empty(p[a.missing])) &&
            (!a.untranslated || untranslated(p, a.untranslated)) &&
            (max === null || (typeof p.lat === "number" && typeof p.lng === "number" && distanceM(near, p) <= max)) &&
            YES_NO.every((k) => typeof a[k] !== "boolean" || !!p[k] === a[k]),
        ),
        a,
        near,
      );
    },
  },
  search_places: {
    kind: { title: "Search places", reads: true },
    description:
      "Find places whose name, tags, about, tips, address, notes or translations contain all the words in the query. Answers like list_places.",
    inputSchema: { type: "object", properties: { query: { type: "string" }, ...PAGING }, required: ["query"] },
    run(a, { db }) {
      const words = String(a.query || "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      if (!words.length) return failed("query is required");
      return page(
        db,
        allPlaces(db).filter((p) => {
          const tr = Object.values(plain(p.tr) ? p.tr : {}).flatMap((v) => Object.values(v || {}));
          const hay = [
            p.id,
            p.name,
            (Array.isArray(p.tags) ? p.tags : []).join(" "),
            p.short,
            p.about,
            p.tips,
            p.address,
            p.note,
            p.notes,
            ...tr,
          ]
            .join(" ")
            .toLowerCase();
          return words.every((w) => hay.includes(w));
        }),
        a,
      );
    },
  },
  get_place: {
    kind: { title: "Read a place", reads: true },
    description: "Everything about one place, with its translations, and its version.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        lang: { type: "string", description: "only the translation in this language" },
      },
      required: ["id"],
    },
    run(a, { db }) {
      const d = read(db, "places", String(a.id));
      if (!d) return failed(`No place with id "${a.id}"`);
      const place = { ...withNames(db, d.data), id: a.id };
      const tr = plain(place.tr) ? place.tr : {};
      const version = `This is version ${d.version} of the place.`;
      if (a.lang) {
        const { tr: _, ...rest } = place;
        return stored(tr[a.lang] ? { ...rest, tr: { [a.lang]: tr[a.lang] } } : rest, version);
      }
      if (JSON.stringify(place).length <= MAX_CHARS || !Object.keys(tr).length) return stored(place, version);
      delete place.tr;
      return stored(
        place,
        `${version} Its translations are too long for one answer: call this again with lang, one of ${Object.keys(tr).join(", ")}.`,
      );
    },
  },
  get_history: {
    kind: { title: "History of a place", reads: true },
    description:
      'The saved versions of one place (or the brief: id "brief", or the settings: id "config"), newest first, with who changed what. Use the entry number with restore_version.',
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 200, description: "default 50" },
        before: BEFORE,
      },
      required: ["id"],
    },
    run(a, { db }) {
      const named = changeNamer(db);
      const limit = within(a.limit, 1, 200, 50);
      return history(activity(db, { limit, before: a.before, doc: String(a.id), withImports: true }), limit, (r) => ({
        entry: r.id,
        when: day(r.at),
        who: r.who,
        action: r.action,
        version: r.version,
        restorable: r.restorable,
        changes: named(r.changes),
      }));
    },
  },
  get_activity: {
    kind: { title: "Recent changes", reads: true },
    description: "Recent change log: who (each person, or an assistant) changed what and when, newest first.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 500, description: "default 50, max 500" },
        who: { type: "string", description: "a person's (or assistant's) name as in the app" },
        place_id: { type: "string" },
        kind: {
          type: "string",
          enum: KINDS,
          description: "only changes of places, only deletions, or only settings, brief and languages",
        },
        before: BEFORE,
      },
    },
    run(a, { db }) {
      const named = changeNamer(db);
      const limit = within(a.limit, 1, 500, 50);
      const kind = a.kind || undefined;
      if (kind && !KINDS.includes(kind)) return failed(`kind: one of ${KINDS.join(", ")}`);
      return history(
        activity(db, {
          limit,
          before: a.before,
          kind,
          ...(a.who ? { who: String(a.who) } : {}),
          ...(a.place_id ? { doc: String(a.place_id) } : {}),
        }),
        limit,
        (r) => ({
          entry: r.id,
          when: day(r.at),
          who: r.who,
          action: r.action,
          id: r.doc_id,
          name: r.name,
          changes: named(r.changes),
        }),
      );
    },
  },
};
