// One file of the map (a tile, letters, icons): from this phone's saved copy, else from the map host. And what this phone
// has saved: one cache per trip, with a note in it of what it holds. The names and the note stay as they are, or a map
// that somebody saved would no longer be found.
import type { Bounds } from "../../../lib/geo.ts";
import { tileSeen } from "./offlinePlan";
import { PROVIDER, TILE_JSON, fileUrl } from "./provider";

/** full: false when the edges have no street detail, because the area would have gone over the limit. */
export type Saved = {
  state: "partial" | "saved";
  bounds: Bounds;
  tiles: number;
  bytes: number;
  full: boolean;
  at: number;
};

let trip: string | null = null;
/** Which trip's saved map to read and write: called before the first render. Until then nothing is saved or read back, so
 *  that a forgotten call can't mix the maps of two trips, or leave one behind when the phone signs out. */
export const setMapTrip = (id: string) => {
  trip = id || null;
};
/** Which trip that is. */
export const mapTrip = () => trip;
/** The name of a trip's saved map among the browser's caches. */
export const cacheName = (id: string) => `tm-map-${id}`;
/** Whether this browser can keep files at all. */
export const supported = () => typeof caches !== "undefined"; // (only over https)
// The addresses in the cache never carry OpenFreeMap's version (its tiles' real addresses change with every new planet),
// so a saved tile is still found after they publish a new one.
const ROOT = "/__map/";
/** Where the note of what is saved lies. */
export const NOTE = `${ROOT}saved`;
/** Where a file of the map lies in the cache. */
export const key = (path: string) => `${ROOT}${PROVIDER}/${path}`;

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
export async function fetchFile(path: string, signal?: AbortSignal) {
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
  if (path.startsWith("t/")) tileSeen(path.slice(2), res.buf.byteLength);
  return res.buf;
}

/* ---------- what is saved ---------- */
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
