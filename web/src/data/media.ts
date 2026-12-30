// Photos: making and sending new ones, and keeping the trip's photos on this phone for offline use.
// A photo's address never changes (a new photo gets a new id), so a saved copy is always right. The service worker shows
// them from the same cache, and adds the ones that are looked at.
import { t } from "../i18n";
import { photoIdOf } from "../lib/links";
import { api, local, photoCache } from "./here";
import { useApp } from "./store";
import * as box from "./outbox";

const url = (id: string) => api(`blob/${id}`);

/* ---------- a new photo ---------- */
/** The picture in a file, ready to be drawn. */
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file);
  } catch {
    /* older Safari: fall back to an <img> */
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
/** Resized to fit `max` px, as WebP (much smaller than JPEG at the same look); browsers that can't write WebP give JPEG. */
async function encode(src: ImageBitmap | HTMLImageElement, max: number, quality: number): Promise<Blob> {
  const width = "naturalWidth" in src ? src.naturalWidth : src.width;
  const height = "naturalHeight" in src ? src.naturalHeight : src.height;
  const scale = Math.min(1, max / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext("2d")!.drawImage(src, 0, 0, canvas.width, canvas.height);
  const as = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, quality));
  let blob = await as("image/webp");
  if (!blob || blob.type !== "image/webp") blob = await as("image/jpeg"); // (asked for WebP, got PNG: no WebP encoder)
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error("encode");
  return blob;
}
/** Send a photo; answers its id. Needs a connection. Error code: "offline", "unreadable" (HEIC, in most browsers), or the
 *  server's ("too_large", "quota"…). */
export async function uploadPhoto(file: File): Promise<string> {
  if (!navigator.onLine) throw Object.assign(new Error("offline"), { code: "offline" });
  const img = await decode(file).catch(() => {
    throw Object.assign(new Error("unreadable"), { code: "unreadable" });
  }); // decoded once, drawn twice (less memory on iPhones)
  const full = await encode(img, 1600, 0.82);
  const small = await encode(img, 256, 0.75);
  if ("close" in img) img.close();
  const fd = new FormData();
  fd.append("full", new File([full], "full", { type: full.type }));
  fd.append("small", new File([small], "small", { type: small.type }));
  const r = await fetch(api("upload"), {
    method: "POST",
    body: fd,
    credentials: "same-origin",
    signal: AbortSignal.timeout(120_000), // (the form can't be saved while this runs)
  });
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.id) {
    const code = j?.error || (r.status === 413 ? "too_large" : "failed");
    throw Object.assign(new Error(code), { code });
  }
  if (!gone())
    try {
      // it is here already: no need to fetch it back
      const cache = await caches.open(photoCache());
      await Promise.all([cache.put(url(j.id), new Response(full)), cache.put(url(`${j.id}-s`), new Response(small))]);
    } catch {}
  return j.id as string;
}

/* ---------- the trip's photos, offline ---------- */
type Pictured = { img?: unknown; imgs?: unknown };
const idsOf = (values: unknown[]) => values.flatMap((value) => photoIdOf(value) || []);
/** The photos to keep, in the order to fetch them: the small ones first (the list is usable at once), then each place's
 *  main photo. The gallery's full ones are kept once looked at. */
export function photosToKeep(places: Iterable<Pictured>): string[] {
  const all = [...places];
  const main = idsOf(all.map((p) => p.img));
  const gallery = idsOf(all.flatMap((p) => (Array.isArray(p.imgs) ? p.imgs : [])));
  return [...new Set([...[...main, ...gallery].map((id) => `${id}-s`), ...main])];
}

let pack = 200; // photos asked for at once; an answer holds about 4 MB of them. Fewer after one that took too long
const DAY = 86_400_000;
/** The trip is over on this phone: nothing of it may be fetched or kept any more. */
const gone = () => {
  const s = useApp.getState();
  return s.signedOut || s.deleted;
};
/** Photos the trip doesn't have (id → when it said so): asked for again a day later, not at every start. */
const missing = (): Record<string, number> => {
  try {
    return JSON.parse(local.get("nophoto") || "{}") || {};
  } catch {
    return {};
  }
};

/** How a look ended: all are here, some are still to come, the phone has no room, or the person doesn't want them now. */
type End = "all" | "later" | "full" | "no";
/** Drop the photos in the cache that no place and no waiting or refused edit shows any more. */
async function dropUnused(cache: Cache, have: Set<string>, places: unknown[]) {
  const { ops, rejected } = await box.snapshot();
  const used = new Set(JSON.stringify([places, ops, rejected]).match(/[0-9a-f]{32}/g));
  for (const id of have) if (!used.has(id.slice(0, 32))) await cache.delete(url(id));
}
/** One answer with several photos (unpack in lib/archive.ts takes it apart). */
async function fetchPack(ids: string[]): Promise<ArrayBuffer> {
  const r = await fetch(api("pack"), {
    method: "POST",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ids }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(String(r.status));
  return r.arrayBuffer();
}
/** Fetch what isn't here yet, in packs, and drop what no place shows any more. got: how many files came. */
async function savePhotos(): Promise<{ got: number; end: End }> {
  const places = [...useApp.getState().places.values()];
  const want = photosToKeep(places);
  const cache = await caches.open(photoCache()); // also when nothing may be fetched: from now on what is looked at is kept
  const have = new Set((await cache.keys()).map((r) => new URL(r.url).pathname.split("/").pop()!));
  const none = missing();
  const now = Date.now();
  for (const id of Object.keys(none)) if (!(now - none[id] < DAY)) delete none[id];
  // Never from an empty or old list: only what the server's own list has said today.
  if (places.length && useApp.getState().lastSync) await dropUnused(cache, have, places);
  const all = want.filter((id) => !have.has(id) && !none[id]);
  if (!all.length) return { got: 0, end: "all" };
  if (!mayDownload()) return { got: 0, end: "no" };
  const { unpack } = await import("../../../lib/archive.ts");
  let got = 0;
  let end = "all" as End;
  // All the small ones first, then the photos themselves: a small one can turn out to be the photo itself.
  let todo = all.filter((id) => id.endsWith("-s"));
  const rest = new Set(all.filter((id) => !id.endsWith("-s")));
  const worker = async () => {
    while (todo.length && end === "all" && !gone()) {
      const ids = todo.splice(0, pack);
      try {
        const items = unpack(await fetchPack(ids));
        const asked = new Set(ids);
        if (!items.length) throw new Error("empty");
        for (const { head, bytes } of items) {
          if (!asked.delete(head.id)) continue;
          if (head.missing) {
            none[head.id] = now;
            continue;
          }
          if (gone()) return;
          // One without a small version came whole: that is the photo itself, which needn't be fetched again.
          const itself = head.id.slice(0, 32);
          const names = head.whole && rest.has(itself) ? [head.id, itself] : [head.id];
          try {
            for (const name of names)
              await cache.put(url(name), new Response(bytes, { headers: { "content-type": head.type } }));
          } catch {
            end = "full";
            return;
          }
          got++;
          for (const name of names) rest.delete(name);
        }
        todo.unshift(...asked); // didn't fit in this answer: the next one
      } catch (e) {
        // offline, or the connection dropped or is slow
        if (end === "all") end = "later";
        // (only then: many small requests use up the free plan)
        if ((e as Error)?.name === "TimeoutError") pack = Math.min(pack, Math.max(10, ids.length >> 2));
      }
    }
  };
  await Promise.all([worker(), worker()]);
  if (end === "all") {
    todo = [...rest];
    await Promise.all([worker(), worker()]);
  }
  if (!gone()) local.set("nophoto", JSON.stringify(none));
  return { got, end };
}

/** The first download on mobile data: only when the person agrees, asked once. */
function mayDownload() {
  const connection = (navigator as any).connection;
  if (connection?.saveData) return false;
  if (connection?.type !== "cellular" || local.get("offline") === "1") return true;
  const said = local.get("cellularOk");
  if (said) return said === "1";
  const ok = confirm(
    t(
      "Save all the trip’s photos on this device for offline use? It’s a large download on mobile data. (It happens by itself on Wi-Fi.)",
    ),
  );
  local.set("cellularOk", ok ? "1" : "0");
  return ok;
}
/** One look at the photos. Answers whether to try again in a while. */
async function run(): Promise<boolean> {
  const st = useApp.getState();
  // (During an import the server doesn't have the photos yet. The end of the import brings us back.)
  if (gone() || !st.loaded || st.importing || !navigator.onLine) return false;
  // One tab at a time does this for the trip. That one may be closed half-way.
  const { got, end } = navigator.locks
    ? await navigator.locks.request(photoCache(), { ifAvailable: true }, async (l) =>
        l ? savePhotos() : { got: 0, end: "later" as End },
      )
    : await savePhotos();
  if (gone()) return false;
  if (end !== "all" || !got) return end === "later"; // (nothing came: the first download, which asks on mobile data, may be still ahead)
  local.set("offline", "1");
  useApp.setState({}); // (nobody asked for them, so no message: map/OfflinePanel.tsx says it)
  return false;
}

/** Keep the photos up to date while the app is open: after the start (later.ts says when that is over), when places change, back online or on Wi-Fi, and
 *  after a break again, first a minute later and then less and less often. */
export function keepPhotos() {
  if (!("caches" in window)) return;
  let timer: number | undefined;
  let busy = false;
  let again = false;
  let wait = 60_000;
  const go = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    const later = await run().catch(() => false);
    busy = false;
    if (again) {
      again = false;
      soon();
    } else if (later) {
      soon(wait);
      wait = Math.min(wait * 2, 30 * 60_000);
    } else wait = 60_000;
  };
  // A burst of changes: once, after it.
  const soon = (ms = 20_000) => {
    clearTimeout(timer);
    timer = window.setTimeout(go, ms);
  };
  let last = ""; // the photos that were wanted at the last look
  const look = (ms?: number) => {
    const s = useApp.getState();
    const list = s.loaded ? photosToKeep(s.places.values()).join() : "";
    if (list && list !== last) {
      last = list;
      soon(ms);
    }
  };
  look(3000); // not during start-up
  useApp.subscribe((s, was) => {
    if (s.places !== was.places || s.loaded !== was.loaded) look(last ? undefined : 3000);
    if (was.importing && !s.importing) soon(5000);
  });
  addEventListener("online", () => soon(5000));
  // From mobile data to Wi-Fi: a phone doesn't always say "online" then. (It says "change" also for another speed.)
  const connection = (navigator as any).connection;
  let type = connection?.type;
  connection?.addEventListener?.("change", () => {
    if (connection.type !== type) {
      type = connection.type;
      soon(5000);
    }
  });
}
