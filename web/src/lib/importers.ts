// Reads places out of a file: GeoJSON, KML (also zipped, KMZ), GPX waypoints and CSV. What the file is follows from what is
// in it, not from its name. Nothing is sent anywhere and nothing is saved here: the import screen (ui/add/Import.tsx) shows
// the result first. Only points become places; lines and areas are counted, so that the screen can say what is left out.
import { unzipSync } from "fflate";
import { isLink, pinFromLink } from "../../../lib/maplink.js";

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
export type Parsed = { places: Imported[]; lines: number; more: number }; // more: places beyond MAX_PLACES, left out
/** "unknown": none of the formats · "broken": cut off or damaged · "columns": a table without a name or a position ·
 *  "linked": a KML that only points to a map online · "empty": nothing in it · "too_large" */
export class ImportError extends Error {
  code: "unknown" | "broken" | "columns" | "linked" | "empty" | "too_large";
  constructor(code: ImportError["code"]) {
    super(code);
    this.code = code;
  }
}
/** The most that one file may bring, and how big it may be. */
export const MAX_PLACES = 500;
export const MAX_BYTES = 10_000_000;

/* ---------- texts ---------- */
const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|\w{2,6});/gi, (all, e: string) => {
    if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? all;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : "";
  });
/** Descriptions are often HTML. Only their words are kept. */
const plain = (s: string) =>
  (/<[a-z!/]/i.test(s)
    ? decode(
        s
          .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
          .replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d)>/gi, "\n")
          .replace(/<[^>]*>/g, ""),
      )
    : s
  )
    .replace(/\r\n?/g, "\n")
    .replace(/[^\S\n]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
const cut = (s: string, max: number) => {
  const x = plain(s);
  return x.length > max ? `${x.slice(0, max - 1).trimEnd()}…` : x;
};
const oneLine = (s: string, max: number) => cut(plain(s).replace(/\s+/g, " "), max);

/** The file's letters: by its byte order mark, else UTF-8, else the old Windows letters that spreadsheets still write. */
function read(b: Uint8Array): string {
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder("utf-16le").decode(b);
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder("utf-16be").decode(b);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

/* ---------- from named values to a place: the same for every format ---------- */
const KEYS: Record<string, string[]> = {
  name: ["name", "title", "placename", "businessname", "place", "label"],
  lat: ["lat", "latitude", "y"],
  lng: ["lng", "lon", "long", "longitude", "x"],
  at: ["coordinates", "coords", "latlng", "latlon", "wkt", "geometry", "point", "position", "gps", "location"],
  address: ["address", "addr", "formattedaddress", "fulladdress", "street"],
  about: ["about", "description", "desc", "details", "info", "summary"],
  notes: ["notes", "note", "comment", "comments", "cmt"],
  group: ["category", "cat", "folder", "layer", "group", "type", "kind", "sym"],
  url: ["googlemapsurl", "url", "link", "website", "web", "homepage", "href", "gmaps", "mapslink"],
};
const key = (k: string) => k.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
type Values = Record<string, string>; // by key(): "Business Name" is businessname
const pick = (v: Values, field: string) => {
  for (const k of KEYS[field]) if (v[k]?.trim()) return v[k].trim();
  return "";
};

/** "38.7123", "38,7123", "9.1° W". */
function degrees(s: string): number {
  const m = /^([+-]?\d{1,3}(?:[.,]\d+)?)\s*°?\s*([NSEW])?$/i.exec(s.trim());
  return m ? Number(m[1].replace(",", ".")) * (/[SW]/i.test(m[2] || "") ? -1 : 1) : NaN;
}
/** A real position. 0, 0 is what programs write when they have none. */
const pin = (lat: number, lng: number) =>
  Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng)
    ? { lat, lng }
    : null;
/** One column with both: "38.7, -9.1", or "POINT (-9.1 38.7)", where the longitude comes first. */
function both(s: string) {
  const wkt = /^POINT\s*Z?\s*\(\s*(-?[\d.]+)\s+(-?[\d.]+)/i.exec(s);
  if (wkt) return pin(Number(wkt[2]), Number(wkt[1]));
  const m = /^\(?\s*(-?\d{1,3}(?:\.\d+)?)\s*[,; ]\s*(-?\d{1,3}(?:\.\d+)?)\s*\)?$/.exec(s);
  return m ? pin(Number(m[1]), Number(m[2])) : null;
}
const isMaps = (u: string) =>
  /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|maps\.google\.|(www\.)?google\.[a-z.]+\/maps)/i.test(u);

function toPlace(v: Values, at: { lat: number; lng: number } | null, group = ""): Imported | null {
  const link = /https?:\/\/\S+/i.exec(pick(v, "url"))?.[0].slice(0, 2000) || "";
  at ??=
    pin(degrees(pick(v, "lat")), degrees(pick(v, "lng"))) ||
    both(pick(v, "at")) ||
    (isLink(link) && isMaps(link) ? pinFromLink(link) : null);
  const address = oneLine(pick(v, "address"), 300);
  const name = oneLine(pick(v, "name"), 200) || address || (at ? `${at.lat.toFixed(5)}, ${at.lng.toFixed(5)}` : "");
  if (!name) return null;
  const out: Imported = { name, ...(at || {}) };
  const more = {
    address: address === name ? "" : address,
    about: cut(pick(v, "about"), 4000),
    notes: cut(pick(v, "notes"), 6000),
    group: oneLine(group || pick(v, "group"), 60),
    [isMaps(link) ? "gmaps" : "url"]: link,
  };
  for (const [k, x] of Object.entries(more)) if (x) (out as Record<string, unknown>)[k] = x;
  return out;
}

/* ---------- GeoJSON (also Google Takeout's "Saved places") ---------- */
type Json = Record<string, any> | null | undefined;
function values(o: Json, into: Values = {}, deep = true): Values {
  for (const [k, x] of Object.entries(o || {})) {
    if (typeof x === "string" || typeof x === "number") into[key(k)] ??= String(x);
    else if (deep && x && typeof x === "object" && !Array.isArray(x)) values(x, into, false); // {location: {name, address}}
  }
  return into;
}
function geojson(text: string): Parsed {
  let j: any;
  try {
    j = JSON.parse(text);
  } catch {
    throw new ImportError("broken");
  }
  const list: any[] = Array.isArray(j)
    ? j
    : Array.isArray(j?.features)
      ? j.features
      : j?.type === "Feature"
        ? [j]
        : j?.coordinates
          ? [{ geometry: j }]
          : [];
  if (!list.length) throw new ImportError(Array.isArray(j?.features) ? "empty" : "unknown");
  const out: Parsed = { places: [], lines: 0, more: 0 };
  let known = false;
  for (const f of list) {
    const g = f?.geometry;
    const points = g?.type === "GeometryCollection" ? (g.geometries || []).filter((x: any) => x?.type === "Point") : [];
    const c =
      g?.type === "Point" ? g.coordinates : g?.type === "MultiPoint" ? g.coordinates?.[0] : points[0]?.coordinates;
    known ||= !!g || f?.type === "Feature";
    if (g && !c) {
      out.lines++;
      continue;
    }
    const p =
      f?.type === "Feature" || g
        ? toPlace(values(f.properties), Array.isArray(c) ? pin(Number(c[1]), Number(c[0])) : null)
        : null;
    if (p) out.places.push(p);
  }
  if (!known) throw new ImportError("unknown");
  return out;
}

/* ---------- KML and GPX: a small XML reader (no entities of a file's own, nothing is fetched) ---------- */
type Tag = { tag: string; at: Values; kids: Tag[]; text: string };
const TOKENS =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<![^>]*>|<\/([^\s<>]+)\s*>|<([^\s\/<>]+)((?:"[^"<]*"|'[^'<]*'|[^<>"'])*)>|([^<]+)/g;
const local = (name: string) => name.slice(name.indexOf(":") + 1).toLowerCase();
function xml(src: string): Tag {
  const root: Tag = { tag: "", at: {}, kids: [], text: "" };
  const open = [root];
  for (const m of src.matchAll(TOKENS)) {
    const top = open[open.length - 1];
    if (m[1] !== undefined) top.text += m[1];
    else if (m[5] !== undefined) top.text += decode(m[5]);
    else if (m[2]) {
      const at = open.map((x) => x.tag).lastIndexOf(local(m[2]));
      if (at > 0) open.length = at;
    } else if (m[3]) {
      const el: Tag = { tag: local(m[3]), at: {}, kids: [], text: "" };
      for (const a of m[4].matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g))
        el.at[local(a[1])] = decode(a[2] ?? a[3]);
      top.kids.push(el);
      if (!m[4].endsWith("/")) open.push(el);
    }
  }
  if (open.length > 1) throw new ImportError("broken"); // the end is missing
  return root;
}
const child = (n: Tag | undefined, tag: string) => n?.kids.find((k) => k.tag === tag);
const words = (n: Tag | undefined, tag: string) => child(n, tag)?.text.trim() || "";
/** Every tag of this name below n (not inside another of the same name). */
function* all(n: Tag, tag: string): Generator<Tag> {
  for (const k of n.kids)
    if (k.tag === tag) yield k;
    else yield* all(k, tag);
}

function kml(root: Tag): Parsed {
  const out: Parsed = { places: [], lines: 0, more: 0 };
  const walk = (n: Tag, folder: string) => {
    for (const k of n.kids) {
      if (k.tag !== "placemark") {
        walk(k, k.tag === "folder" ? words(k, "name") || folder : folder);
        continue;
      }
      const [lng, lat] = (words(all(k, "point").next().value, "coordinates") || "").split(",").map(Number);
      const at = pin(lat, lng);
      if (!at && ["linestring", "linearring", "polygon", "track", "multitrack"].some((g) => !all(k, g).next().done)) {
        out.lines++;
        continue;
      }
      const v: Values = {};
      for (const f of ["name", "description", "address"]) v[f] = words(k, f);
      for (const d of all(k, "data")) v[key(d.at.name || "")] ||= words(d, "value");
      for (const d of all(k, "simpledata")) v[key(d.at.name || "")] ||= d.text.trim();
      const p = toPlace(v, at, folder);
      if (p) out.places.push(p);
    }
  };
  walk(root, "");
  if (!out.places.length && !out.lines && !all(root, "networklink").next().done) throw new ImportError("linked");
  return out;
}
function gpx(root: Tag): Parsed {
  const places = [...all(root, "wpt")].flatMap((w) => {
    const v: Values = {};
    for (const k of w.kids) v[k.tag] ||= k.tag === "link" ? k.at.href || "" : k.text.trim();
    return toPlace(v, pin(Number(w.at.lat), Number(w.at.lon))) || [];
  });
  return { places, lines: [...all(root, "trk"), ...all(root, "rte")].length, more: 0 };
}

/* ---------- CSV ---------- */
/** Rows of cells. Quoted cells may hold the separator, line breaks and "" for a quote. A quote that
 *  never closes would swallow the rest of the file: that is a damaged one. */
export function table(text: string): string[][] {
  const first =
    text
      .slice(0, 5000)
      .replace(/"[^"]*"/g, "")
      .split(/\r?\n|\r/)
      .find((l) => l.trim()) || "";
  const sep = ["\t", ";", ","].reduce((a, b) => (first.split(b).length > first.split(a).length ? b : a));
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const end = () => {
    row.push(cell);
    cell = "";
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = "";
    } else if (c === sep) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      end();
    } else cell += c;
  }
  if (quoted) throw new ImportError("broken");
  end();
  return rows;
}
function csv(text: string): Parsed {
  const [head, ...rows] = table(text);
  const cols = (head || []).map(key);
  const has = (f: string) => cols.some((c) => KEYS[f].includes(c));
  if (cols.length < 2 && !has("name")) throw new ImportError("unknown");
  if (!has("name") && !has("address")) throw new ImportError("columns");
  if (!(has("lat") && has("lng")) && !has("at") && !has("address") && !has("url")) throw new ImportError("columns");
  const out: Parsed = { places: [], lines: 0, more: 0 };
  for (const r of rows) {
    const v: Values = {};
    cols.forEach((c, i) => {
      v[c] ||= r[i] || "";
    });
    if (/^(MULTI)?(LINESTRING|POLYGON)\b/i.test(pick(v, "at"))) {
      out.lines++;
      continue;
    } // (Google My Maps writes them so)
    const p = toPlace(v, null);
    if (p) out.places.push(p);
  }
  return out;
}

/* ---------- any file ---------- */
/** The KML inside a KMZ (a zip file). */
function unzipped(b: Uint8Array): Uint8Array {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(b, { filter: (f) => /\.kml$/i.test(f.name) && f.originalSize <= MAX_BYTES * 5 });
  } catch {
    throw new ImportError("broken");
  }
  const names = Object.keys(files);
  const name = names.find((n) => /^doc\.kml$/i.test(n)) || names[0];
  if (!name) throw new ImportError("unknown");
  return files[name];
}
/** The places in a file. Throws an ImportError. */
export function readPlaces(bytes: Uint8Array): Parsed {
  if (bytes.length > MAX_BYTES) throw new ImportError("too_large");
  const text = read(bytes[0] === 0x50 && bytes[1] === 0x4b ? unzipped(bytes) : bytes).replace(/^\ufeff/, "");
  let out: Parsed;
  if (!text.trim()) throw new ImportError("empty");
  if (/^\s*[[{]/.test(text)) out = geojson(text);
  else if (/^\s*</.test(text)) {
    if (!/<(\w+:)?(kml|gpx)[\s>]/i.test(text)) throw new ImportError("unknown");
    const root = xml(text);
    out = child(root, "gpx") ? gpx(root) : kml(root);
  } else out = csv(text);
  if (!out.places.length && !out.lines) throw new ImportError("empty");
  return { ...out, places: out.places.slice(0, MAX_PLACES), more: Math.max(0, out.places.length - MAX_PLACES) };
}
