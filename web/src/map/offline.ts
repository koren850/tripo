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
  const c = new AbortController();
  const stop = () => c.abort(signal?.reason);
  const timer = setTimeout(() => c.abort(new Error("timeout")), ms);
  if (signal?.aborted) stop();
  signal?.addEventListener("abort", stop);
  try {
    const res = await fetch(url, { signal: c.signal });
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
      url: get(TILE_JSON, 20_000).then((r) => {
        const url = r.buf && JSON.parse(new TextDecoder().decode(r.buf)).tiles?.[0];
        if (typeof url !== "string") throw new Error(`tile address: ${r.status}`);
        return url;
      }),
    };
    template = mine;
    mine.url.catch(() => {
      if (template === mine) template = null;
    }); // the next tile asks again
  }
  return template.url;
}
async function fetchFile(path: string, signal?: AbortSignal) {
  const [kind, ...rest] = path.split("/");
  if (kind === "font" || kind === "sprite") return get(fileUrl(kind, rest.join("/")), 30_000, signal);
  const tile = async () => {
    const t = await tileTemplate();
    return get(t.replace("{z}", rest[0]).replace("{x}", rest[1]).replace("{y}", rest[2]), 30_000, signal);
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
function* fields(u8: Uint8Array, from = 0, to = u8.length): Generator<[number, number, number]> {
  let i = from;
  const varint = () => {
    let v = 0;
    let m = 1;
    let b;
    do {
      b = u8[i++];
      v += (b & 127) * m;
      m *= 128;
    } while (b & 128);
    return v;
  };
  while (i < to) {
    const tag = varint();
    const no = Math.floor(tag / 8);
    const wire = tag & 7;
    if (wire === 0) varint();
    else if (wire === 1) i += 8;
    else if (wire === 5) i += 4;
    else if (wire === 2) {
      const len = varint();
      yield [no, i, i + len];
      i += len;
    } else return;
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
  const u8 = new Uint8Array(buf);
  const dec = new TextDecoder();
  const shown = new Set(["name", "name:latin", `name:${lang}`, "ref"]);
  for (const [a, s, e] of fields(u8)) {
    if (a !== 3) continue; // a layer
    const keys: string[] = [];
    const values: [number, number][] = [];
    const features: [number, number][] = [];
    const use = new Set<number>();
    for (const [b, s2, e2] of fields(u8, s, e)) {
      if (b === 2) features.push([s2, e2]);
      else if (b === 3) keys.push(dec.decode(u8.subarray(s2, e2)));
      else if (b === 4) values.push([s2, e2]);
    }
    if (!keys.some((k) => shown.has(k))) continue;
    for (const [s2, e2] of features)
      for (const [c, s3, e3] of fields(u8, s2, e2)) {
        if (c !== 2) continue; // its tags: pairs of (key, value)
        let i = s3;
        const next = () => {
          let v = 0;
          let m = 1;
          let b;
          do {
            b = u8[i++];
            v += (b & 127) * m;
            m *= 128;
          } while (b & 128);
          return v;
        };
        while (i < e3) {
          const k = next();
          const v = next();
          if (shown.has(keys[k])) use.add(v);
        }
      }
    for (const v of use)
      if (values[v])
        for (const [c, s3, e3] of fields(u8, ...values[v]))
          if (c === 1) letterBlocks(dec.decode(u8.subarray(s3, e3)), blocks);
  }
}

/* ---------- what to save ---------- */
type Tile = [z: number, x: number, y: number];
/** The area's tiles, zoom 8 to 14, the middle first. Up to zoom 13 with one more tile all round, so that the screen beyond
 *  the area's edge isn't blank (at zoom 14 the map then shows the tile of zoom 13, a little simpler). */
export function areaTiles(bounds: Bounds): Tile[] {
  const out: Tile[] = [];
  for (let z = OFFLINE.minZoom; z <= OFFLINE.maxZoom; z++) {
    const r = tileRange(bounds, z);
    const pad = z < OFFLINE.maxZoom ? 1 : 0;
    const max = 2 ** z - 1;
    const mx = (r.x0 + r.x1) / 2;
    const my = (r.y0 + r.y1) / 2;
    const level: Tile[] = [];
    for (let x = Math.max(0, r.x0 - pad); x <= Math.min(max, r.x1 + pad); x++)
      for (let y = Math.max(0, r.y0 - pad); y <= Math.min(max, r.y1 + pad); y++) level.push([z, x, y]);
    out.push(...level.sort((a, b) => Math.hypot(a[1] - mx, a[2] - my) - Math.hypot(b[1] - mx, b[2] - my)));
  }
  return out;
}
/** Tiles of each zoom, without listing them (an area can be a whole country). */
function tileCounts(bounds: Bounds) {
  const out: number[] = [];
  for (let z = OFFLINE.minZoom; z <= OFFLINE.maxZoom; z++) {
    const r = tileRange(bounds, z);
    const pad = z < OFFLINE.maxZoom ? 1 : 0;
    const max = 2 ** z - 1;
    out.push(
      (Math.min(max, r.x1 + pad) - Math.max(0, r.x0 - pad) + 1) *
        (Math.min(max, r.y1 + pad) - Math.max(0, r.y0 - pad) + 1),
    );
  }
  return out;
}
/* How big will it be? A zoom 14 tile is 4 KB in the hills and 600 KB in Tokyo, so counting tiles alone was wrong by up to 13
   times. Average KB of a tile at zooms 8 to 14 in a city and in the country (seven areas saved in December 2026), and
   where this area lies between them: from the tiles of it that the map has already shown, else from its size. */
const CITY_KB = [150, 160, 110, 85, 115, 105, 370];
const COUNTRY_KB = [225, 165, 90, 50, 24, 11, 7];
const OTHER_KB = 2700;
const seen = new Map<string, number>(); // "z/x/y" → bytes, of tiles this map has shown
function density(bounds: Bounds, zoom14: number) {
  for (const z of [13, 12, 14, 11]) {
    const r = tileRange(bounds, z);
    const sizes: number[] = [];
    for (const [k, n] of seen) {
      const [tz, x, y] = k.split("/").map(Number);
      if (tz === z && x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) sizes.push(n / 1000);
    }
    if (!sizes.length) continue;
    const i = z - OFFLINE.minZoom;
    const kb = Math.max(1, sizes.reduce((a, b) => a + b, 0) / sizes.length);
    return Math.max(0, Math.min(1.2, Math.log(kb / COUNTRY_KB[i]) / Math.log(CITY_KB[i] / COUNTRY_KB[i])));
  }
  return Math.max(0, Math.min(1, 1 - Math.log10(zoom14 / 40)));
}
function estimate(bounds: Bounds, counts: number[]) {
  const d = density(bounds, counts[counts.length - 1]);
  // × 0.7: what is on screen first is the middle, the densest part. Measured: between 25% too low and 50% too high.
  const kb =
    OTHER_KB + 0.7 * counts.reduce((sum, n, i) => sum + n * COUNTRY_KB[i] * (CITY_KB[i] / COUNTRY_KB[i]) ** d, 0);
  return Math.min(OFFLINE.maxBytes, Math.round(1000 * kb)); // saving stops there
}

type At = { lat?: number | null; lng?: number | null };
const inside = ([[s, w], [n, e]]: Bounds, [[S, W], [N, E]]: Bounds) => s >= S && w >= W && n <= N && e <= E;
/** What "Save for offline" would save. One area for now (config.offline, else a box around the places); none for a trip
 *  with neither. More than OFFLINE.maxTiles tiles: too big to save. */
export function planAreas(places: Iterable<At>, config: { offline?: { bounds: Bounds } | null }): Area[] {
  let bounds = config.offline?.bounds;
  if (!bounds) {
    const ps = [...places].filter(
      (p): p is { lat: number; lng: number } => typeof p.lat === "number" && typeof p.lng === "number",
    );
    if (!ps.length) return [];
    const lat = ps.map((p) => p.lat);
    const lng = ps.map((p) => p.lng);
    const pad = 0.01; // about a kilometre
    bounds = [
      [Math.min(...lat) - pad, Math.min(...lng) - pad],
      [Math.max(...lat) + pad, Math.max(...lng) + pad],
    ];
  }
  const counts = tileCounts(bounds);
  return [{ bounds, tiles: counts.reduce((a, b) => a + b, 0), estBytes: estimate(bounds, counts) }];
}
/** Whether what is saved still covers the area (the trip's settings may have changed since). */
export const covers = (saved: Saved, area: Area) => inside(area.bounds, saved.bounds);

/* ---------- saving ---------- */
/** What this phone has saved of a trip's map, or null. */
export async function savedMap(id = trip): Promise<Saved | null> {
  if (!id || !supported()) return null;
  try {
    return await (await caches.match(NOTE, { cacheName: cacheName(id) }))!.json();
  } catch {
    return null;
  } // (never creates the cache)
}
/** Deletes a trip's saved map (also for a trip this phone lost access to). */
export const removeMap = async (id = trip) => {
  if (id && supported()) await caches.delete(cacheName(id));
};

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((ok, no) => {
    const stop = () => {
      clearTimeout(t);
      no(signal!.reason);
    };
    const t = setTimeout(() => {
      signal?.removeEventListener("abort", stop);
      ok();
    }, ms);
    signal?.addEventListener("abort", stop, { once: true });
  });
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

  /** One file into the cache (or found there). null: letters the host has no file for (404), which the phone's own font
   *  draws. Any other file must come: the host answers with a tile even where nothing is, so "no" means that it refuses us
   *  or that the address is wrong, and the map would be blank there. */
  const one = async (path: string): Promise<ArrayBuffer | null> => {
    const hit = await cache.match(key(path));
    if (hit) return hit.arrayBuffer();
    for (let tries = 0; ; tries++) {
      signal?.throwIfAborted();
      const res = await fetchFile(path, signal).catch((e) => {
        signal?.throwIfAborted();
        return { status: 0, buf: null, type: "", why: e };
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
  };
  /** A few at a time. `room`: bytes to leave free for what comes after; false when it ran out of the limit. */
  const run = async (paths: string[], room: number, each?: (buf: ArrayBuffer) => void) => {
    let i = 0;
    let fits = true;
    let failed: unknown;
    await Promise.all(
      Array.from({ length: parallel }, async () => {
        while (i < paths.length && fits && failed === undefined) {
          // Stop while there is still room for the files under way (a city's biggest are about 600 KB).
          if (counts.bytes + room + parallel * 600_000 > maxBytes) {
            fits = false;
            return;
          }
          const path = paths[i++];
          try {
            const buf = await one(path);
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
          if (counts.done % 40 === 0)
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
    await run(
      [".json", ".png", "@2x.json", "@2x.png"].map((x) => `sprite/ofm${x}`),
      0,
    );
    full = await run(
      tiles.map((t) => `t/${t.join("/")}`),
      4_500_000,
      (buf) => scanTile(buf, letters, lang),
    );
    const files = FONTS.flatMap((f) => [...letters].map((b) => `font/${f}/${b * 256}-${b * 256 + 255}`));
    counts.total = counts.done + files.length;
    full = (await run(files, 0)) && full;
  } catch (e) {
    await note("partial").catch(() => {});
    throw e;
  }
  // Left from an area that was saved before.
  for (const req of await cache.keys()) {
    const p = decodeURI(new URL(req.url).pathname);
    if (!keep.has(p)) await cache.delete(req);
  }
  await note("saved");
}
function outOfSpace(): never {
  throw new SaveError("no_space");
}
