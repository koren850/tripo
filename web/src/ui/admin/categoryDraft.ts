// What the category editor holds, without a screen: the draft made from the trip's settings, the settings made from the
// draft, and keys for what is added. The editor itself is ui/CategoryEditor.tsx.
import {
  BUILT_IN_QUICK,
  tripCategories,
  tripFields,
  type FieldRule,
  type Sub,
  type TripField,
} from "../../../../lib/shared.js";
import type { Place } from "../../lib/places";
import type { Data } from "./merge";

/** A category. about and tr (its translations) have no field in the editor and are saved as they were. */
export type Category = {
  key: string;
  name: string;
  icon: string;
  color: string;
  indoor: boolean;
  about?: string;
  subs: Sub[];
  tr?: Record<string, { name?: string; subs?: Record<string, string> } | undefined>;
};
/** A quick filter of the trip's own: a place matches by keyword, by sub-category or by a rule on one of its fields. */
export type Filter = {
  key: string;
  emoji: string;
  label: string;
  tags?: string[];
  subs?: string[];
  field?: FieldRule;
  tr?: Record<string, string>;
};
/** A search idea: its emoji and its word. */
export type Idea = [emoji: string, word: string];
/** Everything in the editor. quick: the built-in quick filters that are on. */
export type Draft = { cats: Category[]; filters: Filter[]; quick: string[]; ideas: Idea[]; fields: TripField[] };
/** Changes a copy of something in the draft. */
export type Edit<T> = (copy: T) => void;
/** What each section of the editor gets. change: edits a copy of the draft, which then takes its place. */
export type SectionProps = { draft: Draft; change: (edit: Edit<Draft>) => void };
/** As many as the server takes. */
export const MOST = { categories: 24, fields: 12, filters: 12, ideas: 16 };

/* What an edit does with a list of the draft. */
/** Add one at the end. */
export const addTo = <T>(list: T[], item: T) => {
  list.push(item);
};
/** Take out the one at this position. */
export const removeAt = (list: unknown[], i: number) => {
  list.splice(i, 1);
};
/** Move the one at this position one up (-1) or down (1). */
export const moveAt = <T>(list: T[], i: number, by: -1 | 1) => {
  [list[i], list[i + by]] = [list[i + by], list[i]];
};

/** The search ideas of a trip that has none of its own. */
const CITY_IDEAS: Idea[] = [
  ["☕", "coffee"],
  ["🌇", "view"],
  ["🍺", "beer"],
  ["🥟", "local food"],
  ["🌱", "vegetarian"],
  ["☔", "rainy day"],
  ["🆓", "free"],
  ["📸", "photo"],
];
/** Colours for categories without one, in turn. */
const COLORS = [
  "#2f5fd0",
  "#c2461f",
  "#0b7a69",
  "#c63c80",
  "#7a49c2",
  "#8f6208",
  "#237433",
  "#e03131",
  "#1c7ed6",
  "#7b5e3b",
];
const colorNo = (i: number) => COLORS[i % COLORS.length];

/** The first of `key`, `key_2`, `key_3`… that isn't taken. */
function freeKey(key: string, taken: Set<string>) {
  let free = key;
  for (let i = 2; taken.has(free); i++) free = `${key}_${i}`;
  return free;
}

/** The keys that places still use, also of what was removed here before. A new category or field must not get one of those, or it
 *  would show what was written for the old one. */
export type UsedKeys = { cats: string[]; subs: string[]; fields: string[]; options: Record<string, string[]> };
/** Collect them from the trip's places. */
export function usedKeys(places: Iterable<Place>): UsedKeys {
  const used: UsedKeys = { cats: [], subs: [], fields: [], options: {} };
  for (const place of places) {
    used.cats.push(place.cat);
    if (place.sub) used.subs.push(place.sub);
    for (const [key, value] of Object.entries(place.extra || {})) {
      used.fields.push(key);
      if (typeof value === "string") (used.options[key] ||= []).push(value);
    }
  }
  return used;
}

/** How many places each category of the draft has. Those of a category that is gone show under the first one (catOf in
 *  lib/places.ts), so they count there. Stays aren't counted. */
export function countPlaces(places: Iterable<Pick<Place, "cat">>, cats: Pick<Category, "key">[]) {
  const counts: Record<string, number> = Object.fromEntries(cats.map(({ key }) => [key, 0]));
  for (const { cat } of places) {
    const key = Object.hasOwn(counts, cat) ? cat : cats[0]?.key;
    if (key && cat !== "stay" && cat !== "trip") counts[key]++;
  }
  return counts;
}

/** A category to add at the end. */
export function newCategory(cats: Category[], used: UsedKeys, name: string): Category {
  const taken = new Set([...cats.map((c) => c.key), "stay", "all", "trip", ...used.cats]);
  return {
    key: freeKey(`cat${cats.length + 1}`, taken),
    name,
    icon: "star",
    color: colorNo(cats.length),
    indoor: false,
    subs: [],
  };
}
/** A sub-category to add. Its key is new among those of all categories. */
export function newSub(cats: Category[], used: UsedKeys): Sub {
  const taken = new Set([...cats.flatMap((c) => c.subs.map(([key]) => key)), ...used.subs]);
  return [freeKey(`sub${taken.size + 1}`, taken), ""];
}
/** A place field to add. */
export function newField(fields: TripField[], used: UsedKeys): TripField {
  const taken = new Set([...fields.map((f) => f.key), ...used.fields]);
  return { key: freeKey(`x${taken.size + 1}`, taken), label: "", type: "number" };
}
/** The options a field starts with when it becomes a choice. (A key has at least two characters: KEY in lib/trip-config.js.) */
export const firstOptions = (): [string, string][] => [
  ["o1", ""],
  ["o2", ""],
];
/** An option to add to a choice field. */
export function newOption(field: TripField, used: UsedKeys): [string, string] {
  const taken = new Set([...(field.options || []).map(([key]) => key), ...(used.options[field.key] || [])]);
  return [freeKey(`o${taken.size + 1}`, taken), ""];
}
/** A quick filter to add. */
export function newFilter(filters: Filter[]): Filter {
  const taken = new Set(filters.map((f) => f.key));
  return { key: freeKey(`f${taken.size + 1}`, taken), emoji: "⭐", label: "", tags: [] };
}

/** The draft for the trip's settings. "base: none" means that the settings hold all there is; without it the app's own
 *  filters and ideas count too. The category of stays can't be edited, so it is left out. */
export function fromConfig(raw: Data): Draft {
  const onlyOwn = raw.base === "none";
  const listOr = <T>(value: unknown, otherwise: T[]) => (Array.isArray(value) ? (value as T[]) : otherwise);
  const cats = Object.entries(tripCategories(raw))
    .filter(([key]) => key !== "stay")
    .map(([key, category], i) => ({
      key,
      name: category.name,
      icon: category.icon,
      color: category.color || colorNo(i),
      indoor: category.indoor,
      about: category.about,
      subs: category.subs.map((sub) => [...sub] as Sub),
      tr: category.tr,
    }));
  return {
    cats,
    filters: structuredClone(listOr<Filter>(raw.filters, [])),
    quick: listOr<string>(raw.quick, onlyOwn ? [] : [...BUILT_IN_QUICK]),
    ideas: structuredClone(listOr<Idea>(raw.ideas, onlyOwn ? [] : CITY_IDEAS)),
    fields: structuredClone(tripFields(raw)),
  };
}

/** Whether a rule can find anything in this field: a choice may have lost the option it names, or the field become one of
 *  another type. */
function canFind({ eq, min, max }: FieldRule, field?: Pick<TripField, "type" | "options">) {
  if (field?.type === "number") return min !== undefined || max !== undefined;
  if (field?.type === "yesno") return typeof eq === "boolean";
  if (field?.type === "choice") return !!field.options?.some(([key]) => key === eq);
  return !!field && !!eq;
}
/** Without the parts that are undefined, as the server will store it. */
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The categories as settings, in their order. raw: the settings now; its "stay" is kept, because the editor doesn't show it. */
function categoriesToSave(cats: Category[], raw: Data): Data {
  const out: Data = {};
  for (const { key, name, icon, color, indoor, subs, about, tr } of cats)
    out[key] = {
      name: name.trim() || key,
      icon,
      color,
      indoor,
      subs: subs.filter(([, label]) => label.trim()),
      ...(about ? { about } : {}),
      ...(tr ? { tr } : {}),
    };
  const stay = (raw.categories as Data | undefined)?.stay;
  if (stay) out.stay = stay;
  return out;
}
/** The fields that have a name, each only with what its type can have. A category that was removed goes from its list too:
 *  with nothing else in it the field is for all, as the editor shows it, and not for none. */
const fieldsToSave = (fields: TripField[], categories: Category[]) =>
  fields
    .filter((field) => field.label.trim())
    .map((field) => ({
      ...field,
      label: field.label.trim(),
      options: field.type === "choice" ? (field.options || []).filter(([, label]) => label.trim()) : undefined,
      unit: field.type === "number" ? field.unit : undefined,
      cats: field.cats?.filter((cat) => cat === "stay" || categories.some(({ key }) => key === cat)),
    }))
    .map((field) => (field.cats?.length ? field : { ...field, cats: undefined }));
/** The filters that have a name and can find something. fields: those that are saved with them. */
function filtersToSave(filters: Filter[], fields: Pick<TripField, "key" | "type" | "options">[]) {
  return filters
    .map((filter) => {
      const { field: rule } = filter;
      const useless =
        rule &&
        !canFind(
          rule,
          fields.find(({ key }) => key === rule.key),
        );
      return useless ? { ...filter, field: undefined } : filter;
    })
    .filter((filter) => filter.label.trim() && (filter.tags?.length || filter.subs?.length || filter.field));
}

/** The draft as settings, without rows that were left empty. raw: the settings it was made from. */
export function toConfig(draft: Draft, raw: Data): Data {
  const fields = fieldsToSave(draft.fields, draft.cats);
  return {
    base: "none",
    categories: categoriesToSave(draft.cats, raw),
    filters: plain(filtersToSave(draft.filters, fields)),
    quick: draft.quick,
    ideas: draft.ideas.filter(([emoji, word]) => emoji.trim() && word.trim()),
    fields: plain(fields),
  };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Only the settings that were changed in the draft: these are saved, and the history names no others. "base: none" goes
 *  along when the categories can't be said without it (one of the app's own was removed, or stands elsewhere). The app's own
 *  filters and ideas are then no longer there by themselves, so those that are shown are written down too. */
export function changedConfig(draft: Draft, raw: Data): Data {
  const now = toConfig(draft, raw);
  const was = toConfig(fromConfig(raw), raw);
  const out = Object.fromEntries(
    Object.entries(now).filter(([key, value]) => key !== "base" && !same(value, was[key])),
  );
  const needsBase =
    out.categories && raw.base !== "none" && !same(tripCategories({ ...raw, ...out }), tripCategories(now));
  return needsBase ? { ...out, base: now.base, quick: now.quick, ideas: now.ideas } : out;
}
