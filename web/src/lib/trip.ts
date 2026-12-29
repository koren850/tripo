// Trip settings: everything that makes this map about one particular trip lives in the database (doc trip/config),
// so the same code serves any trip. An assistant edits it with the connector (update_trip_config), an owner
// in Settings. The server checks every change (checkTripConfig in lib/shared.ts).
import { lang } from "../i18n";
import { BRAND } from "../../../lib/brand.ts";
import { isLangCode } from "../../../lib/shared.ts";

/** An area: [[south, west], [north, east]]. */
export type Bounds = [[number, number], [number, number]];
/** The settings as the app uses them. readCfg makes them from trip/config. */
export type TripCfg = {
  title: string; // app title, e.g. "Lisbon trip"
  city: string; // where the trip is, e.g. "Lisbon"
  center: { lat: number; lng: number };
  bounds: Bounds; // how far the map can pan; also "you are here" only shows inside
  offline?: { bounds: Bounds }; // the area of the map that can be saved on the phone
  start?: string; // the first day, YYYY-MM-DD
  end?: string; // the last one
  local?: Record<string, { title?: string; city?: string }>; // title/city per language, e.g. { pt: { city: "Lisboa" } }
  tz?: string; // the trip's time zone, e.g. "Europe/Lisbon": which day it is, what is open now, and the times shown
  travel?: "walk" | "drive" | "hike"; // distances as walking times (default), driving times, or just the distance
  units?: "km" | "mi";
  categories?: unknown; // the trip's own (lib/shared.ts tripCategories)
  filters?: unknown; // the trip's own quick filters (lib/shared.ts tripFilters)
  base?: "none"; // only the trip's own categories (a template or the Admin editor), not the built-in ones
  quick?: string[]; // which built-in quick filters to show
  ideas?: [string, string][]; // search ideas [emoji, word]
  fields?: unknown; // the trip's own place fields (lib/shared.ts tripFields)
  mapStyle?: "topo"; // paths and peaks stand out (no contour lines); without it, the street map
};
/** A trip with no settings yet: the whole world. */
export const DEFAULT_CFG: TripCfg = {
  title: BRAND.name,
  city: "",
  center: { lat: 20, lng: 0 },
  bounds: [
    [-85, -180],
    [85, 180],
  ],
};

/* ---------- reading the settings: bad or missing ones fall back to the defaults ---------- */
type Json = Record<string, any>;
const isObject = (v: unknown): v is Json => !!v && typeof v === "object";
const isNumber = (v: unknown) => typeof v === "number" && isFinite(v);
const text = (v: unknown) => (typeof v === "string" ? v : undefined);
/** One of these words, else nothing. */
const oneOf = <T extends string>(v: unknown, ...allowed: T[]) => allowed.find((word) => word === v);
const list = (v: unknown): unknown[] | undefined => (Array.isArray(v) ? v : undefined);
/** A title or the name of a place: at most so many characters. */
const NAME = 60;

const isBounds = (b: any): b is Bounds =>
  Array.isArray(b) &&
  b.length === 2 &&
  b.every((corner: any) => Array.isArray(corner) && corner.length === 2 && corner.every(isNumber)) &&
  b[0][0] < b[1][0] &&
  b[0][1] < b[1][1];
/** Whether this browser knows the time zone: an unknown one would make every date throw. */
const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
const isIdea = (v: unknown): v is [string, string] =>
  Array.isArray(v) && v.length === 2 && v.every((word) => typeof word === "string");

/** The middle that is set, else that of the area. */
function centerOf({ center, bounds }: Json): TripCfg["center"] {
  if (center && isNumber(center.lat) && isNumber(center.lng)) return { lat: center.lat, lng: center.lng };
  if (!isBounds(bounds)) return DEFAULT_CFG.center;
  const [[south, west], [north, east]] = bounds;
  return { lat: (south + north) / 2, lng: (west + east) / 2 };
}
function offlineOf(offline: any): TripCfg["offline"] {
  return offline && isBounds(offline.bounds) ? { bounds: offline.bounds } : undefined;
}
/** The title and the city in each language. */
function localOf(local: unknown): TripCfg["local"] {
  if (!isObject(local)) return undefined;
  const languages = Object.entries(local).filter(([code, names]) => isLangCode(code) && isObject(names));
  return Object.fromEntries(
    languages.map(([code, { title, city }]) => [
      code,
      { title: text(title)?.slice(0, NAME), city: text(city)?.slice(0, NAME) },
    ]),
  );
}

/** Validated config (bad or missing fields fall back to the defaults). */
export function readCfg(doc: unknown): TripCfg {
  const cfg: Json = isObject(doc) ? doc : {};
  const tz = text(cfg.tz);
  return {
    title: text(cfg.title)?.trim().slice(0, NAME) || DEFAULT_CFG.title,
    city: text(cfg.city)?.trim().slice(0, NAME) ?? "",
    center: centerOf(cfg),
    bounds: isBounds(cfg.bounds) ? cfg.bounds : DEFAULT_CFG.bounds,
    offline: offlineOf(cfg.offline),
    local: localOf(cfg.local),
    tz: tz !== undefined && isTimeZone(tz) ? tz : undefined,
    travel: oneOf(cfg.travel, "drive", "hike"),
    units: oneOf(cfg.units, "mi"),
    categories: isObject(cfg.categories) ? cfg.categories : undefined,
    filters: list(cfg.filters),
    fields: list(cfg.fields),
    mapStyle: oneOf(cfg.mapStyle, "topo"),
    base: oneOf(cfg.base, "none"),
    quick: list(cfg.quick)?.filter((key) => typeof key === "string"),
    ideas: list(cfg.ideas)?.filter(isIdea),
    start: text(cfg.start),
    end: text(cfg.end),
  };
}
/** `local` without the names that a new title or place has made wrong. null: nothing is left of it. */
export function localWithout(
  local: unknown,
  gone: { title?: boolean; city?: boolean },
): Record<string, Record<string, unknown>> | null {
  const left: [string, Record<string, unknown>][] = [];
  for (const [code, names] of Object.entries((local || {}) as Record<string, Record<string, unknown> | null>)) {
    const kept = Object.entries(names || {}).filter(([field]) => !gone[field as "title" | "city"]);
    if (kept.length) left.push([code, Object.fromEntries(kept)]);
  }
  return left.length ? Object.fromEntries(left) : null;
}

/* ---------- the trip that is open ---------- */
/** The current trip (module-level, like HOME: read by code that isn't a component). */
export const TRIP: TripCfg = { ...DEFAULT_CFG };
/** Change TRIP. The store must change after it, or no screen shows it. */
export const setTrip = (cfg: TripCfg) => Object.assign(TRIP, cfg);
/** Whether a point is inside the trip's area. */
export const inArea = (lat: number, lng: number, [[south, west], [north, east]]: Bounds = TRIP.bounds) =>
  lat > south && lat < north && lng > west && lng < east;
/** The trip's city in the person's language. */
export const tripCity = () => TRIP.local?.[lang()]?.city || TRIP.city;
let nameHere = "";
/** The name this phone knows the trip by, for as long as its settings are on their way (main.tsx). */
export const setNameHere = (name = "") => {
  nameHere = name;
};
/** The trip's name in the person's language. */
export const tripTitle = () =>
  TRIP.local?.[lang()]?.title || (TRIP.title === DEFAULT_CFG.title && nameHere) || TRIP.title;
