// Reads places out of a file: GeoJSON, KML (also zipped, KMZ), GPX waypoints and CSV. What the file is follows from what is
// in it, not from its name. Nothing is sent anywhere and nothing is saved here: the import screen (ui/add/Import.tsx) shows
// the result first. Only points become places; lines and areas are counted, so that the screen can say what is left out.
import { unzipSync } from "fflate";
import { isGoogleMaps, isLink, pinFromLink } from "../../../lib/maplink.ts";
import { allBelow, child, decode, hasBelow, readXml, textOf, type Tag } from "./xml";

/** One place as a file describes it. */
export type Imported = {
  name: string;
  lat?: number;
  lng?: number;
  address?: string;
  about?: string;
  notes?: string;
  url?: string; // a web page about it
  gmaps?: string; // its page on Google Maps
  group?: string; // the folder, layer, category or type it had in the file
};
/** What is in a file. lines: lines and areas, which are left out. more: places beyond MAX_PLACES, left out too. */
export type Parsed = { places: Imported[]; lines: number; more: number };
/** "unknown": none of the formats · "broken": cut off or damaged · "columns": a table without a name or a position ·
 *  "linked": a KML that only points to a map online · "empty": nothing in it · "too_large" */
export class ImportError extends Error {
  code: "unknown" | "broken" | "columns" | "linked" | "empty" | "too_large";
  constructor(code: ImportError["code"]) {
    super(code);
    this.code = code;
  }
}
/** The most places that one file may bring. */
export const MAX_PLACES = 500;
/** How big a file may be. */
export const MAX_BYTES = 10_000_000;

/* ---------- texts ---------- */
/** Descriptions are often HTML. Only their words are kept. (Each pattern takes a time that grows with the text and no
 *  faster, whatever is in it: what is never closed goes on to the end.) */
const withoutHtml = (text: string) => {
  if (!/<[a-z!/]/i.test(text)) return text;
  return decode(
    text
      .replace(/<(script|style)\b[\s\S]*?(<\/\1>|$)/gi, "")
      .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
      .replace(/<[^<>]*>/g, ""),
  );
};
/** Words with single spaces, and at most one empty line between them. */
const plain = (text: string) =>
  withoutHtml(text)
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const cut = (text: string, max: number) => {
  const words = plain(text);
  if (words.length <= max) return words;
  const start = words.slice(0, max - 1).replace(/[\ud800-\udbff]$/, ""); // (never half of an emoji)
  return `${start.trimEnd()}…`;
};
const oneLine = (text: string, max: number) => cut(plain(text).replace(/\s+/g, " "), max);

/** The file's letters: by its byte order mark, else UTF-8, else the old Windows letters that spreadsheets still write. */
function lettersOf(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/* ---------- from named values to a place: the same for every format ---------- */
type Spot = { lat: number; lng: number };
/** What the values are called in all kinds of files, as simpleName() writes it. The first that is there counts. */
const NAMES: Record<string, string[]> = {
  name: ["name", "title", "placename", "businessname", "place", "label"],
  lat: ["lat", "latitude", "y"],
  lng: ["lng", "lon", "long", "longitude", "x"],
  position: ["coordinates", "coords", "latlng", "latlon", "wkt", "geometry", "point", "position", "gps", "location"],
  address: ["address", "addr", "formattedaddress", "fulladdress", "street"],
  about: ["about", "description", "desc", "details", "info", "summary"],
  notes: ["notes", "note", "comment", "comments", "cmt"],
  group: ["category", "cat", "folder", "layer", "group", "type", "kind", "sym"],
  url: ["googlemapsurl", "url", "link", "website", "web", "homepage", "href", "gmaps", "mapslink"],
};
/** "Business Name" → "businessname". */
const simpleName = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** What a file says about one place, by simpleName(). */
type Values = Record<string, string>;
const pick = (values: Values, field: string) => {
  for (const name of NAMES[field]) if (values[name]?.trim()) return values[name].trim();
  return "";
};

/** "38.7123", "38,7123", "9.1° W". */
function degrees(text: string): number {
  const parts = /^([+-]?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([NSEW])?$/i.exec(text.trim());
  if (!parts) return NaN;
  const [, number, side] = parts;
  return Number(number.replace(",", ".")) * (/[SW]/i.test(side || "") ? -1 : 1);
}
/** A real position. 0, 0 is what programs write when they have none. */
const spot = (lat: number, lng: number): Spot | null =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)
    ? { lat, lng }
    : null;
/** One column with both: "38.7, -9.1", or "POINT (-9.1 38.7)", where the longitude comes first. */
function spotIn(text: string) {
  const point = /^POINT\s*Z?\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i.exec(text);
  if (point) return spot(Number(point[2]), Number(point[1]));
  const pair = /^\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/.exec(text);
  return pair ? spot(Number(pair[1]), Number(pair[2])) : null;
}

/** A place from what a file says about it. at: its position, when the format has one of its own. null: it has no name,
 *  address or position. */
function toPlace(values: Values, at: Spot | null, folder = ""): Imported | null {
  const link = /https?:\/\/\S+/i.exec(pick(values, "url"))?.[0].slice(0, 2000) || "";
  const position =
    at ??
    (spot(degrees(pick(values, "lat")), degrees(pick(values, "lng"))) ||
      spotIn(pick(values, "position")) ||
      (isLink(link) && isGoogleMaps(link) ? pinFromLink(link) : null));
  const address = oneLine(pick(values, "address"), 300);
  const coordinates = position ? `${position.lat.toFixed(5)}, ${position.lng.toFixed(5)}` : "";
  const name = oneLine(pick(values, "name"), 200) || address || coordinates;
  if (!name) return null;
  const texts = {
    address: address === name ? "" : address,
    about: cut(pick(values, "about"), 4000),
    notes: cut(pick(values, "notes"), 6000),
    group: oneLine(folder || pick(values, "group"), 60),
    [isGoogleMaps(link) ? "gmaps" : "url"]: link,
  };
  const known = Object.fromEntries(Object.entries(texts).filter(([, text]) => text));
  return { name, ...position, ...known };
}

/* ---------- GeoJSON (also Google Takeout's "Saved places") ---------- */
type Json = Record<string, any> | null | undefined;
/** The texts and numbers of an object, and of the objects in it: {location: {name, address}}. The first of a name counts. */
function valuesOf(object: Json, into: Values = {}, deep = true): Values {
  for (const [name, value] of Object.entries(object || {})) {
    if (typeof value === "string" || typeof value === "number") into[simpleName(name)] ??= String(value);
    else if (deep && value && typeof value === "object" && !Array.isArray(value)) valuesOf(value, into, false);
  }
  return into;
}
/** The features of a file: a list of them, a collection, a single one, or only a geometry. */
function featuresOf(json: any): any[] {
  if (Array.isArray(json)) return json;
  if (Array.isArray(json?.features)) return json.features;
  if (json?.type === "Feature") return [json];
  return json?.coordinates ? [{ geometry: json }] : [];
}
/** The coordinates of a point, or of the first of several: [longitude, latitude]. Nothing for lines and areas. */
function pointOf(geometry: any) {
  if (geometry?.type === "Point") return geometry.coordinates;
  if (geometry?.type === "MultiPoint") return geometry.coordinates?.[0];
  if (geometry?.type !== "GeometryCollection") return undefined;
  return (geometry.geometries || []).filter((x: any) => x?.type === "Point")[0]?.coordinates;
}
/** GeoJSON: each point becomes a place. Lines and areas are only counted. */
function geojson(text: string): Parsed {
  let json: any;
  try {
    json = JSON.parse(text);
  } catch {
    throw new ImportError("broken");
  }
  const features = featuresOf(json);
  if (!features.length) throw new ImportError(Array.isArray(json?.features) ? "empty" : "unknown");
  const out: Parsed = { places: [], lines: 0, more: 0 };
  let known = false; // something in it is GeoJSON
  for (const feature of features) {
    const geometry = feature?.geometry;
    if (!geometry && feature?.type !== "Feature") continue;
    known = true;
    const point = pointOf(geometry);
    if (geometry && !point) {
      out.lines++;
      continue;
    }
    const at = Array.isArray(point) ? spot(Number(point[1]), Number(point[0])) : null;
    const place = toPlace(valuesOf(feature.properties), at);
    if (place) out.places.push(place);
  }
  if (!known) throw new ImportError("unknown");
  return out;
}

/* ---------- KML and GPX ---------- */
/** What a KML draws that is no point. */
const SHAPES = ["linestring", "linearring", "polygon", "track", "multitrack"];
/** What a placemark says: its own tags, and the values programs add (<Data name="…">, <SimpleData name="…">). */
function placemarkValues(mark: Tag): Values {
  const values: Values = {};
  for (const name of ["name", "description", "address"]) values[name] = textOf(mark, name);
  for (const data of allBelow(mark, "data")) values[simpleName(data.attributes.name || "")] ||= textOf(data, "value");
  for (const data of allBelow(mark, "simpledata")) values[simpleName(data.attributes.name || "")] ||= data.text.trim();
  return values;
}
/** KML, as from Google My Maps: each placemark with a point becomes a place, in the group of its folder. */
function kml(root: Tag): Parsed {
  const out: Parsed = { places: [], lines: 0, more: 0 };
  const addPlacemark = (mark: Tag, folder: string) => {
    const point = allBelow(mark, "point").next().value;
    const [lng, lat] = textOf(point, "coordinates").split(",").map(Number);
    const at = spot(lat, lng);
    if (!at && SHAPES.some((shape) => hasBelow(mark, shape))) {
      out.lines++;
      return;
    }
    const place = toPlace(placemarkValues(mark), at, folder);
    if (place) out.places.push(place);
  };
  /** folder: the name of the innermost folder that has one. */
  const walk = (parent: Tag, folder: string) => {
    for (const x of parent.children) {
      if (x.tag === "placemark") addPlacemark(x, folder);
      else walk(x, x.tag === "folder" ? textOf(x, "name") || folder : folder);
    }
  };
  walk(root, "");
  if (!out.places.length && !out.lines && hasBelow(root, "networklink")) throw new ImportError("linked");
  return out;
}
/** GPX: the waypoints become places. Tracks and routes are only counted. */
function gpx(root: Tag): Parsed {
  const places = [...allBelow(root, "wpt")].flatMap((waypoint) => {
    const values: Values = {};
    for (const x of waypoint.children) values[x.tag] ||= x.tag === "link" ? x.attributes.href || "" : x.text.trim();
    const { lat, lon } = waypoint.attributes;
    return toPlace(values, spot(Number(lat), Number(lon))) || [];
  });
  return { places, lines: [...allBelow(root, "trk"), ...allBelow(root, "rte")].length, more: 0 };
}

/* ---------- CSV ---------- */
/** What stands between the cells: of tab, semicolon and comma the one that the first line has most of. */
function separatorOf(text: string) {
  const firstLine =
    text
      .slice(0, 5000)
      .replace(/"[^"]*"/g, "")
      .split(/\r?\n|\r/)
      .find((line) => line.trim()) || "";
  const count = (separator: string) => firstLine.split(separator).length;
  return ["\t", ";", ","].reduce((best, other) => (count(other) > count(best) ? other : best));
}
/** Rows of cells. Quoted cells may hold the separator, line breaks and "" for a quote. A quote that
 *  never closes would swallow the rest of the file: that is a damaged one. */
export function table(text: string): string[][] {
  const separator = separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const letter = text[i];
    if (quoted) {
      if (letter !== '"') cell += letter;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (letter === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (letter === separator) endCell();
    else if (letter === "\n" || letter === "\r") {
      if (letter === "\r" && text[i + 1] === "\n") i++;
      endRow();
    } else cell += letter;
  }
  if (quoted) throw new ImportError("broken");
  endRow();
  return rows;
}
/** A spreadsheet: the first row names the columns, by the words in NAMES. It needs a name or an address, and something
 *  that says where. */
function csv(text: string): Parsed {
  const [head, ...rows] = table(text);
  const columns = (head || []).map(simpleName);
  const has = (field: string) => columns.some((column) => NAMES[field].includes(column));
  if (columns.length < 2 && !has("name")) throw new ImportError("unknown");
  if (!has("name") && !has("address")) throw new ImportError("columns");
  const hasPlace = (has("lat") && has("lng")) || has("position") || has("address") || has("url");
  if (!hasPlace) throw new ImportError("columns");
  const out: Parsed = { places: [], lines: 0, more: 0 };
  for (const row of rows) {
    const values: Values = {};
    columns.forEach((column, i) => {
      values[column] ||= row[i] || "";
    });
    // (Google My Maps writes lines and areas so)
    if (/^(MULTI)?(LINESTRING|POLYGON)\b/i.test(pick(values, "position"))) {
      out.lines++;
      continue;
    }
    const place = toPlace(values, null);
    if (place) out.places.push(place);
  }
  return out;
}

/* ---------- any file ---------- */
const MAX_UNZIPPED = MAX_BYTES * 5;
/** Zip files begin with "PK". */
const isZip = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b;
/** The KML inside a KMZ (a zip file). */
function unzipped(bytes: Uint8Array): Uint8Array {
  try {
    const names: string[] = [];
    unzipSync(bytes, {
      filter: (f) => {
        if (/\.kml$/i.test(f.name) && f.originalSize <= MAX_UNZIPPED) names.push(f.name);
        return false;
      },
    });
    const name = names.find((n) => /^doc\.kml$/i.test(n)) || names[0];
    // Only the one that is read is unpacked: many big ones would fill a phone's memory.
    if (name) return unzipSync(bytes, { filter: (f) => f.name === name && f.originalSize <= MAX_UNZIPPED })[name];
  } catch {
    throw new ImportError("broken");
  }
  throw new ImportError("unknown");
}
/** What the text is follows from how it begins: { or [ is GeoJSON, < is KML or GPX, anything else a table. */
function parsed(text: string): Parsed {
  if (!text.trim()) throw new ImportError("empty");
  if (/^\s*[[{]/.test(text)) return geojson(text);
  if (!/^\s*</.test(text)) return csv(text);
  if (!/<(\w+:)?(kml|gpx)[\s>]/i.test(text)) throw new ImportError("unknown");
  const root = readXml(text);
  if (!root) throw new ImportError("broken");
  return child(root, "gpx") ? gpx(root) : kml(root);
}
/** The places in a file. Throws an ImportError. */
export function readPlaces(bytes: Uint8Array): Parsed {
  if (bytes.length > MAX_BYTES) throw new ImportError("too_large");
  const text = lettersOf(isZip(bytes) ? unzipped(bytes) : bytes).replace(/^\ufeff/, "");
  const { places, lines } = parsed(text);
  if (!places.length && !lines) throw new ImportError("empty");
  return { places: places.slice(0, MAX_PLACES), lines, more: Math.max(0, places.length - MAX_PLACES) };
}
