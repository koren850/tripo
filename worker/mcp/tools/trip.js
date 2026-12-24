// The trip itself: instructions, brief, settings, template and languages.
import { ICONS, TEMPLATES } from "../../../lib/schema.js";
import { OFFLINE, countTiles } from "../../../lib/geo.js";
import { presetConfig } from "../../../lib/presets.js";
import { checkTripConfig, isLangCode, tripCategories } from "../../../lib/shared.js";
import { assetJson, packOf } from "../../packs.js";
import { list, read } from "../../trip/store.js";
import {
  BASE_VERSION,
  MAX_CHARS,
  based,
  change,
  done,
  failed,
  fit,
  outcome,
  plain,
  settings,
  stored,
  text,
  travellers,
  within,
} from "../common.js";
import { instructions } from "../instructions.js";

/** Every English text of the app (the build writes the list), or [] when it can't be read now. */
async function uiKeys(X) {
  const keys = await assetJson(X.env, "/i18n-keys.json");
  return Array.isArray(keys) ? keys : [];
}

/** @type {Record<string, import("../common.js").Tool>} */
export const trip = {
  get_instructions: {
    kind: { title: "How this trip works", reads: true },
    description:
      "How this trip map works: data schema for places and the protocol for adding places. Call this first in a session before writing.",
    inputSchema: { type: "object", properties: {} },
    run(a, X) {
      const langs = list(X.db, "i18n").map((l) => ({ code: l.id, name: String(l.data.name || l.id) }));
      return text(
        instructions({
          config: settings(X.db),
          people: travellers(X.db),
          base: new URL(X.url).origin,
          me: X.actor.name,
          langs: [{ code: "en", name: "English" }, ...langs],
        }),
      );
    },
  },
  get_trip_brief: {
    kind: { title: "Read the brief", reads: true },
    description:
      "Read the trip brief (flights, stays, bookings, taste, to-dos, decisions) and its version. Read it before planning anything.",
    inputSchema: {
      type: "object",
      properties: {
        lang: { type: "string", description: "its translation in this language instead" },
        offset: { type: "integer", minimum: 0, description: "for a long brief: start at this character" },
      },
    },
    run(a, { db }) {
      const d = read(db, "trip", "brief");
      const brief = /** @type {any} */ (d?.data || {});
      const l = a.lang && a.lang !== "en" ? String(a.lang) : null;
      const all = String((l ? brief.tr?.[l]?.text : brief.text) || "");
      const from = within(a.offset, 0, all.length, 0);
      const part = all.slice(from, from + MAX_CHARS).replace(/[\ud800-\udbff]$/, "");
      const end = from + part.length;
      return stored(
        part || "(empty)",
        `Version ${d?.version ?? 0} of the brief${l ? `, in ${l}` : ""}: characters ${from} to ${end} of ${all.length}.${end < all.length ? ` It goes on: call again with offset ${end}. Don't replace the text before you have read all of it.` : ""}`,
      );
    },
  },
  update_trip_brief: {
    kind: { title: "Change the brief" },
    description:
      "Add to the trip brief with append (best for a new decision or booking: the text there stays, and so do its translations), or replace its text (read it first and send the full new text: keep what's there). tr: {<language code>: {text}, …} brings the translations (one entry per language from list_languages; with append, each language's translation of the added part; a language you leave out gets the added part in English). Replacing the English text without tr drops the old translations.",
    inputSchema: {
      type: "object",
      properties: {
        append: { type: "string", description: "text to add at the end, on a new line" },
        text: { type: "string", description: "the whole new text" },
        tr: { type: "object", additionalProperties: { type: "object", properties: { text: { type: "string" } } } },
        base_version: BASE_VERSION,
      },
    },
    run(a, X) {
      if (a.text !== undefined && (typeof a.text !== "string" || !a.text.trim())) return failed("text can't be empty");
      if (a.append !== undefined && (typeof a.append !== "string" || !a.append.trim()))
        return failed("append can't be empty");
      if (a.text !== undefined && a.append !== undefined) return failed("send text or append, not both");
      if (a.text === undefined && a.append === undefined && !a.tr) return failed("send append, text and/or tr");
      const before = /** @type {any} */ (read(X.db, "trip", "brief")?.data || {});
      const join = (old, more) => (old ? `${String(old).trimEnd()}\n${more}` : more);
      const body = { ...(a.text !== undefined ? { text: a.text } : {}), ...(a.tr ? { tr: a.tr } : {}) };
      const notes = [];
      if (a.append !== undefined) {
        body.text = join(before.text, a.append);
        // only a translation that is there can go on; a language without one would get the added part alone
        const has = (l) => !before.text || !!before.tr?.[l]?.text;
        const without = Object.keys(plain(a.tr) ? a.tr : {}).filter((l) => !has(l));
        if (without.length)
          notes.push(
            `Not added in ${without.join(", ")}: the brief has no translation there yet. Send the whole text in tr.`,
          );
        // a translation nobody sent the added part for gets it in English: one more line must not cost the whole text
        const there = Object.keys(plain(before.tr) ? before.tr : {}).filter((l) => before.tr[l]?.text);
        const english = there.filter((l) => a.tr?.[l] === undefined || (plain(a.tr[l]) && a.tr[l].text === undefined));
        if (english.length)
          notes.push(
            `The added part is in English in ${english.join(", ")}: translate it there (get_trip_brief {lang}, then send that language's whole text in tr, without text or append).`,
          );
        if (plain(a.tr) || (english.length && !a.tr))
          body.tr = {
            ...Object.fromEntries(
              Object.entries(a.tr || {})
                .filter(([l]) => has(l))
                .map(([l, v]) => [
                  l,
                  typeof v?.text === "string" ? { ...v, text: join(before.tr?.[l]?.text, v.text) } : v,
                ]),
            ),
            ...Object.fromEntries(english.map((l) => [l, { text: join(before.tr[l].text, a.append) }])),
          };
      }
      return done(X, "brief", change(X, { col: "trip", id: "brief", mode: "patch", body, ...based(a) }), {
        before,
        notes,
      });
    },
  },
  get_trip_config: {
    kind: { title: "Read the settings", reads: true },
    description:
      "The trip's settings: title, city, start/end dates (YYYY-MM-DD), time zone, map area (bounds [[south,west],[north,east]], center {lat,lng}) and the offline map area (offline {bounds}: what each person can save on their phone), categories, filters and fields. The answer ends with their version.",
    inputSchema: {
      type: "object",
      properties: {
        keys: {
          type: "array",
          items: { type: "string" },
          description: 'only these settings, e.g. ["title", "categories"]',
        },
        from: {
          type: "integer",
          minimum: 0,
          description: "with one key whose value is too long for one answer: start at this item of it",
        },
      },
    },
    run(a, { db }) {
      const d = read(db, "trip", "config");
      const c = /** @type {any} */ (d?.data || {});
      const version = `Version ${d?.version ?? 0} of the settings: send it as base_version when you change them.`;
      const all = Object.entries(c).filter(([k]) => !Array.isArray(a.keys) || a.keys.includes(k));
      const size = (x) => JSON.stringify(x).length;
      const [key, value] = all.length === 1 ? all[0] : [];
      const items = value && typeof value === "object" ? Object.entries(value) : [];
      if (items.length && (a.from || size(value) > MAX_CHARS)) {
        // one long setting, some of its items at a time
        const from = within(a.from, 0, items.length, 0);
        const part = fit(items.slice(from), Infinity);
        const end = from + part.length;
        return stored(
          { [key]: Array.isArray(value) ? part.map(([, v]) => v) : Object.fromEntries(part) },
          `Items ${from} to ${end} of ${items.length} of ${key}.${end < items.length ? ` For more, call this again with from: ${end}.` : ""} It is replaced as a whole: put all the parts together before you send it back.`,
          version,
        );
      }
      // the short ones first, so that one long list doesn't push out the rest
      const fits = new Set(
        fit(
          [...all].sort((x, y) => size(x) - size(y)),
          Infinity,
        ).map(([k]) => k),
      );
      const left = all.map(([k]) => k).filter((k) => !fits.has(k));
      return stored(
        Object.fromEntries(all.filter(([k]) => fits.has(k))),
        left.length > 0 &&
          `Too long for one answer, so not here: ${left.join(", ")}. Ask for each on its own with keys.`,
        version,
      );
    },
  },
  update_trip_config: {
    kind: { title: "Change the settings", repeat: true },
    description:
      "Change some trip settings (others stay; null removes one). Read them first and send base_version. Only when the user asks (e.g. setting up a new trip), and only if the owner lets assistants change settings.",
    inputSchema: {
      type: "object",
      properties: {
        base_version: BASE_VERSION,
        title: { type: "string" },
        city: { type: "string" },
        start: { type: "string" },
        end: { type: "string" },
        tz: { type: "string" },
        center: { type: "object" },
        bounds: { type: "array" },
        offline: { type: "object" },
        travel: {
          type: "string",
          description:
            '"walk" (default: distances as walking times), "drive" (road trips) or "hike" (nature trips: just the distance)',
        },
        units: { type: "string", description: '"km" (default) or "mi"' },
        idleDays: {
          type: "number",
          description:
            "devices unused this many days are signed out (0 = never, the default). Only when the owner asks.",
        },
        categories: {
          type: "object",
          description: `the trip's changes to the default categories, replaced as a whole: {<key>: {name, about, icon, color "#rrggbb", indoor, subs [[key, name, "in"|"out"]], hideSubs [keys], hidden, tr {<lang>: {name, subs {<key>: name}}}}}; a new key adds a category (needs name). icon: one emoji, or ${ICONS.join(", ")}`,
        },
        filters: {
          type: "array",
          description:
            'the trip\'s own quick filters (up to 12), e.g. [{key: "xmas", emoji: "🎄", label: "Christmas", tags: ["christmas"], subs: ["xmas"], tr: {he: "חג המולד"}}]: a place matches by tag or sub-category',
        },
        local: {
          type: "object",
          description:
            'title and city per language code: {<code>: {title, city}}, e.g. {ja: {title: "東京旅行", city: "東京"}}',
        },
        base: {
          type: "string",
          description:
            '"city" (default: the built-in city categories plus the trip\'s changes) or "none" (only the trip\'s own categories, in their order)',
        },
        quick: { type: "array", description: "which built-in quick filters to show: any of veg, indoor, free, calm" },
        ideas: {
          type: "array",
          description: "search ideas shown under an empty search box, up to 16 [emoji, word] pairs",
        },
        color: { type: "string", description: '"#rrggbb", the trip\'s cover colour' },
        preset: {
          type: "string",
          description: "the template the trip started from (information only; apply_template sets it)",
        },
        mapStyle: { type: "string", description: '"streets" (default) or "topo" (for hiking and ski trips)' },
        fields: {
          type: "array",
          description:
            'the trip\'s own place fields (up to 12), replaced as a whole, e.g. [{key: "km", label: "Distance", type: "number", unit: "km", cats: ["trail"]}, {key: "level", label: "Difficulty", type: "choice", options: [["easy", "Easy"], ["hard", "Hard"]]}]; types number|text|choice|yesno. Places keep values in extra {<key>: value}. A filter can use one: {field: {key: "km", max: 8}} or {field: {key: "level", eq: "easy"}}',
        },
      },
    },
    run(a, X) {
      const { name, tr, base_version, ...body } = a; // (not settings)
      if (!Object.keys(body).length) return failed("send one or more settings (see get_trip_config)");
      const bad = checkTripConfig(body);
      if (bad) return failed(bad);
      const r = change(X, { col: "trip", id: "config", mode: "patch", body, ...based(a) });
      const area = "offline" in body ? /** @type {any} */ (r).data?.offline?.bounds : null;
      if (r.error || !area) return done(X, "config", r);
      const n = countTiles(area); // what the offline area costs each phone that saves it
      return done(X, "config", r, {
        more: {
          offlineTiles: n,
          ...(n > OFFLINE.maxTiles
            ? {
                note: `the offline area needs ${n} map tiles; a phone saves at most ${OFFLINE.maxTiles}: make it smaller`,
              }
            : {}),
        },
      });
    },
  },
  apply_template: {
    kind: { title: "Apply a template", repeat: true },
    description:
      "Start the trip's categories, sub-categories, quick filters and search ideas from a template: city (the built-in defaults), nature (hiking), road (road trip), beach (beach & family) or ski. It replaces the categories, quick filters, search ideas and place fields, and sets the map style and distances (nature, ski: topo map; city brings back the street map); places keep their category key (an unknown one shows under the first category). Only when the owner asks, usually when setting up a new trip.",
    inputSchema: {
      type: "object",
      properties: { name: { type: "string", enum: TEMPLATES }, base_version: BASE_VERSION },
      required: ["name"],
    },
    run(a, X) {
      const body = TEMPLATES.includes(a.name) ? presetConfig(a.name) : null;
      if (!body) return failed(`name: one of ${TEMPLATES.join(", ")}`);
      const r = change(X, { col: "trip", id: "config", mode: "patch", body, ...based(a) });
      if (r.error) return done(X, "config", r);
      const categories = Object.keys(tripCategories(r.data));
      const { changes, ...what } = outcome(X, "config", r);
      const lost = list(X.db, "places").filter(
        (p) => p.data.cat !== "trip" && !categories.includes(String(p.data.cat)),
      ).length;
      return text({ ...what, template: a.name, categories, ...(lost ? { placesWithoutCategory: lost } : {}) });
    },
  },
  list_languages: {
    kind: { title: "List languages", reads: true },
    description:
      "The languages this trip's app offers (English is built in), with how much of the app's text each has translated (by the trip, or ready-made with the app).",
    inputSchema: { type: "object", properties: {} },
    async run(a, X) {
      const keys = await uiKeys(X);
      const langs = await Promise.all(
        list(X.db, "i18n").map(async ({ id, data }) => {
          const ready = await packOf(X.env, id);
          return {
            code: id,
            name: data.name,
            translated: keys.filter((k) => data.strings?.[k] || ready[k]).length,
            of: keys.length,
          };
        }),
      );
      return stored({ languages: [{ code: "en", name: "English", builtIn: true }, ...langs] });
    },
  },
  get_ui_strings: {
    kind: { title: "Read interface texts", reads: true },
    description:
      "The app's interface texts for one language: English text → translation. missing:true returns only the English texts not translated yet, neither here nor in the app's own ready-made translations, which fill any gap by themselves (translate those, then set_ui_strings, and ask again until none are left). Plural texts are \"one|other\" in English; translate them as the language's plural forms joined by | in Intl.PluralRules order zero|one|two|few|many|other, only those it has (Hebrew: one|two|other). Keep {placeholders} exactly.",
    inputSchema: {
      type: "object",
      properties: {
        lang: { type: "string", description: "a language code, e.g. de or pt-BR" },
        missing: { type: "boolean" },
        cursor: { type: "string", description: "for the next page: the `next` of the one before" },
      },
      required: ["lang"],
    },
    async run(a, X) {
      if (!isLangCode(a.lang)) return failed("lang must be a language code, e.g. de or pt-BR");
      if (a.lang === "en") return failed("English is the app's own language: nothing to translate");
      const keys = a.missing ? await uiKeys(X) : [];
      const ready = a.missing ? await packOf(X.env, a.lang) : {};
      const d = /** @type {any} */ (read(X.db, "i18n", a.lang)?.data || {});
      const strings = d.strings || {};
      const all = (a.missing ? keys.filter((k) => !strings[k] && !ready[k]) : Object.keys(strings)).sort();
      const rest = a.cursor ? all.filter((k) => k > String(a.cursor)) : all;
      const shown = fit(
        rest.map((k) => (a.missing ? [k] : [k, strings[k]])),
        Infinity,
      );
      const next = shown.length < rest.length ? { next: shown[shown.length - 1][0] } : {};
      return stored(
        a.missing
          ? { lang: a.lang, count: all.length, missing: shown.map(([k]) => k), ...next }
          : { lang: a.lang, name: d.name, count: all.length, strings: Object.fromEntries(shown), ...next },
        shown.length < rest.length &&
          `${shown.length} of ${all.length} texts are here. For more, call this again with cursor: the value of "next".`,
      );
    },
  },
  set_ui_strings: {
    kind: { title: "Translate interface texts", repeat: true },
    description:
      'Add or change interface translations for a language (merged into what\'s there; an empty string removes one). A new language code adds that language to the trip: send its name too (in that language, e.g. "Deutsch"). Only when the user asks for a language, and only if the owner lets assistants change settings.',
    inputSchema: {
      type: "object",
      properties: {
        lang: { type: "string" },
        name: { type: "string" },
        strings: {
          type: "object",
          description: "{<English text>: <translation>}",
          additionalProperties: { type: "string" },
        },
      },
      required: ["lang"],
    },
    run(a, X) {
      if (!isLangCode(a.lang) || a.lang === "en")
        return failed("lang must be a language code other than en, e.g. de or pt-BR");
      if (a.strings !== undefined && !plain(a.strings)) return failed("strings: an object {English text: translation}");
      const cur = /** @type {any} */ (read(X.db, "i18n", a.lang)?.data);
      const name = (typeof a.name === "string" ? a.name.trim().slice(0, 40) : "") || cur?.name;
      if (!name) return failed("a new language needs its name (in that language)");
      const strings = { ...cur?.strings };
      const skipped = [];
      let set = 0;
      let removed = 0;
      for (const [en, v] of Object.entries(a.strings || {})) {
        if (en.length > 400 || typeof v !== "string" || v.length > 600)
          skipped.push(en.slice(0, 80)); // not a text of the app
        else if (v === "") {
          if (Object.hasOwn(strings, en)) {
            delete strings[en];
            removed++;
          }
        } else if (strings[en] !== v) {
          strings[en] = v;
          set++;
        }
      }
      const r = change(X, { col: "i18n", id: a.lang, mode: "set", body: { name, strings } });
      return r.error
        ? done(X, a.lang, r)
        : text({
            ok: true,
            action: r.action,
            lang: a.lang,
            version: r.version,
            translated: Object.keys(strings).length,
            set,
            removed,
            ...(skipped.length ? { skipped: skipped.slice(0, 20) } : {}),
          });
    },
  },
};
