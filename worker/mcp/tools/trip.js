// The trip itself: instructions, brief, settings, template and languages.
import { ICONS, TEMPLATES } from "../../../lib/schema.js";
import { OFFLINE, countTiles } from "../../../lib/geo.js";
import { presetConfig } from "../../../lib/presets.js";
import { checkTripConfig, isLangCode, tripCategories } from "../../../lib/shared.js";
import { list, read } from "../../trip/store.js";
import { change, done, failed, plain, text, travellers } from "../common.js";
import { instructions } from "../instructions.js";

const config = (db) => /** @type {any} */ (read(db, "trip", "config")?.data || {});

/** Every English text of the app (the build writes the list), or [] when it can't be read now. */
async function uiKeys(X) {
  const r = await X.env?.ASSETS?.fetch(new Request("https://assets/i18n-keys.json")).catch(() => null);
  const keys = r?.ok && (r.headers.get("content-type") || "").includes("json") ? await r.json().catch(() => null) : null;
  return Array.isArray(keys) ? keys : [];
}

/** @type {Record<string, import("../common.js").Tool>} */
export const trip = {
  get_instructions: {
    description: "How this trip map works: data schema for places and the protocol for adding places. Call this first in a session before writing.",
    inputSchema: { type: "object", properties: {} },
    run(a, X) {
      const langs = list(X.db, "i18n").map((l) => ({ code: l.id, name: String(l.data.name || l.id) }));
      return text(instructions({ config: config(X.db), people: travellers(X.db), base: new URL(X.url).origin, me: X.actor.name, langs: [{ code: "en", name: "English" }, ...langs] }));
    },
  },
  get_trip_brief: {
    description: "Read the trip brief (flights, stays, bookings, taste, to-dos, decisions). Read it before planning anything.",
    inputSchema: { type: "object", properties: {} },
    run: (a, { db }) => text(/** @type {any} */ (read(db, "trip", "brief"))?.data?.text || "(empty)"),
  },
  update_trip_brief: {
    description: "Replace the trip brief text (read it first and send the full new text: keep what's there; append or edit), and/or its translations tr: {<language code>: {text}, …} (one entry per language from list_languages). Changing the English text without tr drops the old translations.",
    inputSchema: { type: "object", properties: { text: { type: "string" }, tr: { type: "object" } } },
    run(a, X) {
      if (a.text !== undefined && (typeof a.text !== "string" || !a.text.trim())) return failed("text can't be empty");
      if (a.text === undefined && !a.tr) return failed("send text and/or tr");
      return done(X, change(X, { col: "trip", id: "brief", mode: "patch", body: { ...(a.text !== undefined ? { text: a.text } : {}), ...(a.tr ? { tr: a.tr } : {}) } }));
    },
  },
  get_trip_config: {
    description: "The trip's settings: title, city, start/end dates (YYYY-MM-DD), time zone, map area (bounds [[south,west],[north,east]], center {lat,lng}) and the offline map area (offline {bounds}: what each person can save on their phone).",
    inputSchema: { type: "object", properties: {} },
    run: (a, { db }) => text(config(db)),
  },
  update_trip_config: {
    description: "Change some trip settings (others stay; null removes one). Only when the user asks (e.g. setting up a new trip), and only if the owner lets assistants change settings.",
    inputSchema: { type: "object", properties: { title: { type: "string" }, city: { type: "string" }, start: { type: "string" }, end: { type: "string" }, tz: { type: "string" },
      center: { type: "object" }, bounds: { type: "array" }, offline: { type: "object" },
      travel: { type: "string", description: "\"walk\" (default: distances as walking times), \"drive\" (road trips) or \"hike\" (nature trips: just the distance)" }, units: { type: "string", description: "\"km\" (default) or \"mi\"" },
      idleDays: { type: "number", description: "devices unused this many days are signed out (0 = never, the default). Only when the owner asks." },
      categories: { type: "object", description: `the trip's changes to the default categories, replaced as a whole: {<key>: {name, about, icon, color "#rrggbb", indoor, subs [[key, name, "in"|"out"]], hideSubs [keys], hidden, tr {<lang>: {name, subs {<key>: name}}}}}; a new key adds a category (needs name). icon: one emoji, or ${ICONS.join(", ")}` },
      filters: { type: "array", description: "the trip's own quick filters (up to 12), e.g. [{key: \"xmas\", emoji: \"🎄\", label: \"Christmas\", tags: [\"christmas\"], subs: [\"xmas\"], tr: {he: \"חג המולד\"}}]: a place matches by tag or sub-category" },
      local: { type: "object", description: "title and city per language code: {<code>: {title, city}}, e.g. {ja: {title: \"東京旅行\", city: \"東京\"}}" },
      base: { type: "string", description: "\"city\" (default: the built-in city categories plus the trip's changes) or \"none\" (only the trip's own categories, in their order)" },
      quick: { type: "array", description: "which built-in quick filters to show: any of veg, indoor, free, calm" },
      ideas: { type: "array", description: "search ideas shown under an empty search box, up to 16 [emoji, word] pairs" },
      preset: { type: "string", description: "the template the trip started from (information only; apply_template sets it)" },
      mapStyle: { type: "string", description: "\"streets\" (default) or \"topo\" (for hiking and ski trips)" },
      fields: { type: "array", description: "the trip's own place fields (up to 12), replaced as a whole, e.g. [{key: \"km\", label: \"Distance\", type: \"number\", unit: \"km\", cats: [\"trail\"]}, {key: \"level\", label: \"Difficulty\", type: \"choice\", options: [[\"easy\", \"Easy\"], [\"hard\", \"Hard\"]]}]; types number|text|choice|yesno. Places keep values in extra {<key>: value}. A filter can use one: {field: {key: \"km\", max: 8}} or {field: {key: \"level\", eq: \"easy\"}}" } } },
    run(a, X) {
      const { name, tr, ...body } = a; // (not settings)
      if (!Object.keys(body).length) return failed("send one or more settings (see get_trip_config)");
      const bad = checkTripConfig(body);
      if (bad) return failed(bad);
      const r = change(X, { col: "trip", id: "config", mode: "patch", body });
      const area = /** @type {any} */ (r).data?.offline?.bounds;
      if (r.error || !area) return done(X, r);
      const n = countTiles(area); // what the offline area costs each phone that saves it
      return text({ ok: true, settings: r.data, offlineTiles: n, ...(n > OFFLINE.maxTiles ? { note: `the offline area needs ${n} map tiles; a phone saves at most ${OFFLINE.maxTiles}: make it smaller` } : {}) });
    },
  },
  apply_template: {
    description: "Start the trip's categories, sub-categories, quick filters and search ideas from a template: city (the built-in defaults), nature (hiking), road (road trip), beach (beach & family) or ski. It replaces the categories, quick filters, search ideas and place fields, and sets the map style and distances (nature, ski: topo map; city brings back the street map); places keep their category key (an unknown one shows under the first category). Only when the owner asks, usually when setting up a new trip.",
    inputSchema: { type: "object", properties: { name: { type: "string", enum: TEMPLATES } }, required: ["name"] },
    run(a, X) {
      const body = TEMPLATES.includes(a.name) ? presetConfig(a.name) : null;
      if (!body) return failed(`name: one of ${TEMPLATES.join(", ")}`);
      const r = change(X, { col: "trip", id: "config", mode: "patch", body });
      return r.error ? done(X, r) : text({ ok: true, template: a.name, categories: Object.keys(tripCategories(r.data)) });
    },
  },
  list_languages: {
    description: "The languages this trip's app offers (English is built in), with how much of the app's text each has translated.",
    inputSchema: { type: "object", properties: {} },
    async run(a, X) {
      const keys = await uiKeys(X);
      const langs = list(X.db, "i18n").map(({ id, data }) => ({ code: id, name: data.name, translated: keys.filter((k) => data.strings?.[k]).length, of: keys.length }));
      return text({ languages: [{ code: "en", name: "English", builtIn: true }, ...langs] });
    },
  },
  get_ui_strings: {
    description: "The app's interface texts for one language: English text → translation. missing:true returns only the English texts not translated yet (translate those, then set_ui_strings). Plural texts are \"one|other\" in English; translate them as the language's plural forms joined by | in Intl.PluralRules order one|few|many|other. Keep {placeholders} exactly.",
    inputSchema: { type: "object", properties: { lang: { type: "string", description: "a language code, e.g. de or pt-BR" }, missing: { type: "boolean" } }, required: ["lang"] },
    async run(a, X) {
      if (!isLangCode(a.lang)) return failed("lang must be a language code, e.g. de or pt-BR");
      if (a.lang === "en") return failed("English is the app's own language: nothing to translate");
      const keys = a.missing ? await uiKeys(X) : [];
      const d = /** @type {any} */ (read(X.db, "i18n", a.lang)?.data || {}), strings = d.strings || {};
      return text(a.missing ? { lang: a.lang, missing: keys.filter((k) => !strings[k]) } : { lang: a.lang, name: d.name, strings });
    },
  },
  set_ui_strings: {
    description: "Add or change interface translations for a language (merged into what's there; an empty string removes one). A new language code adds that language to the trip: send its name too (in that language, e.g. \"Deutsch\"). Only when the user asks for a language, and only if the owner lets assistants change settings.",
    inputSchema: { type: "object", properties: { lang: { type: "string" }, name: { type: "string" }, strings: { type: "object" } }, required: ["lang"] },
    run(a, X) {
      if (!isLangCode(a.lang) || a.lang === "en") return failed("lang must be a language code other than en, e.g. de or pt-BR");
      if (a.strings !== undefined && !plain(a.strings)) return failed("strings: an object {English text: translation}");
      const cur = /** @type {any} */ (read(X.db, "i18n", a.lang)?.data);
      const name = (typeof a.name === "string" ? a.name.trim().slice(0, 40) : "") || cur?.name;
      if (!name) return failed("a new language needs its name (in that language)");
      const strings = { ...cur?.strings };
      for (const [en, v] of Object.entries(a.strings || {})) {
        if (en.length > 400 || typeof v !== "string" || v.length > 600) continue; // not a text of the app
        if (v === "") delete strings[en]; else strings[en] = v;
      }
      const r = change(X, { col: "i18n", id: a.lang, mode: "set", body: { name, strings } });
      return r.error ? done(X, r) : text({ ok: true, lang: a.lang, translated: Object.keys(strings).length });
    },
  },
};
