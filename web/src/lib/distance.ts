// How far a place is, and in the trip's words (walking, driving, or just the distance). Distances start at the viewer's
// stay, or at the phone while it shows its location.
import { t, locale } from "../i18n";
import type { Place } from "./places";
import { DEFAULT_CFG, TRIP } from "./trip";

type Spot = { lat: number; lng: number };
/** The place has a real position (a bad value from an import must not break the map). */
export const hasPos = (p?: Place | null): p is Place & Spot => !!p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

/* ---------- where distances start ---------- */
/** The viewer's stay: distances are measured from here (sync sets it when places or the person change).
 *  Until a stay is known (or if it has no position): the trip centre. */
export const HOME = { lat: TRIP.center.lat, lng: TRIP.center.lng, id: null as string | null };
/** Whose stay distances start from: the place, or undefined for the trip's centre. Changes HOME, so set homeId in the
 *  store too. */
export const setHome = (p: Place | undefined, id: string | null) => {
  const at = hasPos(p) ? p : TRIP.center;
  HOME.lat = at.lat;
  HOME.lng = at.lng;
  HOME.id = hasPos(p) ? id : null;
};
/** Where the phone is, while it shows its location inside the trip area (lib/locate.ts): distances start there instead. */
export const PHONE: { at: Spot | null } = { at: null };
/** Whether there is a stay or a trip centre to start from. (A trip whose place was never set has neither, only the middle
 *  of the world.) */
export const hasStart = () => !!HOME.id || TRIP.center !== DEFAULT_CFG.center;
/** The point distances are measured from. */
export const origin = (): Spot => PHONE.at ?? HOME;

/* ---------- how far ---------- */
const EARTH = 6_371_000; // its radius in metres
/** Streets aren't straight: the way in a town or by car is about this much longer than the straight line. */
const DETOUR = 1.3;
/** How far it is from origin() (the phone, or the viewer's stay), in metres, for this trip's kind of travel: the way on
 *  foot or by car is guessed from the straight line (DETOUR); on a hike it is the straight line itself, because nobody can
 *  guess how a trail winds. null: the place, or where to measure from, is not known. */
export const walkingDistance = (p: Place) => {
  if (!hasPos(p) || (!PHONE.at && !hasStart())) return null;
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const from = origin();
  const north = radians(p.lat - from.lat);
  const east = radians(p.lng - from.lng);
  // The haversine formula: the way over a ball.
  const h = Math.sin(north / 2) ** 2 + Math.cos(radians(from.lat)) * Math.cos(radians(p.lat)) * Math.sin(east / 2) ** 2;
  const straight = 2 * EARTH * Math.asin(Math.sqrt(h));
  return TRIP.travel === "hike" ? straight : straight * DETOUR;
};
const WALKABLE = 2800; // metres: about 35 minutes
/** From here on nobody takes a tram: only how far it is. */
const FAR = 100_000;
/** Too far to walk, on a trip on foot (the default, which the settings leave out). */
export const tooFarToWalk = (p: Place) =>
  TRIP.travel !== "drive" && TRIP.travel !== "hike" && (walkingDistance(p) ?? 0) > WALKABLE;
/** Too near for a number. */
export const isNextDoor = (metres: number | null) => metres != null && metres < (TRIP.travel === "drive" ? 500 : 120);

/* ---------- in words ---------- */
/** Kept, because making one costs more than drawing a card, and every card has a number. */
const formats = new Map<string, Intl.NumberFormat>();
function number(value: number, digits: number) {
  const key = `${locale()} ${digits}`;
  const format = formats.get(key) || new Intl.NumberFormat(locale(), { maximumFractionDigits: digits });
  formats.set(key, format);
  return format.format(value);
}
/** "1.2 km", or miles. */
const inUnits = (metres: number) => {
  const miles = TRIP.units === "mi";
  const value = miles ? metres / 1609.344 : metres / 1000;
  const n = number(value, value < 10 ? 1 : 0);
  return miles ? t("{n} mi", { n }) : t("{km} km", { km: n });
};
/** Minutes by car: about 30 km/h in town, and 65 km/h from 15 km on. */
const drivingMinutes = (metres: number) =>
  Math.max(1, Math.round(metres < 15_000 ? metres / 500 : 30 + (metres - 15_000) / 1100));
/** How far, the trip's way: walking minutes (and transport beyond ~35 min, up to 100 km), or by car. */
export const distanceText = (metres: number | null) => {
  if (metres == null) return "";
  if (isNextDoor(metres)) return t("next door");
  const dist = inUnits(metres);
  if (TRIP.travel === "drive") {
    const min = drivingMinutes(metres);
    if (min < 60) return t("{dist} · {n} min drive", { dist, n: String(min) });
    return t("{dist} · {h} h {n} min drive", { dist, h: String(Math.floor(min / 60)), n: String(min % 60) });
  }
  if (TRIP.travel === "hike") return t("{dist} away", { dist }); // the straight line (walkingDistance)
  if (metres < WALKABLE) return t("{n} min walk", { n: Math.round(metres / 80) });
  return metres > FAR ? dist : t("{dist} · public transport", { dist });
};
