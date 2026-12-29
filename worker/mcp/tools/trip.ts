// The trip itself: instructions, brief, settings, template and languages.
import { ICONS, TEMPLATES, UI_TEXT } from "../../../lib/schema.ts";
import { OFFLINE, countTiles } from "../../../lib/geo.ts";
import { presetConfig } from "../../../lib/presets.ts";
import { checkTripConfig, isLangCode, tripCategories } from "../../../lib/shared.ts";
import { isObject } from "../../../lib/util.ts";
import { assetJson, packOf } from "../../packs.ts";
import { list, read } from "../../trip/store.ts";
import {
  type McpCtx,
  type Tool,
  BASE_VERSION,
  MAX_CHARS,
  answer,
  answerWithTripData,
  baseVersionOf,
  clampNumber,
  describeWrite,
  errorAnswer,
  firstThatFit,
  settings,
  travellers,
  writeAndTell,
  writeAnswer,
} from "../common.ts";
import { instructions } from "../instructions.ts";

/** Every English text of the app (the build writes the list), or [] when it can't be read now. */
async function uiTexts(ctx: McpCtx) {
  const texts = await assetJson(ctx.env, "/i18n-keys.json");
  return Array.isArray(texts) ? texts : [];
}

/* ---------- the brief ---------- */
/** What is wrong with what update_trip_brief was sent, or null. */
function wrongBrief({ text: whole, append, tr }: any) {
  const isText = (value: string) => typeof value === "string" && !!value.trim();
  if (whole !== undefined && !isText(whole)) return "text can't be empty";
  if (append !== undefined && !isText(append)) return "append can't be empty";
  if (whole !== undefined && append !== undefined) return "send text or append, not both";
  return whole === undefined && append === undefined && !tr ? "send append, text and/or tr" : null;
}
/** A text with one more line at its end. */
const withLine = (text: unknown, line: string) => (text ? `${String(text).trimEnd()}\n${line}` : line);
/** What becomes of one language of the brief when a part is added: {change: the language's part of tr, isEnglish?}, or
 *  {isNew}: nothing can be added there.
 *  @param before the brief now @param part in English @param sent what tr has for
 *    this language: the part's translation, or undefined */
function appendedIn(
  before: any,
  lang: string,
  part: string,
  sent: any,
): { change?: any; isEnglish?: true; isNew?: true } {
  const old = before.tr?.[lang]?.text;
  // only a translation that is there can go on; a language without one would get the added part alone
  if (sent !== undefined && before.text && !old) return { isNew: true };
  // nobody translated the part: it goes in in English, because one more line must not cost the whole translation
  const isUntranslated = sent === undefined || (isObject(sent) && sent.text === undefined);
  if (old && isUntranslated) return { change: { text: withLine(old, part) }, isEnglish: true };
  return { change: typeof sent?.text === "string" ? { ...sent, text: withLine(old, sent.text) } : sent };
}
/** The change that adds a part to the brief and to its translations, with notes for the assistant.
 *  @param before the brief now @param tr the part's translations, as they were sent */
function appended(before: any, part: string, tr: any) {
  const text = withLine(before.text, part);
  if (tr && !isObject(tr)) return { body: { tr, text }, notes: [] }; // the store says what is wrong with it
  const translated = Object.entries(isObject(before.tr) ? before.tr : {}).filter(([, value]) => (value as any)?.text);
  const langs = [...new Set([...Object.keys(tr || {}), ...translated.map(([lang]) => lang)])];
  const all = langs.map((lang) => ({ lang, ...appendedIn(before, lang, part, tr?.[lang]) }));
  const isNew = all.filter((one) => one.isNew).map(({ lang }) => lang);
  const inEnglish = all.filter((one) => one.isEnglish).map(({ lang }) => lang);
  const changes = Object.fromEntries(all.filter((one) => !one.isNew).map(({ lang, change }) => [lang, change]));
  return {
    body: { text, ...(langs.length ? { tr: changes } : {}) },
    notes: [
      isNew.length &&
        `Not added in ${isNew.join(", ")}: the brief has no translation there yet. Send the whole text in tr.`,
      inEnglish.length &&
        `The added part is in English in ${inEnglish.join(", ")}: translate it there (get_trip_brief {lang}, then send that language's whole text in tr, without text or append).`,
    ].filter((note) => typeof note === "string"),
  };
}

/* ---------- the app's texts ---------- */
/** A language's texts with those that were sent: "" takes one away. skipped: those that can't be a text of the app. */
function withTexts(now: Record<string, string> | undefined, sent: Record<string, unknown>) {
  const strings: Record<string, string> = { ...now };
  const skipped = [];
  let set = 0;
  let removed = 0;
  for (const [english, value] of Object.entries(sent)) {
    const isTooLong = english.length > UI_TEXT.english || (value as any)?.length > UI_TEXT.translation;
    if (isTooLong || typeof value !== "string") skipped.push(english.slice(0, 80));
    else if (value === "") {
      if (!Object.hasOwn(strings, english)) continue;
      delete strings[english];
      removed++;
    } else if (strings[english] !== value) {
      strings[english] = value;
      set++;
    }
  }
  return { strings, set, removed, skipped };
}

export const trip: Record<string, Tool> = {
  get_instructions: {
    kind: { title: "How this trip works", reads: true },
    description:
      "How this trip map works: data schema for places and the protocol for adding places. Call this first in a session before writing.",
    inputSchema: { type: "object", properties: {} },
    run(_args, ctx) {
      const langs = list(ctx.db, "i18n").map(({ id, data }) => ({ code: id, name: String(data.name || id) }));
      return answer(
        instructions({
          config: settings(ctx.db),
          people: travellers(ctx.db),
          base: new URL(ctx.url).origin,
          me: ctx.actor.name,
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
    run(args, { db }) {
      const doc = read(db, "trip", "brief");
      const brief = (doc?.data || {}) as any;
      const lang = args.lang && args.lang !== "en" ? String(args.lang) : null;
      const all = String((lang ? brief.tr?.[lang]?.text : brief.text) || "");
      const from = clampNumber(args.offset, 0, all.length, 0);
      const part = all.slice(from, from + MAX_CHARS).replace(/[\ud800-\udbff]$/, ""); // never half of an emoji
      const end = from + part.length;
      const which = `Version ${doc?.version ?? 0} of the brief${lang ? `, in ${lang}` : ""}`;
      const goesOn = ` It goes on: call again with offset ${end}. Don't replace the text before you have read all of it.`;
      return answerWithTripData(
        part || "(empty)",
        `${which}: characters ${from} to ${end} of ${all.length}.${end < all.length ? goesOn : ""}`,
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
    run(args, ctx) {
      const wrong = wrongBrief(args);
      if (wrong) return errorAnswer(wrong);
      const before = (read(ctx.db, "trip", "brief")?.data || {}) as any;
      const { text: whole, append, tr } = args;
      const { body, notes } =
        append === undefined
          ? { body: { ...(whole !== undefined ? { text: whole } : {}), ...(tr ? { tr } : {}) }, notes: [] }
          : appended(before, append, tr);
      const written = writeAndTell(ctx, { col: "trip", id: "brief", mode: "patch", body, ...baseVersionOf(args) });
      return writeAnswer(ctx, "brief", written, { before, notes });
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
    run(args, { db }) {
      const doc = read(db, "trip", "config");
      const version = `Version ${doc?.version ?? 0} of the settings: send it as base_version when you change them.`;
      const all = Object.entries(doc?.data || {}).filter(
        ([key]) => !Array.isArray(args.keys) || args.keys.includes(key),
      );
      const size = (value: unknown) => JSON.stringify(value).length;
      const [key, value] = all.length === 1 ? all[0] : [];
      const items = value && typeof value === "object" ? Object.entries(value) : [];
      if (items.length && (args.from || size(value) > MAX_CHARS)) {
        // one long setting, some of its items at a time
        const from = clampNumber(args.from, 0, items.length, 0);
        const part = firstThatFit(items.slice(from), Infinity);
        const end = from + part.length;
        const goesOn = end < items.length ? ` For more, call this again with from: ${end}.` : "";
        return answerWithTripData(
          { [String(key)]: Array.isArray(value) ? part.map(([, item]) => item) : Object.fromEntries(part) },
          `Items ${from} to ${end} of ${items.length} of ${key}.${goesOn} It is replaced as a whole: put all the parts together before you send it back.`,
          version,
        );
      }
      // the short ones first, so that one long list doesn't push out the rest
      const shortFirst = [...all].sort((a, b) => size(a) - size(b));
      const fitting = new Set(firstThatFit(shortFirst, Infinity).map(([name]) => name));
      const left = all.map(([name]) => name).filter((name) => !fitting.has(name));
      return answerWithTripData(
        Object.fromEntries(all.filter(([name]) => fitting.has(name))),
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
    run(args, ctx) {
      const { name, tr, base_version, ...body } = args; // (not settings)
      if (!Object.keys(body).length) return errorAnswer("send one or more settings (see get_trip_config)");
      const wrong = checkTripConfig(body);
      if (wrong) return errorAnswer(wrong);
      const written = writeAndTell(ctx, { col: "trip", id: "config", mode: "patch", body, ...baseVersionOf(args) });
      const area = "offline" in body ? (written as any).data?.offline?.bounds : null;
      if ("error" in written || !area) return writeAnswer(ctx, "config", written);
      const tiles = countTiles(area); // what the offline area costs each phone that saves it
      const note = `the offline area needs ${tiles} map tiles; a phone saves at most ${OFFLINE.maxTiles}: make it smaller`;
      return writeAnswer(ctx, "config", written, {
        more: { offlineTiles: tiles, ...(tiles > OFFLINE.maxTiles ? { note } : {}) },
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
    run(args, ctx) {
      const body = TEMPLATES.includes(args.name) ? presetConfig(args.name) : null;
      if (!body) return errorAnswer(`name: one of ${TEMPLATES.join(", ")}`);
      const written = writeAndTell(ctx, { col: "trip", id: "config", mode: "patch", body, ...baseVersionOf(args) });
      if ("error" in written) return writeAnswer(ctx, "config", written);
      const categories = Object.keys(tripCategories(written.data));
      const { changes, ...what } = describeWrite(ctx, "config", written);
      const lost = list(ctx.db, "places").filter(
        ({ data }) => data.cat !== "trip" && !categories.includes(String(data.cat)),
      ).length;
      return answer({ ...what, template: args.name, categories, ...(lost ? { placesWithoutCategory: lost } : {}) });
    },
  },
  list_languages: {
    kind: { title: "List languages", reads: true },
    description:
      "The languages this trip's app offers (English is built in), with how much of the app's text each has translated (by the trip, or ready-made with the app).",
    inputSchema: { type: "object", properties: {} },
    async run(_args, ctx) {
      const texts = await uiTexts(ctx);
      const langs = await Promise.all(
        list(ctx.db, "i18n").map(async ({ id, data }) => {
          const ready: Record<string, string> = await packOf(ctx.env, id);
          return {
            code: id,
            name: data.name,
            translated: texts.filter((english) => (data as any).strings?.[english] || ready[english]).length,
            of: texts.length,
          };
        }),
      );
      return answerWithTripData({ languages: [{ code: "en", name: "English", builtIn: true }, ...langs] });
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
    async run({ lang, missing, cursor }, ctx) {
      if (!isLangCode(lang)) return errorAnswer("lang must be a language code, e.g. de or pt-BR");
      if (lang === "en") return errorAnswer("English is the app's own language: nothing to translate");
      const texts = missing ? await uiTexts(ctx) : [];
      const ready: Record<string, string> = missing ? await packOf(ctx.env, lang) : {};
      const doc = (read(ctx.db, "i18n", lang)?.data || {}) as any;
      const strings = doc.strings || {};
      const isMissing = (english: string) => !strings[english] && !ready[english];
      const all = (missing ? texts.filter(isMissing) : Object.keys(strings)).sort();
      const rest = cursor ? all.filter((english) => english > String(cursor)) : all;
      const rows = rest.map((english) => (missing ? [english] : [english, strings[english]]));
      const shown = firstThatFit(rows, Infinity);
      const more = shown.length < rest.length;
      return answerWithTripData(
        {
          lang,
          ...(missing ? {} : { name: doc.name }),
          count: all.length,
          ...(missing ? { missing: shown.map(([english]) => english) } : { strings: Object.fromEntries(shown) }),
          ...(more ? { next: shown[shown.length - 1][0] } : {}),
        },
        more &&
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
    run({ lang, name: sentName, strings: sent }, ctx) {
      if (!isLangCode(lang) || lang === "en")
        return errorAnswer("lang must be a language code other than en, e.g. de or pt-BR");
      if (sent !== undefined && !isObject(sent)) return errorAnswer("strings: an object {English text: translation}");
      const doc = read(ctx.db, "i18n", lang)?.data as any;
      const name = (typeof sentName === "string" ? sentName.trim().slice(0, 40) : "") || doc?.name;
      if (!name) return errorAnswer("a new language needs its name (in that language)");
      const { strings, set, removed, skipped } = withTexts(doc?.strings, sent || {});
      const written = writeAndTell(ctx, { col: "i18n", id: lang, mode: "set", body: { name, strings } });
      if ("error" in written) return writeAnswer(ctx, lang, written);
      return answer({
        ok: true,
        action: written.action,
        lang,
        version: written.version,
        translated: Object.keys(strings).length,
        set,
        removed,
        ...(skipped.length ? { skipped: skipped.slice(0, 20) } : {}),
      });
    },
  },
};
