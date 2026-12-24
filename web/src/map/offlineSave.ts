// Saving an area of the map on this phone, within OpenFreeMap's terms (https://openfreemap.org/tos/): started by the person,
// at most 3,000 tiles and 50 MB, at most 4 requests at a time. A save that stops half-way keeps its files, and saving again
// goes on from there.
import { FONTS, OFFLINE_RULES } from "./provider";
import { NOTE, cacheName, fetchFile, key, mapTrip, savedMap, supported, type Saved } from "./mapFiles";
import { areaTiles, type Area } from "./offlinePlan";
import { scanTile } from "./tileLetters";

/** How far a save is: files, and bytes so far. */
export type Progress = { done: number; total: number; bytes: number };
/** Why the map was not saved, or not all of it. */
export class SaveError extends Error {
  code: "too_big" | "busy" | "no_space" | "offline" | "refused" | "unsupported" | "removed";
  constructor(code: SaveError["code"]) {
    super(code);
    this.code = code;
  }
}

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
  const id = mapTrip();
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
/** The icons of the map's style. */
const ICONS = [".json", ".png", "@2x.json", "@2x.png"].map((end) => `sprite/ofm${end}`);
/** The letter blocks every map needs: Latin, Latin Extended, punctuation, and the ▲ of a peak. */
const LETTERS = [0, 1, 0x20, 0x25];
const letterFiles = (blocks: Set<number>) =>
  FONTS.flatMap((font) => [...blocks].map((block) => `font/${font}/${block * 256}-${block * 256 + 255}`));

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
  const letters = new Set(LETTERS);
  const tiles = areaTiles(area.bounds).map((tile) => `t/${tile.join("/")}`);
  const counts = { done: 0, total: ICONS.length + tiles.length + letterFiles(letters).length, bytes: 0 };
  let full = true;

  /** Writes down how far it is. Also finds out whether the map was removed meanwhile (in another tab, or by signing out):
   *  what is saved then is lost. */
  const writeNote = async (state: Saved["state"]) => {
    if (!(await caches.has(cacheName(id)))) throw new SaveError("removed");
    const note: Saved = {
      state,
      bounds: area.bounds,
      tiles: area.tiles,
      bytes: state === "partial" ? Math.max(before, counts.bytes) : counts.bytes,
      full,
      at: Date.now(),
    };
    // (Not Response.json(): Safari has it only since version 17.)
    const file = new Response(JSON.stringify(note), { headers: { "content-type": "application/json" } });
    await cache.put(NOTE, file).catch(outOfSpace);
  };
  /** Saves one file and counts it. Gives back what is in it, if there is such a file. */
  const saveAndCount = async (path: string) => {
    const buf = await saveFile(cache, path, signal);
    keep.add(key(path));
    counts.bytes += buf?.byteLength ?? 0;
    counts.done++;
    return buf;
  };
  /** Saves these files, a few at a time. room: bytes to leave free for what comes after. each: gets what is in every file.
   *  false when it stopped at the limit of bytes. */
  const pool = async (paths: string[], room: number, each?: (buf: ArrayBuffer) => void) => {
    let next = 0;
    let fits = true;
    let failed: unknown;
    const worker = async () => {
      while (next < paths.length && fits && failed === undefined) {
        // Stop while there is still room for the files under way.
        fits = counts.bytes + room + parallel * BIG_FILE <= maxBytes;
        if (!fits) return;
        try {
          const buf = await saveAndCount(paths[next++]);
          if (buf) each?.(buf);
          onProgress({ ...counts });
          if (counts.done % NOTE_EVERY === 0) await writeNote("partial");
        } catch (e) {
          failed ??= e ?? new Error("stopped");
        }
      }
    };
    await Promise.all(Array.from({ length: parallel }, worker));
    if (failed !== undefined) throw failed;
    return fits;
  };

  const saveIcons = () => pool(ICONS, 0);
  const saveTiles = () => pool(tiles, ROOM_FOR_LETTERS, (buf) => scanTile(buf, letters, lang)); // (finds the letters)
  const saveLetters = () => {
    const files = letterFiles(letters);
    counts.total = counts.done + files.length;
    return pool(files, 0);
  };
  /** What is left from an area that was saved before. */
  const dropTheRest = async () => {
    for (const request of await cache.keys())
      if (!keep.has(decodeURI(new URL(request.url).pathname))) await cache.delete(request);
  };

  signal?.throwIfAborted();
  await writeNote("partial");
  try {
    await saveIcons();
    const allTiles = await saveTiles();
    full = allTiles; // (the note of a save that breaks off during the letters says so too)
    full = (await saveLetters()) && allTiles;
  } catch (e) {
    await writeNote("partial").catch(() => {});
    throw e;
  }
  await dropTheRest();
  await writeNote("saved");
}
