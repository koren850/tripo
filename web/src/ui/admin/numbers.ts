// Numbers with their units, the way the person's language writes them.
import { locale } from "../../i18n";

/** Kept in one piece inside a sentence of either direction. Without this, "18 MB" in a Hebrew sentence comes out as
 *  "MB 18". (The two marks are what <bdi> does, for places that take only text: options, labels, translations.) */
export const apart = (text: string) => `\u2068${text}\u2069`;

/** "1,234", "1 234"… */
export const count = (n: number) => new Intl.NumberFormat(locale()).format(n);

const withUnit = (n: number, unit: string, digits: number) =>
  new Intl.NumberFormat(locale(), { style: "unit", unit, unitDisplay: "short", maximumFractionDigits: digits }).format(
    n,
  );
/** "4.5 MB". Only the unit's name is asked for: Hebrew has it before the number for 0.6 or 1, and after it otherwise. */
function inMegabytes(n: number, digits: number, unit: "megabyte" | "gigabyte" = "megabyte") {
  const parts = new Intl.NumberFormat(locale(), { style: "unit", unit }).formatToParts(250);
  const name = parts.find((part) => part.type === "unit")?.value || "MB";
  return apart(`${new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(n)} ${name}`);
}
/** Storage: "4.5 MB", and from a thousand of them on "1.2 GB". */
export const megabytes = (bytes: number) =>
  bytes < 1000 * 1048576 ? inMegabytes(bytes / 1048576, 1) : inMegabytes(bytes / 1073741824, 1, "gigabyte");
/** A size to download, as the rest of the app counts it: a megabyte is a million bytes there. */
export const download = (bytes: number) => inMegabytes(Math.max(0.1, bytes / 1e6), bytes < 1e7 ? 1 : 0);

const KM_PER_MILE = 1.609344;
const inTripUnits = (km: number, miles: boolean) => (miles ? km / KM_PER_MILE : km);
const nameOfUnit = (miles: boolean) => (miles ? "mile" : "kilometer");
const digitsFor = (n: number) => (n < 10 ? 1 : 0);
/** A distance: "7 km", or "4.3 mi" where the trip counts in miles. */
export function distance(km: number, miles: boolean) {
  const n = inTripUnits(km, miles);
  return apart(withUnit(n, nameOfUnit(miles), digitsFor(n)));
}
/** An area's width and height: "33 × 28 km". */
export function widthAndHeight(size: [number, number], miles: boolean) {
  const [width, height] = size.map((km) => inTripUnits(km, miles));
  const digits = digitsFor(Math.min(width, height));
  const plain = new Intl.NumberFormat(locale(), { maximumFractionDigits: digits }).format(width);
  return apart(`${plain} × ${withUnit(height, nameOfUnit(miles), digits)}`);
}
