// From the documents in memory to the screens: publish() lays the waiting edits over what the server has said and puts the
// result into the store (store.ts). Structurally shared: a place that didn't change keeps its object, so nothing that
// shows it renders again.
import { noteBooking } from "../../../lib/booking.ts";
import { applyPatch, type Patch } from "../../../lib/merge.ts";
import { parseCommentId } from "../../../lib/schema.ts";
import { dictChanged, dictSource, EN, isLang, lang, markPage, type LangInfo } from "../i18n";
import {
  CATS,
  HOME,
  homeOf,
  isGroup,
  isStay,
  setCategories,
  setHome,
  SUBS,
  tripToday,
  type Place,
} from "../lib/places";
import { planDays } from "../lib/days";
import { mayEdit } from "../lib/roster";
import { when } from "../ui/home/when";
import { readCfg, setTrip, TRIP, type TripCfg } from "../lib/trip";
import type { Data } from "./copy";
import { HERE, remember } from "./here";
import { docOf, memory, same } from "./memory";
import type { Op } from "./outbox";
import { useApp, type Comment, type Meet, type Member } from "./store";

/* ---------- the dictionary: the trip's own translations of the interface ---------- */
/** The interface's texts in a language, if the trip has its own. */
const stringsIn = (code: string) => docOf("i18n", code)?.data?.strings;
dictSource((code) => {
  const strings = stringsIn(code);
  return strings && typeof strings === "object" ? (strings as Record<string, string>) : null;
});

const NONE: Record<string, string> = {};
let lastStrings: unknown = null; // the dictionary the screens show now
/** Tell the interface when the dictionary of its language has changed. */
function publishDictionary() {
  // (a trip without this language, or not any more: what this phone kept of it goes)
  const gone = lang() !== "en" && memory.docs.size > 0 && !docOf("i18n", lang())?.data;
  const strings = lang() === "en" ? null : gone ? NONE : (stringsIn(lang()) as Record<string, string> | undefined);
  if (!strings || strings === lastStrings) return;
  lastStrings = strings;
  dictChanged(strings);
}
/** The language was changed: everything again, with its dictionary. */
export function publishInNewLanguage() {
  lastStrings = null;
  publish();
}

/* ---------- publish, step by step ---------- */
/** What the documents say, sorted by what it is. */
type Found = {
  places: Map<string, Place>;
  brief: Data | null;
  settings: Data | null;
  langs: LangInfo[];
  meets: Meet[];
  /** Ids of marks: "<place>.<person>". */
  wants: Set<string>;
  /** By their ids. */
  comments: Map<string, Comment>;
};

/** A "meet here" pin as the screens know it. null: it has no position or no end. */
function meetOf(id: string, data: Data): Meet | null {
  const { lat, lng, until, note } = data;
  if (typeof lat !== "number" || typeof lng !== "number" || typeof until !== "number") return null;
  return {
    id,
    by: String(data.by || ""),
    lat,
    lng,
    note: typeof note === "string" ? note : undefined,
    at: Number(data.at) || 0,
    until,
  };
}

const said = new WeakMap<Data, Comment>(); // so that a comment that didn't change keeps its object
/** A comment as the screens know it. null: it says nothing. */
function commentOf(id: string, data: Data): Comment | null {
  const known = said.get(data);
  if (known) return known;
  const of = parseCommentId(id);
  if (!of || typeof data.text !== "string") return null;
  const comment = { id, place: of.placeId, by: of.personId, text: data.text, at: Number(data.at) || 0 };
  said.set(data, comment);
  return comment;
}

/** Sort the trip's documents by what the screens need of them. members: who is on the trip now. */
function readDocs(members: Set<string>): Found {
  const found: Found = {
    places: new Map(),
    brief: null,
    settings: null,
    langs: [EN],
    meets: [],
    wants: new Set(),
    comments: new Map(),
  };
  for (const { col, id, deleted, data } of memory.docs.values()) {
    if (deleted || !data) continue;
    if (col === "places") found.places.set(id, data as Place);
    else if (col === "marks") {
      if (data.want) found.wants.add(id);
    } else if (col === "comments") {
      const said = commentOf(id, data);
      if (said) found.comments.set(id, said);
    } else if (col === "meet") {
      // The pin of someone who left doesn't count. (Without a roster nobody is known yet.)
      const pin = members.size && !members.has(id) ? null : meetOf(id, data);
      if (pin) found.meets.push(pin);
    } else if (col === "i18n") {
      if (isLang(id) && id !== "en")
        found.langs.push({ code: id, name: typeof data.name === "string" ? data.name : id });
    } else if (col === "trip" && id === "brief") found.brief = data;
    else if (col === "trip" && id === "config") found.settings = data;
  }
  return found;
}

/** Pending local edits are shown on top of server data until they are confirmed. */
function applyWaitingEdits(found: Found) {
  for (const op of memory.waiting) {
    if (op.col === "places") applyToPlaces(op, found.places);
    else if (op.col === "marks") {
      if (op.kind === "delete") found.wants.delete(op.id);
      else found.wants.add(op.id);
    } else if (op.col === "comments") {
      const said = op.kind !== "delete" && commentOf(op.id, op.body || {});
      if (said) found.comments.set(op.id, said);
      else found.comments.delete(op.id);
    } else if (op.col === "trip" && op.id === "brief" && op.body)
      found.brief = applyPatch(found.brief || {}, op.body as Patch);
  }
}
/** Lay an unsent edit over the places, so that it shows before the server has it. */
function applyToPlaces(op: Op, places: Map<string, Place>) {
  if (op.kind === "delete") places.delete(op.id);
  else if (op.kind !== "patch") places.set(op.id, op.body as Place);
  else {
    const place = places.get(op.id);
    if (!place) return;
    const next = { ...applyPatch(place, op.body as Patch) };
    noteBooking(place, op.body!, next); // (as the server will)
    places.set(op.id, next);
  }
}

/** The lists by place, with the ones on screen put back where nothing changed, all of them if they can be: then nothing that
 *  shows them is drawn again. */
function keepLists<T>(all: Map<string, T[]>, shown: Map<string, T[]>): Map<string, T[]> {
  let changed = all.size !== shown.size;
  for (const [place, list] of all) {
    const old = shown.get(place);
    if (old?.length === list.length && old.every((one, i) => one === list[i])) all.set(place, old);
    else changed = true;
  }
  return changed ? all : shown;
}
/** Adds one to the list of its place. */
function addTo<T>(all: Map<string, T[]>, place: string, one: T) {
  const list = all.get(place);
  if (list) list.push(one);
  else all.set(place, [one]);
}

/** Who wants to go where: place id → person ids. Marks of a place or person that is gone don't count. */
function marksByPlace({ wants, places }: Found, members: Set<string>) {
  const marks = new Map<string, string[]>();
  for (const id of wants) {
    const dot = id.lastIndexOf(".");
    const place = id.slice(0, dot);
    const person = id.slice(dot + 1);
    if (places.has(place) && members.has(person)) addTo(marks, place, person);
  }
  for (const people of marks.values()) people.sort();
  return keepLists(marks, useApp.getState().marks);
}

/** What is said about each place that is there, the oldest first. (Someone who left the trip said it all the same.) */
function commentsByPlace({ comments, places }: Found) {
  const all = new Map<string, Comment[]>();
  for (const one of comments.values()) if (places.has(one.place)) addTo(all, one.place, one);
  for (const list of all.values()) list.sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
  return keepLists(all, useApp.getState().comments);
}

/** Puts the object that is on screen back for every place that is still the same. Answers whether anything is new. */
function keepUnchanged(places: Map<string, Place>, shown: Map<string, Place>): boolean {
  let changed = places.size !== shown.size;
  for (const [id, place] of places) {
    const old = shown.get(id);
    if (old && same(old, place)) places.set(id, old);
    else changed = true;
  }
  return changed;
}

/** Trip settings: only replaced (and the map told) when they really change. */
function publishSettings(settings: Data | null, shown: TripCfg) {
  const trip = readCfg(settings);
  if (same(trip, shown)) {
    return {};
  }
  setTrip(trip);
  setCategories(trip);
  remember(HERE.id, HERE.slug, trip.title); // the trip's name in this phone's list of trips
  document
    .querySelector('meta[name="apple-mobile-web-app-title"]')
    ?.setAttribute("content", (trip.city || trip.title).slice(0, 12));
  if (!HOME.id) {
    HOME.lat = trip.center.lat;
    HOME.lng = trip.center.lng;
  }
  return { trip, ...leaveGoneCategory() };
}
/** The open category, or its sub-category, may be gone with the new settings: back to all places, or to the whole category. */
function leaveGoneCategory() {
  const { cat, sub } = useApp.getState();
  if (!isGroup(cat) && !Object.hasOwn(CATS, cat)) return { cat: "all", sub: "" };
  if (sub && !SUBS[cat]?.some(([key]) => key === sub)) return { sub: "" };
  return {};
}

/** The open day may have lost its last plan, or be no longer today: back to all days, not to an empty list. */
function leaveGoneDay(places: Map<string, Place>, today: string) {
  const { filters, role } = useApp.getState();
  if (!filters.day || planDays(places.values(), TRIP, today, mayEdit(role)).includes(filters.day)) return {};
  return { filters: { ...filters, day: "" } };
}

let followed = ""; // the day that was opened by itself, or ""
/** The day that the list opens on by itself: today, while the trip is under way and something is planned. Else "", all days. */
const dayToOpen = (places: Map<string, Place>, today: string) =>
  when(TRIP, today).kind === "now" && [...places.values()].some((p) => !isStay(p) && p.day === today) ? today : "";
/** The trip has just been opened: what comes today is what one looks for on the way. A link asks for something else. */
function openOnToday(places: Map<string, Place>, today: string) {
  const { filters } = useApp.getState();
  if (filters.day || location.hash) return {};
  followed = dayToOpen(places, today);
  return followed ? { filters: { ...filters, day: followed } } : {};
}
/** The person is back in the app, and the day that was opened by itself is over: on to the new one. Another day that they have
 *  chosen stays, and so does the open one while they are looking at it. */
export function followToday() {
  const { filters, places, today, loaded, view, searching } = useApp.getState();
  if (!loaded || !followed || followed === today) return;
  const wasOpen = filters.day === followed;
  if (wasOpen && (view !== "list" || searching)) return; // (not under something that is open; the next time then)
  followed = dayToOpen(places, today);
  if (wasOpen) useApp.setState((s) => ({ filters: { ...s.filters, day: followed }, fitTick: s.fitTick + 1 }));
}

let homeAt: { lat?: number | null; lng?: number | null } = {}; // where the home was when it was last set
/** The viewer's stay of today, from which distances are measured. Answers what changes in the store. */
function publishHome(places: Map<string, Place>, today: string) {
  const shown = useApp.getState();
  const homeId = homeOf(places, shown.meId, today);
  const home = homeId ? places.get(homeId) : undefined;
  const moved = homeId !== shown.homeId || (home && (home.lat !== homeAt.lat || home.lng !== homeAt.lng));
  if (!moved) return {};
  setHome(home, homeId);
  homeAt = { lat: home?.lat, lng: home?.lng };
  return { homeId };
}

let published = 0; // when, for publishLive()
/** Everything in memory, to the screens. */
export function publish() {
  if (memory.over) return;
  published = performance.now();
  const shown = useApp.getState();
  const members = new Set(shown.roster.map((p: Member) => p.id));
  const found = readDocs(members);
  applyWaitingEdits(found);
  const { brief, langs, meets } = found;
  const marks = marksByPlace(found, members);
  const comments = commentsByPlace(found);
  const placesChanged = keepUnchanged(found.places, shown.places);
  const places = placesChanged ? found.places : shown.places;

  const homeBefore = JSON.stringify(HOME);
  const settings = publishSettings(found.settings, shown.trip);
  const today = tripToday(); // before the home: which day it is, is by the trip's clock
  const home = publishHome(places, today);
  publishDictionary();
  const distancesChanged = JSON.stringify(HOME) !== homeBefore;
  const langsChanged = !same(shown.langs, langs);
  useApp.setState({
    ...(placesChanged ? { places } : {}),
    ...(!placesChanged && distancesChanged ? { places: new Map(places) } : {}), // the same ones: re-render the list
    ...home,
    ...(same(shown.brief, brief) ? {} : { brief: brief as { text?: string } | null }),
    ...settings,
    ...(shown.loaded ? leaveGoneDay(places, today) : openOnToday(places, today)),
    today,
    ...(langsChanged ? { langs } : {}),
    ...(same(shown.meets, meets) ? {} : { meets }),
    ...(shown.marks === marks ? {} : { marks }),
    ...(shown.comments === comments ? {} : { comments }),
    pending: memory.waiting.length,
  });
  if (langsChanged) markPage();
}

let nextFrame = 0;
/** Calls publish() with the next frame: once, however many changes come before it. */
export function publishSoon() {
  if (nextFrame || !memory.copyRead) return;
  nextFrame = requestAnimationFrame(() => {
    nextFrame = 0;
    publish();
  });
}

/** The least time between two drawings of what others change. In a large group a change can come every tenth of a second,
 *  and a slow phone needs as long to draw one. */
const LIVE_MS = 250;
let waiting = 0;
/** The same for a change that somebody else made: at once, but not more often than LIVE_MS. (What the person does here never
 *  waits: publish() or publishSoon().) */
export function publishLive() {
  if (waiting) return;
  const wait = published + LIVE_MS - performance.now();
  if (wait <= 0) {
    publishSoon();
    return;
  }
  waiting = window.setTimeout(() => {
    waiting = 0;
    publishSoon();
  }, wait);
}
