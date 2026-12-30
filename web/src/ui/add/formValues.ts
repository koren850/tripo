// What the place form holds, and what is saved from it, without a screen: the values a form starts with, reading a number
// or a link as it was typed, and the document of a new place or the patch of a changed one. Only what the person changed is
// sent, so an edit never overwrites what someone else changed meanwhile. The form itself is ui/PlaceForm.tsx.
import { applyPatch } from "../../../../lib/merge.ts";
import { PLACE_FIELDS } from "../../../../lib/schema.ts";
import type { TripField } from "../../../../lib/shared.ts";
import { useApp } from "../../data/store";
import { fieldIn, isOriginalIn, locale } from "../../i18n";
import {
  CATS,
  SUBS,
  catOf,
  fieldsFor,
  forWho,
  galleryOf,
  listChanges,
  tagsOf,
  typedTags,
  type Place,
} from "../../lib/places";

type Doc = Record<string, unknown>;
/** The longest `by` that the server takes (PLACE_FIELDS in lib/place-fields.ts). */
const BY_MAX = 40;

/** The texts of a place (all in TR_FIELDS). Editing them in another language than the place was written in saves a translation. */
const TEXTS = ["name", "about", "hours", "tips", "notes", "bookHow"] as const;

/** How long this text of a place may be. What an assistant or a file wrote can be as long, and a field with less room would
 *  let nobody correct a word in it. */
export const longest = (field: string) => PLACE_FIELDS[field].max;

/** The language a place was written in. */
export const languageOf = (place: Place) => place.srcLang || "en";

/** The trip's categories for places, without the stays. */
const placeCategories = () => Object.keys(CATS).filter((key) => key !== "stay");
/** The category that new places start in, or "" when nothing says which: then it has to be chosen. asked: the one the form
 *  was opened for ("": none), also a stay. open: that of the open list, never a stay. */
export function firstCategory(asked: string, open: string) {
  if (asked && Object.hasOwn(CATS, asked)) return asked;
  const all = placeCategories();
  if (all.includes(open)) return open;
  return all.length === 1 ? all[0] : ""; // (the only one there is)
}
/** The same for the places of a file, which all need one: else the trip's first. */
export const categoryForFile = (open: string) => firstCategory("", open) || placeCategories()[0] || "stay";

/** The place that the form for a new one starts from. asked, open: see firstCategory. day: the open day of the plan, which is
 *  the one it is for (a stay has no day). nights: the dates a stay starts with. */
export const blankPlace = (
  asked: string,
  open: string,
  name = "",
  day = "",
  nights: Pick<Place, "from" | "to"> = {},
): Place => ({
  cat: firstCategory(asked, open),
  name,
  ...(day && asked !== "stay" ? { day } : {}),
  ...(asked === "stay" ? nights : {}),
  address: "",
  about: "",
  tips: "",
  hours: "",
  notes: "",
  must: false,
  book: false,
  booked: false,
  done: false,
});

/** One of the trip's own fields as the form shows it: numbers as text with the person's decimal mark, yes/no and choices by
 *  key. */
function fieldAsTyped(value: unknown) {
  if (typeof value === "boolean") return value ? "yes" : "no";
  return typeof value === "number" ? String(value).replace(".", numberMarks().decimal) : String(value);
}

/** What the form shows for a place. id null: a new one. Drafts on people's phones hold this object (drafts.ts), so the
 *  names in it and their order stay as they are: f (the simple fields), ll (the position), imgs (the gallery). */
export const formValues = (place: Place, id: string | null, language: string) => ({
  f: {
    name: fieldIn(place, "name", language),
    cat: place.cat === "trip" ? "stay" : place.cat,
    address: place.address || "",
    about: fieldIn(place, "about", language),
    tags: tagsOf(place).join(", "),
    hours: fieldIn(place, "hours", language),
    tips: fieldIn(place, "tips", language),
    notes: fieldIn(place, "notes", language),
    bookHow: fieldIn(place, "bookHow", language),
    bookUrl: place.bookUrl || "",
    must: !!place.must,
    book: !!place.book,
    booked: !!place.booked,
    done: !!place.done,
    stayType: place.stayType || "apartment",
    from: place.from || "",
    to: place.to || "",
    sub: place.sub || (id ? "" : useApp.getState().sub),
    veg: place.veg || "",
    crowd: place.crowd || "",
    day: place.day || "",
    time: place.time || "",
    bookRef: place.bookRef || "",
  },
  guests: Array.isArray(place.guests) ? place.guests : ([] as string[]),
  forList: forWho(place),
  ll: place.lat != null && place.lng != null ? { lat: place.lat, lng: place.lng } : null,
  img: place.img || "",
  // The gallery: more photos besides the main one (what the place offers), up to MAX_GALLERY.
  imgs: galleryOf(place),
  // The trip's own fields, as typed: they are read when the form is saved.
  extra: Object.fromEntries(
    Object.entries(place.extra || {})
      .filter(([, value]) => value != null)
      .map(([key, value]) => [key, fieldAsTyped(value)]),
  ) as Record<string, string>,
  // Pages about it, by their addresses.
  links: (Array.isArray(place.links) ? place.links : []).map((link) => link?.url).filter(Boolean) as string[],
});
/** Everything the form holds. */
export type Values = ReturnType<typeof formValues>;
/** Its simple fields. */
export type Form = Values["f"];

/** Whether there is something to keep. The category of a new place comes from the open list: alone it is nothing. */
export function hasTyped(now: Values, opened: Values, id: string | null) {
  const content = (values: Values) => JSON.stringify(id ? values : { ...values, f: { ...values.f, cat: "", sub: "" } });
  return content(now) !== content(opened);
}

/** A booking link as it is saved: "example.com/table" gets its https://. null: it isn't a link. */
export function linkOf(typed: string) {
  const link = typed.trim();
  if (!link || /^https?:\/\//i.test(link)) return link;
  return /^[^\s/:@?#]+\.[^\s/:.@?#]{2,}(:\d+)?([/?#]\S*)?$/.test(link) ? `https://${link}` : null;
}

/** A link of a place, as it is saved. null: it isn't one. */
const pageOf = (typed: string) => {
  const link = linkOf(typed);
  return link === null || /\s/.test(link) ? null : link;
};

/** The person's marks in a number: between the thousands, and before the decimals. */
function numberMarks() {
  const parts = new Intl.NumberFormat(locale()).formatToParts(1234567.5);
  const mark = (type: string, usual: string) => parts.find((part) => part.type === type)?.value ?? usual;
  return { group: mark("group", ","), decimal: mark("decimal", ".") };
}
/** A number as it is typed, also with a comma, and with its thousands apart ("1,200") as the place's page shows it. NaN: it
 *  isn't one. */
export function numberOf(typed: string) {
  const { group, decimal } = numberMarks();
  const [whole, ...decimals] = typed.trim().replace(/\s/g, " ").split(decimal);
  const thousands = whole.split(group.replace(/\s/, " "));
  const isApart = /^-?[1-9]\d{0,2}$/.test(thousands[0]) && thousands.slice(1).every((part) => /^\d{3}$/.test(part));
  const plain = thousands.length > 1 && isApart ? [thousands.join(""), ...decimals].join(".") : typed.trim();
  const number = Number(plain.replace(",", "."));
  return Number.isFinite(number) ? number : NaN;
}

/** Empty, absent and false are all the same: null. */
const orNull = (value: unknown) => {
  const empty = value === undefined || value === null || value === "" || value === false;
  return empty || (Array.isArray(value) && !value.length) ? null : value;
};
/** Whether two values mean the same for a place. */
export const same = (a: unknown, b: unknown) => JSON.stringify(orNull(a)) === JSON.stringify(orNull(b));

/** What was typed newly and can't be saved: the key of one of the trip's own fields (not a number), or "bookurl" or
 *  "link-<n>" (not a link). What was stored like that before doesn't stand in the way. */
export function unreadable(now: Values, opened: Values): string | undefined {
  const isStay = now.f.cat === "stay";
  const badNumber = fieldsFor(now.f.cat).find(
    ({ key, type }) =>
      type === "number" && now.extra[key] !== opened.extra[key] && Number.isNaN(numberOf(now.extra[key] ?? "")),
  );
  if (badNumber) return badNumber.key;
  if (!isStay && now.f.bookUrl !== opened.f.bookUrl && linkOf(now.f.bookUrl) === null) return "bookurl";
  const badLink = now.links.findIndex((link) => !opened.links.includes(link) && pageOf(link) === null);
  return badLink < 0 ? undefined : `link-${badLink}`;
}

/** One of the trip's own fields as it is saved. null: nothing, or not a value it can have. */
function fieldToSave(field: TripField, typed: string) {
  if (!typed) return null;
  if (field.type === "number") {
    const number = numberOf(typed);
    return Number.isNaN(number) ? null : number;
  }
  if (field.type === "yesno") {
    if (typed === "yes") return true;
    return typed === "no" ? false : null;
  }
  if (field.type === "choice" && !field.options!.some(([key]) => key === typed)) return null;
  return typed.slice(0, 200);
}

/** What only a stay has, or only another place. */
const kindFields = (form: Form): Doc =>
  form.cat === "stay"
    ? {
        stayType: form.stayType,
        from: form.from || null,
        to: form.from && form.to && form.to >= form.from ? form.to : null,
      }
    : {
        sub: SUBS[form.cat]?.some(([key]) => key === form.sub) ? form.sub : null,
        veg: form.veg || null,
        crowd: form.crowd || null,
        day: form.day || null,
        time: form.time || null,
        bookRef: form.bookRef.trim() || null,
      };

/** What a set of form values stands for: to save, and (for the opened values) to compare with. In three parts: the texts,
 *  which may be a translation; `own`, the trip's own fields; and `body`, the rest. */
function toSave({ f: form, ll: position, img, extra }: Values, id: string | null) {
  const isStay = form.cat === "stay";
  const texts = Object.fromEntries(TEXTS.map((key) => [key, form[key].trim()])) as Record<string, string>;
  const body: Doc = {
    cat: id ? form.cat : catOf(form.cat), // (the settings may have changed while the form was open)
    address: form.address.trim(),
    must: isStay ? false : form.must,
    book: isStay ? false : form.book,
    booked: isStay ? false : form.booked,
    done: isStay ? false : form.done,
    bookUrl: linkOf(form.bookUrl) || "",
    lat: position?.lat ?? null,
    lng: position?.lng ?? null,
    img,
    ...kindFields(form),
  };
  const own: Doc = {};
  for (const field of fieldsFor(form.cat)) own[field.key] = fieldToSave(field, (extra[field.key] ?? "").trim());
  return { texts, body, own };
}

/** The lists, each [as stored, as wanted]. */
function listsOf(place: Place, opened: Values, now: Values) {
  const stored = tagsOf(place);
  const lists: Partial<Record<"tags" | "imgs" | "links" | "guests" | "for", [string[], string[]]>> = {
    tags: [stored, now.f.tags === opened.f.tags ? stored : typedTags(now.f.tags, stored)],
    imgs: [opened.imgs, now.imgs],
    links: [
      opened.links,
      [...new Set(now.links.map((link) => (opened.links.includes(link) ? link : pageOf(link))))].filter(
        (link) => !!link,
      ) as string[],
    ],
  };
  if (now.f.cat === "stay") lists.guests = [opened.guests, now.guests];
  else lists.for = [opened.forList, now.forList];
  return lists;
}

/** Links as a place holds them. */
const asLinks = (urls: string[]) => urls.map((url) => ({ url }));

/** The fields of `after` that differ from `before`. */
const changed = (before: Doc, after: Doc): Doc =>
  Object.fromEntries(Object.entries(after).filter(([key, value]) => !same(before[key], value)));

/** What the person changed in a place, as the patch to send ({}: nothing). It is compared with the form as it was opened, not
 *  with the stored place.
 *  start: the place when the edit began. stored: as it is now, if it is still there. language: that of the form's texts. */
export function buildPatch({
  id,
  start,
  stored,
  opened,
  now,
  language,
}: {
  id: string;
  start: Place;
  stored: Place | undefined;
  opened: Values;
  now: Values;
  language: string;
}): Doc {
  const before = toSave(opened, id);
  const after = toSave(now, id);
  const isOriginal = language === languageOf(start);
  const patch = isOriginal
    ? changed({ ...before.body, ...before.texts }, { ...after.body, ...after.texts })
    : changed(before.body, after.body);
  // A pin is one thing: half of it could be put together with half of a pin someone else set meanwhile.
  if ("lat" in patch || "lng" in patch) {
    patch.lat = after.body.lat;
    patch.lng = after.body.lng;
  }
  // These two can be stored in a form that toSave drops (a link without http, a check-out without a check-in), so
  // "before" looks empty. What was typed decides, or clearing such a value would save nothing.
  if (now.f.bookUrl !== opened.f.bookUrl) patch.bookUrl = after.body.bookUrl;
  if (now.f.to !== opened.f.to && "to" in after.body) patch.to = after.body.to;
  // The stored map link was for the old name or address: without one the app searches for the new ones (gmapsUrl).
  const renamed = isOriginal && after.texts.name !== before.texts.name;
  if (stored?.gmaps && (renamed || after.body.address !== before.body.address)) patch.gmaps = null;
  // Merged by the server per field, like the translations: only the ones changed here, null to remove one. (Here "no" is
  // not the same as nothing.)
  const own = Object.entries(after.own).filter(
    ([key, value]) => !same(before.own[key], value) || (value === false) !== (before.own[key] === false),
  );
  if (own.length) patch.extra = Object.fromEntries(own);
  if (!isOriginal) {
    // Editing in another language: save what changed as this language's translation; the original stays. One that was
    // first written in this language is changed itself, or whoever reads another language would not see it.
    const translated = TEXTS.filter((key) => after.texts[key] !== before.texts[key]);
    for (const key of translated) if (isOriginalIn(stored ?? start, key, language)) patch[key] = after.texts[key];
    if (translated.length)
      patch.tr = { [language]: Object.fromEntries(translated.map((key) => [key, after.texts[key]])) };
  }
  // The hours that the app reckons with say what the words said before: "Open now" and the week would contradict the new ones.
  if (stored?.open && "hours" in patch) patch.open = null;
  const lists = listChanges(listsOf(start, opened, now));
  const { links, ...added } = lists.$add ?? {};
  return Object.assign(patch, lists, links && { $add: { ...added, links: asLinks(links) } });
}

/** Who adds a place, as its page names them (ui/detail/parts.tsx). */
export const adder = (by: string | null) => (by && by.length <= BY_MAX ? by : "");

/** The document of a place that was deleted while its form was open, to add it again: as it last was, with what the person
 *  changed. */
export const buildAgain = (last: Place, patch: Doc, by: string | null): Doc => ({
  ...applyPatch(last, patch),
  order: Date.now(),
  by: adder(by),
});

/** The document of a new place, without what is empty. by: the id of the person who adds it. */
export function buildNewPlace({
  start,
  opened,
  now,
  language,
  by,
}: {
  start: Place;
  opened: Values;
  now: Values;
  language: string;
  by: string | null;
}): Doc {
  const { texts, body, own } = toSave(now, null);
  const isStay = now.f.cat === "stay";
  const filled = Object.fromEntries(Object.entries(own).filter(([, value]) => value != null));
  const lists = Object.entries(listsOf(start, opened, now)).map(([key, [, wanted]]) => [
    key,
    key === "links" ? asLinks(wanted) : wanted,
  ]);
  const all: Doc = {
    ...body,
    ...texts,
    ...Object.fromEntries(lists),
    ...(Object.keys(filled).length ? { extra: filled } : {}),
    ...(language !== "en" ? { srcLang: language } : {}),
    order: Date.now(),
    ...(isStay ? { status: "ok" } : {}),
    by: adder(by),
  };
  return Object.fromEntries(Object.entries(all).filter(([, value]) => orNull(value) !== null));
}
