// Reading places and the history. (Sign-ins and devices are the owner's alone: the store leaves them out.)
import { PLACE_TR_FIELDS } from "../../../lib/schema.js";
import { activity, read } from "../../trip/store.js";
import { allPlaces, changeNamer, failed, placeNamer, text, withNames } from "../common.js";

const LIST_FIELDS = ["name", "cat", "address", "must", "done", "book", "booked", "status", "confidence", "by", "tags", "lat", "lng", "guests", "stayType", "from", "to", "sub", "for", "veg", "rating", "crowd", "short", "extra"];
const pick = (p) => Object.fromEntries(["id", ...LIST_FIELDS].filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
const listed = (db, places) => { const named = placeNamer(db); return text({ count: places.length, places: places.map((p) => pick(named(p))) }); };

/** @type {Record<string, import("../common.js").Tool>} */
export const reading = {
  list_places: {
    description: "List every place with its key fields (id, name, cat, address, must=wishlist, done, book, booked, status, confidence, by, tags, lat, lng). Optional filters.",
    inputSchema: { type: "object", properties: {
      cat: { type: "string", description: "a category key (get_instructions lists this trip's)" },
      untranslated: { type: "string", description: "a language code of this trip (see list_languages): only places missing a translation in that language (for any translated text field)" },
      must: { type: "boolean", description: "Only wishlisted (true) or not (false)" },
      done: { type: "boolean" } } },
    run(a, { db }) {
      const places = allPlaces(db).filter((p) => (!a.cat || p.cat === a.cat || (a.cat === "stay" && p.cat === "trip"))
        && (!a.untranslated || PLACE_TR_FIELDS.some((f) => p[f] && !p.tr?.[a.untranslated]?.[f]))
        && (typeof a.must !== "boolean" || !!p.must === a.must) && (typeof a.done !== "boolean" || !!p.done === a.done));
      return listed(db, places.sort((x, y) => (x.order ?? 1e9) - (y.order ?? 1e9)));
    },
  },
  search_places: {
    description: "Find places whose name, tags, about, tips, address or note contain all the words in the query.",
    inputSchema: { type: "object", properties: { query: { type: "string" } }, required: ["query"] },
    run(a, { db }) {
      const words = String(a.query || "").toLowerCase().split(/\s+/).filter(Boolean);
      if (!words.length) return failed("query is required");
      return listed(db, allPlaces(db).filter((p) => {
        const hay = [p.id, p.name, (Array.isArray(p.tags) ? p.tags : []).join(" "), p.about, p.tips, p.address, p.note].join(" ").toLowerCase();
        return words.every((w) => hay.includes(w));
      }));
    },
  },
  get_place: {
    description: "Full data for one place.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run(a, { db }) {
      const d = read(db, "places", String(a.id));
      return d ? text({ ...withNames(db, d.data), id: a.id }) : failed(`No place with id "${a.id}"`);
    },
  },
  get_history: {
    description: "Every saved version of one place (or the brief: id \"brief\"), newest first, with who changed what. Use the entry number with restore_version.",
    inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] },
    run(a, { db }) {
      const named = changeNamer(db);
      return text(activity(db, { limit: 200, doc: String(a.id), withImports: true })
        .map((r) => ({ entry: r.id, when: new Date(r.at).toISOString(), who: r.who, action: r.action, version: r.version, restorable: r.restorable, changes: named(r.changes) })));
    },
  },
  get_activity: {
    description: "Recent change log: who (each person, or an assistant) changed what and when, newest first.",
    inputSchema: { type: "object", properties: { limit: { type: "number", description: "default 50, max 500" }, who: { type: "string", description: "a person's (or assistant's) name as in the app" }, place_id: { type: "string" } } },
    run(a, { db }) {
      const named = changeNamer(db);
      return text(activity(db, { limit: Number(a.limit) || 50, ...(a.who ? { who: String(a.who) } : {}), ...(a.place_id ? { doc: String(a.place_id) } : {}) })
        .map((r) => ({ entry: r.id, when: new Date(r.at).toISOString(), who: r.who, action: r.action, id: r.doc_id, name: r.name, changes: named(r.changes) })));
    },
  },
};
