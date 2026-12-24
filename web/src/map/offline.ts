// The map's files: from this phone's saved copy, else from the map host (tm://…, see base.ts), and "Save for offline",
// within OpenFreeMap's terms (https://openfreemap.org/tos/): started by the user, at most 3,000 tiles and 50 MB, at most
// 4 requests at a time. Just looking at the map saves nothing.
//
// A saved map is one cache per trip ("tm-map-<trip id>"), with a note in it of what it holds (Saved). A save that stops
// half-way keeps its files: saving again goes on from there, and Remove deletes all of it.
import { OFFLINE, tileRange, type Bounds } from "../../../lib/geo.js";
import { FONTS, OFFLINE_RULES, PROVIDER, TILE_JSON, fileUrl } from "./provider";

/** What would be saved. estBytes: a guess of its size. */
export type Area = { bounds: Bounds; tiles: number; estBytes: number };
/** How far a save is: files, and bytes so far. */
export type Progress = { done: number; total: number; bytes: number };
/** full: false when the edges have no street detail, because the area would have gone over the limit. */
export type Saved = {
  state: "partial" | "saved";
  bounds: Bounds;
  tiles: number;
  bytes: number;
  full: boolean;
  at: number;
};
/** Why the map was not saved, or not all of it. */
export class SaveError extends Error {
  code: "too_big" | "busy" | "no_space" | "offline" | "refused" | "unsupported" | "removed";
  constructor(code: SaveError["code"]) {
    super(code);
    this.code = code;
  }
}

let trip: string | null = null;
/** Which trip's saved map to read and write: called before the first render. Until then nothing is saved or read back, so
 *  that a forgotten call can't mix the maps of two trips, or leave one behind when the phone signs out. */
export const setMapTrip = (id: string) => {
  trip = id || null;
};
const cacheName = (id: string) => `tm-map-${id}`;
const supported = () => typeof caches !== "undefined"; // (only over https)
// The addresses in the cache never carry OpenFreeMap's version (its tiles' real addresses change with every new planet),
// so a saved tile is still found after they publish a new one.
const ROOT = "/__map/";
const NOTE = `${ROOT}saved`;
const key = (path: string) => `${ROOT}${PROVIDER}/${path}`;

/* ---------- one file ---------- */
/** fetch that gives up after `ms`, or when `signal` says so. */
async function get(url: string, ms: number, signal?: AbortSignal) {
  const own = new AbortController();
  const stop = () => own.abort(signal?.reason);
  const timer = setTimeout(() => own.abort(new Error("timeout")), ms);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop);
  try {
    const res = await fetch(url, { signal: own.signal });
    const type = res.headers.get("content-type") || "application/octet-stream";
    const ok = res.ok && !type.includes("text/html"); // (a hotel's or an office's own page: no map file)
    return { status: res.status, ok, buf: ok ? await res.arrayBuffer() : null, type };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

let template: { url: Promise<string>; at: number } | null = null;
/** Where the tiles are now. One request for everyone, so never with a caller's own signal: a tile that is no longer needed
 *  must not cancel it for the others. */
function tileTemplate(): Promise<string> {
  if (!template) {
    const mine = {
      at: Date.now(),
      url: get(TILE_JSON, 20_000).then(({ buf, status }) => {
        const url = buf && JSON.parse(new TextDecoder().decode(buf)).tiles?.[0];
        if (typeof url !== "string") throw new Error(`tile address: ${status}`);
        return url;
      }),
    };
    template = mine;
    // When that fails, the next tile asks again.
    mine.url.catch(() => {
      if (template === mine) template = null;
    });
  }
  return template.url;
}
/** From the map host. path: "t/<z>/<x>/<y>", "font/<name>/<letters>" or "sprite/<file>". */
async function fetchFile(path: string, signal?: AbortSignal) {
  const [kind, ...rest] = path.split("/");
  if (kind === "font" || kind === "sprite") return get(fileUrl(kind, rest.join("/")), 30_000, signal);
  const [z, x, y] = rest;
  const tile = async () => {
    const url = await tileTemplate();
    return get(url.replace("{z}", z).replace("{x}", x).replace("{y}", y), 30_000, signal);
  };
  const res = await tile();
  // An app left open for weeks: the planet it knew is gone from the host.
  if (res.status !== 404 || !template || Date.now() - template.at < 3600_000) return res;
  template = null;
  return tile();
}
/** A map file for the map on screen: the saved copy, else the network. Throws when there is neither; for letters that is
 *  what we want (MapLibre then draws them with the phone's own font, while an empty file would leave blank labels). */
export async function mapFile(path: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const hit =
    trip && supported()
      ? await caches.match(key(path), { cacheName: cacheName(trip) }).catch(() => undefined)
      : undefined; // (never creates the cache)
  const res = hit ? { buf: await hit.arrayBuffer(), status: 200 } : await fetchFile(path, signal);
  if (!res.buf) throw new Error(`${res.status} ${path}`);
  if (path.startsWith("t/")) seen.set(path.slice(2), res.buf.byteLength);
  return res.buf;
}

/* ---------- which letters a tile's names need ---------- */
/* A tile is a file in the Mapbox Vector Tile format (https://github.com/mapbox/vector-tile-spec), written as a protobuf:
   a row of fields, each with a number that says what it is. This reads only as much of it as the names need. */
/** The numbers of the fields that are read here, by what they are in. */
const TILE = { layer: 3 };
const LAYER = { feature: 2, key: 3, value: 4 };
const FEATURE = { tags: 2 };
const VALUE = { text: 1 };
/** How a field's content is written: the last three bits of what stands before it. */
const WIRE = { varint: 0, eightBytes: 1, withLength: 2, fourBytes: 5 };
/** A part of a file: from (included) and to (not included). */
type Part = [from: number, to: number];

/** Reads numbers one after the other. A "varint" has 7 bits in each byte, the lowest first; the top bit says that more
 *  follow. */
function reader(bytes: Uint8Array, from: number) {
  const at = { pos: from, varint };
  function varint() {
    let value = 0;
    let factor = 1;
    let byte;
    do {
      byte = bytes[at.pos++];
      value += (byte & 127) * factor;
      factor *= 128;
    } while (byte & 128);
    return value;
  }
  return at;
}
/** The fields in a part of a file that have a length (texts, and things made of fields): their number, and where their
 *  content is. The others are skipped. */
function* fields(bytes: Uint8Array, [from, to]: Part = [0, bytes.length]): Generator<[number: number, content: Part]> {
  const read = reader(bytes, from);
  while (read.pos < to) {
    const tag = read.varint();
    const number = Math.floor(tag / 8);
    const wire = tag & 7;
    if (wire === WIRE.varint) read.varint();
    else if (wire === WIRE.eightBytes) read.pos += 8;
    else if (wire === WIRE.fourBytes) read.pos += 4;
    else if (wire === WIRE.withLength) {
      const length = read.varint();
      const start = read.pos;
      yield [number, [start, start + length]];
      read.pos = start + length;
    } else return; // damaged
  }
}

// Scripts MapLibre draws with the phone's own font (Chinese, Japanese, Korean; Indic and South-East Asian): no files.
const PHONE_FONT =
  /[\u0900-\u109f\u1100-\u11ff\u1700-\u17ff\u1900-\u194f\u19e0-\u1aaf\u1b00-\u1c4f\u2e80-\ua4cf\ua800-\ud7ff\uf900-\ufaff\ufe10-\ufe4f\uff00-\uffef]/;
const ARABIC = /[\u0600-\u06ff\u0750-\u077f\u0870-\u08ff]/;
/** Adds the blocks of 256 letters that `text` is drawn with. */
export function letterBlocks(text: string, blocks: Set<number>) {
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 65536 && !PHONE_FONT.test(ch)) blocks.add(cp >> 8);
  }
  // Arabic letters are drawn in the shape they take in the word, and those shapes are letters of their own, in two blocks.
  if (ARABIC.test(text)) blocks.add(0xfb).add(0xfe);
}
/** Adds the letter blocks of the names a map in `lang` shows. A tile has names in some 80 languages: reading them all asked
 *  for nearly every alphabet there is (over 50 MB), so only the keys that are shown count (nameIn in source.ts). */
export function scanTile(buf: ArrayBuffer, blocks: Set<number>, lang: string) {
  const bytes = new Uint8Array(buf);
  const decoder = new TextDecoder();
  const textAt = ([from, to]: Part) => decoder.decode(bytes.subarray(from, to));
  const shown = new Set(["name", "name:latin", `name:${lang}`, "ref"]);
  for (const [number, layer] of fields(bytes)) {
    if (number !== TILE.layer) continue;

    // 1. What the layer holds. Its features don't write out their keys and values, but say which of these two lists it is.
    const keys: string[] = [];
    const values: Part[] = [];
    const features: Part[] = [];
    for (const [part, content] of fields(bytes, layer)) {
      if (part === LAYER.feature) features.push(content);
      else if (part === LAYER.key) keys.push(textAt(content));
      else if (part === LAYER.value) values.push(content);
    }
    if (!keys.some((key) => shown.has(key))) continue;

    // 2. Which values are names that are shown. A feature's tags are pairs of numbers: a key's and a value's place in
    // those lists.
    const names = new Set<number>();
    for (const feature of features)
      for (const [part, [from, to]] of fields(bytes, feature)) {
        if (part !== FEATURE.tags) continue;
        const read = reader(bytes, from);
        while (read.pos < to) {
          const key = read.varint();
          const value = read.varint();
          if (shown.has(keys[key])) names.add(value);
        }
      }

    // 3. The letters of those.
    for (const name of names)
      if (values[name])
        for (const [part, content] of fields(bytes, values[name]))
          if (part === VALUE.text) letterBlocks(textAt(content), blocks);
  }
}

/* ---------- what to save ---------- */
type Tile = [z: number, x: number, y: number];
/** The tiles to save at one zoom, from x0 to x1 and y0 to y1, and the middle of the area. Up to zoom 13 with one more tile
 *  all round, so that the screen beyond the area's edge isn't blank (at zoom 14 the map then shows the tile of zoom 13, a
 *  little simpler). */
function tilesAt(bounds: Bounds, z: number) {
  const { x0, x1, y0, y1 } = tileRange(bounds, z);
  const more = z < OFFLINE.maxZoom ? 1 : 0;
  const last = 2 ** z - 1;
  return {
    x0: Math.max(0, x0 - more),
    x1: Math.min(last, x1 + more),
    y0: Math.max(0, y0 - more),
    y1: Math.min(last, y1 + more),
    middle: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 },
  };
}
/** The zooms that are saved: 8 to 14. */
const ZOOMS = Array.from({ length: OFFLINE.maxZoom - OFFLINE.minZoom + 1 }, (_, i) => OFFLINE.minZoom + i);
/** The area's tiles, zoom by zoom, the middle first. */
export function areaTiles(bounds: Bounds): Tile[] {
  return ZOOMS.flatMap((z) => {
    const { x0, x1, y0, y1, middle } = tilesAt(bounds, z);
    const tiles: Tile[] = [];
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) tiles.push([z, x, y]);
    const fromMiddle = ([, x, y]: Tile) => Math.hypot(x - middle.x, y - middle.y);
    return tiles.sort((a, b) => fromMiddle(a) - fromMiddle(b));
  });
}
/** How many tiles each zoom has, without listing them (an area can be a whole country). */
const tileCounts = (bounds: Bounds) =>
  ZOOMS.map((z) => {
    const { x0, x1, y0, y1 } = tilesAt(bounds, z);
    return (x1 - x0 + 1) * (y1 - y0 + 1);
  });

/* How big will it be? A zoom 14 tile is 4 KB in the hills and 600 KB in Tokyo, so counting tiles alone was wrong by up to 13
   times. Average KB of a tile at zooms 8 to 14 in a city and in the country (seven areas saved in December 2026), and
   where this area lies between them: from the tiles of it that the map has already shown, else from its size. */
const CITY_KB = [150, 160, 110, 85, 115, 105, 370];
const COUNTRY_KB = [225, 165, 90, 50, 24, 11, 7];
const OTHER_KB = 2700; // letters and icons
const seen = new Map<string, number>(); // "z/x/y" → bytes, of tiles this map has shown
const sum = (numbers: number[]) => numbers.reduce((a, b) => a + b, 0);
/** The average KB of this area's tiles at one zoom, of those that were shown; null when none was. */
function averageSeen(bounds: Bounds, zoom: number) {
  const { x0, x1, y0, y1 } = tileRange(bounds, zoom);
  const sizes: number[] = [];
  for (const [tile, bytes] of seen) {
    const [z, x, y] = tile.split("/").map(Number);
    if (z === zoom && x >= x0 && x <= x1 && y >= y0 && y <= y1) sizes.push(bytes / 1000);
  }
  return sizes.length ? sum(sizes) / sizes.length : null;
}
/** Where the area lies between the country (0) and a city (1, or a little more). lastCount: its tiles at zoom 14. */
function density(bounds: Bounds, lastCount: number) {
  // The zooms that tell most come first.
  for (const zoom of [13, 12, 14, 11]) {
    const average = averageSeen(bounds, zoom);
    if (average === null) continue;
    const country = COUNTRY_KB[zoom - OFFLINE.minZoom];
    const city = CITY_KB[zoom - OFFLINE.minZoom];
    return Math.max(0, Math.min(1.2, Math.log(Math.max(1, average) / country) / Math.log(city / country)));
  }
  return Math.max(0, Math.min(1, 1 - Math.log10(lastCount / 40)));
}
/** The bytes of an area. counts: its tiles at each zoom. */
function estimate(bounds: Bounds, counts: number[]) {
  const dense = density(bounds, counts[counts.length - 1]);
  const tilesKb = counts.map((count, i) => count * COUNTRY_KB[i] * (CITY_KB[i] / COUNTRY_KB[i]) ** dense);
  // × 0.7: what is on screen first is the middle, the densest part. Measured: between 25% too low and 50% too high.
  const kb = OTHER_KB + 0.7 * sum(tilesKb);
  return Math.min(OFFLINE.maxBytes, Math.round(1000 * kb)); // saving stops there
}

type At = { lat?: number | null; lng?: number | null };
/** A box around the places, and about a kilometre more; undefined without any. */
function boundsAround(places: Iterable<At>): Bounds | undefined {
  const spots = [...places].filter(
    (p): p is { lat: number; lng: number } => typeof p.lat === "number" && typeof p.lng === "number",
  );
  if (!spots.length) return undefined;
  const lats = spots.map((p) => p.lat);
  const lngs = spots.map((p) => p.lng);
  const more = 0.01;
  return [
    [Math.min(...lats) - more, Math.min(...lngs) - more],
    [Math.max(...lats) + more, Math.max(...lngs) + more],
  ];
}
/** What "Save for offline" would save. One area for now (config.offline, else a box around the places); none for a trip
 *  with neither. More than OFFLINE.maxTiles tiles: too big to save. */
export function planAreas(places: Iterable<At>, config: { offline?: { bounds: Bounds } | null }): Area[] {
  const bounds = config.offline?.bounds || boundsAround(places);
  if (!bounds) return [];
  const counts = tileCounts(bounds);
  return [{ bounds, tiles: sum(counts), estBytes: estimate(bounds, counts) }];
}
/** Whether what is saved still covers the area (the trip's settings may have changed since). */
export function covers(saved: Saved, area: Area) {
  const [[south, west], [north, east]] = saved.bounds;
  const [[s, w], [n, e]] = area.bounds;
  return s >= south && w >= west && n <= north && e <= east;
}

/* ---------- saving ---------- */
/** What this phone has saved of a trip's map, or null. */
export async function savedMap(id = trip): Promise<Saved | null> {
  if (!id || !supported()) return null;
  try {
    const note = await caches.match(NOTE, { cacheName: cacheName(id) }); // (never creates the cache)
    return await note!.json();
  } catch {
    return null; // nothing saved
  }
}
/** Deletes a trip's saved map (also for a trip this phone lost access to). */
export const removeMap = async (id = trip) => {
  if (id && supported()) await caches.delete(cacheName(id));
};

/** So many milliseconds, unless `signal` says to stop. */
const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      resolve();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
function outOfSpace(): never {
  throw new SaveError("no_space");
}
/** One file into the cache (or found there). null: letters the host has no file for (404), which the phone's own font
 *  draws. Any other file must come: the host answers with a tile even where nothing is, so "no" means that it refuses us
 *  or that the address is wrong, and the map would be blank there. */
async function saveFile(cache: Cache, path: string, signal?: AbortSignal): Promise<ArrayBuffer | null> {
  const hit = await cache.match(key(path));
  if (hit) return hit.arrayBuffer();
  for (let tries = 0; ; tries++) {
    signal?.throwIfAborted();
    const res = await fetchFile(path, signal).catch(() => {
      signal?.throwIfAborted();
      return { status: 0, buf: null, type: "" };
    });
    if (res.buf) {
      await cache
        .put(key(path), new Response(res.buf.slice(0), { headers: { "content-type": res.type } }))
        .catch(outOfSpace);
      return res.buf;
    }
    if (res.status === 404 && path.startsWith("font/")) return null;
    if (tries === 2) throw new SaveError(res.status ? "refused" : "offline");
    await wait(tries ? 5000 : 1000, signal);
  }
}
/** Saves an area's tiles, and the letters and icons they need. Files already saved are not fetched again, so after a break
 *  it goes on where it stopped. Throws SaveError, or the signal's reason when stopped. */
export async function saveArea(
  area: Area,
  onProgress: (p: Progress) => void = () => {},
  signal?: AbortSignal,
  lang = "en",
): Promise<void> {
  const id = trip;
  if (!OFFLINE_RULES.allowed || !id || !supported()) throw new SaveError("unsupported");
  if (area.tiles > OFFLINE_RULES.maxTiles) throw new SaveError("too_big");
  // One save at a time on this phone, whatever tab or trip it is for: the limit of 4 requests is for all of them.
  if (!navigator.locks) return save(id, area, onProgress, signal, lang);
  return navigator.locks.request("tm-map-save", { ifAvailable: true }, (lock) => {
    if (!lock) throw new SaveError("busy");
    return save(id, area, onProgress, signal, lang);
  });
}
/** A city's biggest files, in bytes. */
const BIG_FILE = 600_000;
/** Left free by the tiles for the letters, which come after them. */
const ROOM_FOR_LETTERS = 4_500_000;
/** After so many files it is written down how far the save is. */
const NOTE_EVERY = 40;
/** saveArea, once nothing speaks against it. id: the trip it is for (another one may be opened meanwhile). */
async function save(
  id: string,
  area: Area,
  onProgress: (p: Progress) => void,
  signal: AbortSignal | undefined,
  lang: string,
) {
  const cache = await caches.open(cacheName(id)).catch(() => null);
  if (!cache) throw new SaveError("unsupported");
  const before = (await savedMap(id))?.bytes ?? 0; // still here until this save is complete
  const { maxBytes, parallel } = OFFLINE_RULES;
  const keep = new Set<string>([NOTE]);
  const letters = new Set([0, 1, 0x20, 0x25]); // Latin, Latin Extended, punctuation, and the ▲ of a peak
  const tiles = areaTiles(area.bounds);
  const counts = { done: 0, total: tiles.length + 4 + letters.size * FONTS.length, bytes: 0 };
  let full = true;
  /** Also finds out whether the map was removed meanwhile (in another tab, or by signing out): what is saved then is lost. */
  const note = async (state: Saved["state"]) => {
    if (!(await caches.has(cacheName(id)))) throw new SaveError("removed");
    await cache
      .put(
        NOTE,
        Response.json({
          state,
          bounds: area.bounds,
          tiles: area.tiles,
          bytes: state === "partial" ? Math.max(before, counts.bytes) : counts.bytes,
          full,
          at: Date.now(),
        } satisfies Saved),
      )
      .catch(outOfSpace);
  };

  /** A few at a time. `room`: bytes to leave free for what comes after; false when it ran out of the limit. */
  const saveAll = async (paths: string[], room: number, each?: (buf: ArrayBuffer) => void) => {
    let next = 0;
    let fits = true;
    let failed: unknown;
    await Promise.all(
      Array.from({ length: parallel }, async () => {
        while (next < paths.length && fits && failed === undefined) {
          // Stop while there is still room for the files under way.
          if (counts.bytes + room + parallel * BIG_FILE > maxBytes) {
            fits = false;
            return;
          }
          const path = paths[next++];
          try {
            const buf = await saveFile(cache, path, signal);
            keep.add(key(path));
            if (buf) {
              counts.bytes += buf.byteLength;
              each?.(buf);
            }
          } catch (e) {
            failed ??= e ?? new Error("stopped");
            return;
          }
          counts.done++;
          onProgress({ ...counts });
          if (counts.done % NOTE_EVERY === 0)
            await note("partial").catch((e) => {
              failed ??= e;
            });
        }
      }),
    );
    if (failed !== undefined) throw failed;
    return fits;
  };

  signal?.throwIfAborted();
  await note("partial");
  try {
    await saveAll(
      [".json", ".png", "@2x.json", "@2x.png"].map((end) => `sprite/ofm${end}`),
      0,
    );
    full = await saveAll(
      tiles.map((tile) => `t/${tile.join("/")}`),
      ROOM_FOR_LETTERS,
      (buf) => scanTile(buf, letters, lang),
    );
    const files = FONTS.flatMap((font) =>
      [...letters].map((block) => `font/${font}/${block * 256}-${block * 256 + 255}`),
    );
    counts.total = counts.done + files.length;
    full = (await saveAll(files, 0)) && full;
  } catch (e) {
    await note("partial").catch(() => {});
    throw e;
  }
  // Left from an area that was saved before.
  for (const req of await cache.keys()) {
    const path = decodeURI(new URL(req.url).pathname);
    if (!keep.has(path)) await cache.delete(req);
  }
  await note("saved");
}
