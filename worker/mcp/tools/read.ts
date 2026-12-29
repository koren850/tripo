// Reading places and the history. (Sign-ins and devices are the owner's alone: the store leaves them out.)
// Every answer fits a client's limits: rows are short, and what doesn't fit comes with the next call.
import {
  type ActivityRow,
  type AnyDoc,
  type DB,
  PLACE_FIELDS,
  PLACE_TR_FIELDS,
  byAssistant,
} from "../../../lib/schema.ts";
import { type LatLng, distanceM } from "../../../lib/geo.ts";
import { type TripCategory, tripCategories } from "../../../lib/shared.ts";
import { isObject, plainLetters } from "../../../lib/util.ts";
import { HISTORY_KINDS, activity, list, read } from "../../trip/store.ts";
import {
  type Tool,
  MAX_CHARS,
  allPlaces,
  answerWithTripData,
  changeNamer,
  clampNumber,
  commentsOn,
  errorAnswer,
  firstThatFit,
  placeNamer,
  settings,
  withIds,
  withNames,
} from "../common.ts";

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
/** What can be asked for with `fields`. */
const FIELDS = [...Object.keys(PLACE_FIELDS), "updatedAt", "updatedBy"];
const isEmpty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === false ||
  value === "" ||
  (Array.isArray(value) && !value.length) ||
  (isObject(value) && !Object.keys(value).length);
const isOnMap = (place: AnyDoc) => typeof place.lat === "number" && typeof place.lng === "number";
const PAGE = { limit: 100, max: 200 };

/** Where a row is in the order. */
type Spot = { key: number; id: string };
/** The next page starts after a row, not at a number: places added or changed meanwhile move nothing. */
const cursorOf = (row: Spot) => `${row.key}~${row.id}`;
function readCursor(cursor: unknown): Spot | null {
  const at = typeof cursor === "string" ? cursor.indexOf("~") : -1;
  const key = at > 0 ? Number((cursor as string).slice(0, at)) : NaN;
  return Number.isFinite(key) ? { key, id: (cursor as string).slice(at + 1) } : null;
}
/** By key (the place in the order, or the distance), then by id. The key may be NaN: a distance from a spot that is
 *  not on the earth. */
function inOrder(a: Spot, b: Spot) {
  const byKey = a.key - b.key;
  if (byKey) return byKey;
  if (a.id === b.id) return 0;
  return a.id < b.id ? -1 : 1;
}
const NO_ORDER = 1e15; // places without an order come last
const NO_PIN = 1e9; // and so do places without a pin, by distance

/** One page of places, by the trip's own order, or by distance when `near` is given. args: the paging arguments. */
function page(db: DB, places: AnyDoc[], args: any, near: LatLng | null = null) {
  const { fields = ROW, cursor } = args;
  if (!Array.isArray(fields) || fields.some((field) => !FIELDS.includes(field) && field !== "id"))
    return errorAnswer(`fields: a list of ${FIELDS.join(", ")}`);
  const after = cursor ? readCursor(cursor) : null;
  if (!after && cursor) return errorAnswer("cursor: send the `next` of the page before, as it is");
  const keyOf = (place: AnyDoc) => {
    if (near) return isOnMap(place) ? Math.round(distanceM(near, place as LatLng)) : NO_PIN;
    return typeof place.order === "number" ? place.order : NO_ORDER;
  };
  const all = places.map((place) => ({ place, id: place.id, key: keyOf(place) })).sort(inOrder);
  const rest = after ? all.filter((row) => inOrder(row, after) > 0) : all;
  const limit = clampNumber(args.limit, 1, PAGE.max, PAGE.limit);
  const named = placeNamer(db);
  const show = ({ place, key }: Spot & { place: AnyDoc }) => {
    const values = named(place);
    const wanted = fields.filter((field) => field !== "id" && !isEmpty(values[field]));
    return {
      id: place.id,
      ...Object.fromEntries(wanted.map((field) => [field, values[field]])),
      ...(near ? { metres: key } : {}),
    };
  };
  const shown = firstThatFit(rest.slice(0, limit).map(show), limit);
  const more = rest.length > shown.length;
  return answerWithTripData(
    { count: all.length, places: shown, ...(more ? { next: cursorOf(rest[shown.length - 1]) } : {}) },
    more &&
      `${shown.length} of ${all.length} places are here. For the next ones, call this again with the same arguments and cursor: the value of "next".`,
  );
}
/** The arguments of a tool that answers in pages. */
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

const when = (ms: number) => new Date(ms).toISOString();
/** History rows that fit, and how to get the older ones. show: a row as the tool shows it. */
function history(rows: ActivityRow[], limit: number, show: (row: ActivityRow) => object) {
  const shown = firstThatFit(rows.map(show), limit);
  const last = shown[shown.length - 1] as any;
  const more = shown.length < rows.length || rows.length === limit;
  return answerWithTripData(
    shown,
    more && last && `For older ones, call this again with the same arguments and before: ${last.entry}.`,
  );
}
/** The argument before, for the older rows. */
const BEFORE = {
  type: "integer",
  minimum: 1,
  description: "only entries older than this entry number (for the next page)",
};

/** Whether a place lacks its text in a language. Texts are in srcLang (English without it), translations in tr. */
const isUntranslated = (place: AnyDoc, lang: string) =>
  (place.srcLang || "en") !== lang && PLACE_TR_FIELDS.some((field) => place[field] && !place.tr?.[lang]?.[field]);

/* list_places' filters, by the kind of their value */
const YES_NO = ["must", "done", "book", "booked"];
const TEXTS = ["cat", "sub", "tag", "for", "day", "untranslated"];
const BY = ["assistant", "people"];
const EXACT = ["sub", "status", "confidence", "day"]; // the place's field must be the same

/** What get_activity can be asked for: all but "access", which is for owners. */
const KINDS = Object.keys(HISTORY_KINDS).filter((kind) => kind !== "access");
/** What is wrong with the values of list_places' filters, or null: a filter that is dropped or misread would look
 *  like one that found everything, or nothing. args: the arguments without empty ones. */
function wrongFilter(db: DB, args: any, places: AnyDoc[]) {
  for (const key of YES_NO)
    if (args[key] !== undefined && typeof args[key] !== "boolean") return `${key}: true or false (not as a text)`;
  for (const key of TEXTS) if (args[key] !== undefined && typeof args[key] !== "string") return `${key}: a text`;
  const choices: Record<string, string[]> = {
    status: PLACE_FIELDS.status.values!,
    confidence: PLACE_FIELDS.confidence.values!,
    by: BY,
    missing: Object.keys(PLACE_FIELDS),
  };
  for (const [key, allowed] of Object.entries(choices))
    if (args[key] !== undefined && !allowed.includes(args[key])) return `${key}: one of ${allowed.join(", ")}`;
  return (
    wrongCategory(tripCategories(settings(db)), args, places) ||
    (args.day && !/^\d{4}-\d{2}-\d{2}$/.test(args.day) ? "day: YYYY-MM-DD" : null) ||
    wrongLanguage(db, args.untranslated, places) ||
    wrongNear(args.near)
  );
}
/** What is wrong with cat or sub, or null. A category the trip no longer has is right while a place still has it. */
function wrongCategory(categories: Record<string, TripCategory>, { cat, sub }: any, places: AnyDoc[]) {
  const isUsed = (field: string, value: unknown) => places.some((place) => place[field] === value);
  if (cat && cat !== "trip" && !Object.hasOwn(categories, cat) && !isUsed("cat", cat))
    return `cat: one of ${Object.keys(categories).join(", ")}`;
  if (!sub || isUsed("sub", sub)) return null;
  const subs = Object.entries(categories)
    .filter(([key]) => !cat || key === cat || (key === "stay" && cat === "trip"))
    .flatMap(([, category]) => category.subs.map(([key]) => key));
  if (subs.includes(sub)) return null;
  return `sub: ${subs.length ? `one of ${subs.join(", ")}` : "this category has none"}`;
}
/** The same for a language: one the trip stopped using is right while a place still has it. */
function wrongLanguage(db: DB, lang: string, places: AnyDoc[]) {
  if (!lang) return null;
  const langs = ["en", ...list(db, "i18n").map((row) => row.id)];
  if (langs.includes(lang) || places.some((place) => place.srcLang === lang || place.tr?.[lang])) return null;
  return `untranslated: a language of this trip: ${langs.join(", ")}`;
}
/** What is wrong with the `near` of a search, or null. */
function wrongNear(near: any) {
  if (near === undefined) return null;
  const { lat, lng, km } = near;
  const isRight =
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    (km === undefined || km === null || (Number.isFinite(km) && km > 0));
  return isRight ? null : "near: {lat, lng} as numbers, and km (a number above 0) if you want a limit";
}

/** Whether a place fits list_places' filters. personId: who `for` names. near: filters only when it has km. */
function fitsFilters(
  place: AnyDoc,
  args: any,
  { personId, near }: { personId: string | null; near: (LatLng & { km?: number }) | null },
) {
  const isInCategory = place.cat === args.cat || (args.cat === "stay" && place.cat === "trip");
  if (args.cat && !isInCategory) return false;
  if (EXACT.some((key) => args[key] && place[key] !== args[key])) return false;
  if (YES_NO.some((key) => typeof args[key] === "boolean" && !!place[key] !== args[key])) return false;
  if (args.tag && !hasTag(place, args.tag)) return false;
  if (personId && !(Array.isArray(place.for) && place.for.includes(personId))) return false;
  if (args.by && byAssistant(place) !== (args.by === "assistant")) return false;
  if (args.missing && !isEmpty(place[args.missing])) return false;
  if (args.untranslated && !isUntranslated(place, args.untranslated)) return false;
  return !near?.km || (isOnMap(place) && distanceM(near, place as LatLng) <= near.km * 1000);
}
const hasTag = (place: AnyDoc, wanted: string) =>
  Array.isArray(place.tags) && place.tags.some((tag) => String(tag).toLowerCase() === wanted.toLowerCase());

/** Everything search_places looks in, in small letters without accents. */
function searchText(place: AnyDoc) {
  const translations = Object.values(isObject(place.tr) ? place.tr : {}).flatMap((texts) => Object.values(texts || {}));
  const texts = [
    place.id,
    place.name,
    (Array.isArray(place.tags) ? place.tags : []).join(" "),
    place.short,
    place.about,
    place.tips,
    place.address,
    place.note,
    place.notes,
    ...translations,
  ];
  return plainLetters(texts.join(" "));
}

export const reading: Record<string, Tool> = {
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
        must: { type: "boolean", description: "Only what is recommended to the group (★, true) or the others (false)" },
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
      const given = Object.entries(sent).filter(([, value]) => value !== undefined && value !== null && value !== "");
      const args: any = Object.fromEntries(given);
      const places = allPlaces(db);
      if (args.by === "claude") args.by = "assistant"; // its old name
      const wrong = wrongFilter(db, args, places);
      if (wrong) return errorAnswer(wrong);
      let personId = null;
      if (args.for) {
        const { body, message } = withIds(db, { for: [args.for] });
        if (message) return errorAnswer(message);
        personId = body!.for[0];
      }
      const near = args.near || null;
      return page(
        db,
        places.filter((place) => fitsFilters(place, args, { personId, near })),
        args,
        near,
      );
    },
  },
  search_places: {
    kind: { title: "Search places", reads: true },
    description:
      "Find places whose name, tags, about, tips, address, notes or translations contain all the words in the query (accents and capitals don't matter). Answers like list_places.",
    inputSchema: { type: "object", properties: { query: { type: "string" }, ...PAGING }, required: ["query"] },
    run(args, { db }) {
      const words = plainLetters(args.query || "")
        .split(/\s+/)
        .filter(Boolean);
      if (!words.length) return errorAnswer("query is required");
      const found = allPlaces(db).filter((place) => {
        const all = searchText(place);
        return words.every((word) => all.includes(word));
      });
      return page(db, found, args);
    },
  },
  get_place: {
    kind: { title: "Read a place", reads: true },
    description:
      "Everything about one place, with its translations, what the people on the trip have said about it (comments), and its version.",
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string" },
        lang: { type: "string", description: "only the translation in this language" },
      },
      required: ["id"],
    },
    run({ id, lang }, { db }) {
      const doc = read(db, "places", String(id));
      if (!doc) return errorAnswer(`No place with id "${id}"`);
      const place: AnyDoc = { ...withNames(db, doc.data), id };
      const { tr, ...rest } = place;
      const translations = isObject(tr) ? tr : {};
      const said = commentsOn(db, id).reverse(); // (the newest, when there are too many)
      const comments = firstThatFit(said, 50, MAX_CHARS / 3).reverse();
      const version = [said.length ? JSON.stringify({ comments }) : "", `This is version ${doc.version} of the place.`]
        .filter(Boolean)
        .join("\n");
      if (lang)
        return answerWithTripData(translations[lang] ? { ...rest, tr: { [lang]: translations[lang] } } : rest, version);
      const langs = Object.keys(translations);
      if (JSON.stringify(place).length <= MAX_CHARS || !langs.length) return answerWithTripData(place, version);
      return answerWithTripData(
        rest,
        `${version} Its translations are too long for one answer: call this again with lang, one of ${langs.join(", ")}.`,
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
    run(args, { db }) {
      const named = changeNamer(db);
      const limit = clampNumber(args.limit, 1, 200, 50);
      return history(
        activity(db, { limit, before: args.before, doc: String(args.id), withImports: true }),
        limit,
        (row) => ({
          entry: row.id,
          when: when(row.at),
          who: row.who,
          action: row.action,
          version: row.version,
          restorable: row.restorable,
          changes: named(row.changes),
        }),
      );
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
    run(args, { db }) {
      const named = changeNamer(db);
      const limit = clampNumber(args.limit, 1, 500, 50);
      const kind = args.kind || undefined;
      if (kind && !KINDS.includes(kind)) return errorAnswer(`kind: one of ${KINDS.join(", ")}`);
      return history(
        activity(db, {
          limit,
          before: args.before,
          kind,
          ...(args.who ? { who: String(args.who) } : {}),
          ...(args.place_id ? { doc: String(args.place_id) } : {}),
        }),
        limit,
        (row) => ({
          entry: row.id,
          when: when(row.at),
          who: row.who,
          action: row.action,
          id: row.doc_id,
          name: row.name,
          changes: named(row.changes),
        }),
      );
    },
  },
};
