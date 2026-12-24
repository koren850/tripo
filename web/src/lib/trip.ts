// Trip settings: everything that makes this map about one particular trip lives in the database (doc trip/config),
// so the same code serves any trip. An assistant edits it with the connector (update_trip_config), an owner
// in Settings. The server checks every change (checkTripConfig in lib/shared.js).
import { lang } from "../i18n";
import { BRAND } from "../../../lib/brand.js";
import { isLangCode } from "../../../lib/shared.js";
const okTz = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
export type Bounds = [[number, number], [number, number]]; // [[south, west], [north, east]]
/** The settings as the app uses them. readCfg makes them from trip/config. */
export type TripCfg = {
  title: string; // app title, e.g. "Lisbon trip"
  city: string; // where the trip is, e.g. "Lisbon"
  center: { lat: number; lng: number };
  bounds: Bounds; // how far the map can pan; also "you are here" only shows inside
  offline?: { bounds: Bounds; minZoom: number; maxZoom: number }; // map tiles kept on the phone for offline use
  start?: string;
  end?: string; // YYYY-MM-DD
  local?: Record<string, { title?: string; city?: string }>; // title/city per language, e.g. { pt: { city: "Lisboa" } }
  tz?: string; // the trip's time zone, e.g. "Europe/Lisbon" (times in the activity log)
  travel?: "walk" | "drive" | "hike"; // distances as walking times (default), driving times, or just the distance
  units?: "km" | "mi";
  categories?: unknown;
  filters?: unknown; // the trip's own categories and quick filters (lib/shared.js tripCategories)
  base?: "none"; // only the trip's own categories (a template or the Admin editor), not the built-in ones
  quick?: string[]; // which built-in quick filters to show
  ideas?: [string, string][]; // search ideas [emoji, word]
  fields?: unknown; // the trip's own place fields (lib/shared.js tripFields)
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

/** `local` without the names that a new title or place has made wrong. null: nothing is left of it. */
export function localWithout(
  local: unknown,
  gone: { title?: boolean; city?: boolean },
): Record<string, Record<string, unknown>> | null {
  const left = Object.entries((local || {}) as Record<string, Record<string, unknown> | null>)
    .map(
      ([l, v]) =>
        [l, Object.fromEntries(Object.entries(v || {}).filter(([k]) => !gone[k as "title" | "city"]))] as const,
    )
    .filter(([, v]) => Object.keys(v).length);
  return left.length ? Object.fromEntries(left) : null;
}
/** Validated config (bad or missing fields fall back to the defaults). */
export function readCfg(d: unknown): TripCfg {
  const o = (d && typeof d === "object" ? d : {}) as Record<string, any>;
  const num = (v: unknown) => typeof v === "number" && isFinite(v);
  const okB = (b: any): b is Bounds =>
    Array.isArray(b) &&
    b.length === 2 &&
    b.every((p: any) => Array.isArray(p) && p.length === 2 && p.every(num)) &&
    b[0][0] < b[1][0] &&
    b[0][1] < b[1][1];
  const center =
    o.center && num(o.center.lat) && num(o.center.lng)
      ? { lat: o.center.lat, lng: o.center.lng }
      : okB(o.bounds)
        ? { lat: (o.bounds[0][0] + o.bounds[1][0]) / 2, lng: (o.bounds[0][1] + o.bounds[1][1]) / 2 }
        : DEFAULT_CFG.center;
  const off =
    o.offline && okB(o.offline.bounds)
      ? {
          bounds: o.offline.bounds,
          minZoom: Math.max(1, Math.min(18, Math.round(o.offline.minZoom ?? 12))),
          maxZoom: Math.max(1, Math.min(18, Math.round(o.offline.maxZoom ?? 16))),
        }
      : undefined;
  return {
    title: typeof o.title === "string" && o.title.trim() ? o.title.trim().slice(0, 60) : DEFAULT_CFG.title,
    city: typeof o.city === "string" ? o.city.trim().slice(0, 60) : "",
    center,
    bounds: okB(o.bounds) ? o.bounds : DEFAULT_CFG.bounds,
    offline: off,
    local:
      o.local && typeof o.local === "object"
        ? Object.fromEntries(
            Object.entries(o.local)
              .filter(([l, v]) => isLangCode(l) && v && typeof v === "object")
              .map(([l, v]: [string, any]) => [
                l,
                {
                  title: typeof v.title === "string" ? v.title.slice(0, 60) : undefined,
                  city: typeof v.city === "string" ? v.city.slice(0, 60) : undefined,
                },
              ]),
          )
        : undefined,
    tz: typeof o.tz === "string" && okTz(o.tz) ? o.tz : undefined,
    travel: o.travel === "drive" || o.travel === "hike" ? o.travel : undefined,
    units: o.units === "mi" ? "mi" : undefined,
    categories: o.categories && typeof o.categories === "object" ? o.categories : undefined,
    filters: Array.isArray(o.filters) ? o.filters : undefined,
    fields: Array.isArray(o.fields) ? o.fields : undefined,
    mapStyle: o.mapStyle === "topo" ? "topo" : undefined,
    base: o.base === "none" ? "none" : undefined,
    quick: Array.isArray(o.quick) ? o.quick.filter((q: unknown) => typeof q === "string") : undefined,
    ideas: Array.isArray(o.ideas)
      ? o.ideas.filter((x: unknown) => Array.isArray(x) && x.length === 2 && x.every((y) => typeof y === "string"))
      : undefined,
    start: typeof o.start === "string" ? o.start : undefined,
    end: typeof o.end === "string" ? o.end : undefined,
  };
}
/** The current trip (module-level, like HOME: read by code that isn't a component). */
export const TRIP: TripCfg = { ...DEFAULT_CFG };
/** Change TRIP. The store must change after it, or no screen shows it. */
export const setTrip = (c: TripCfg) => Object.assign(TRIP, c);
/** Whether a point is inside the trip's area. */
export const inArea = (lat: number, lng: number, b: Bounds = TRIP.bounds) =>
  lat > b[0][0] && lat < b[1][0] && lng > b[0][1] && lng < b[1][1];
/** The trip's city and title in the reader's language. */
export const tripCity = () => TRIP.local?.[lang()]?.city || TRIP.city;
/** The trip's name in the person's language. */
export const tripTitle = () => TRIP.local?.[lang()]?.title || TRIP.title;
