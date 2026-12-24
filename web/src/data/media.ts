// Photos: making and sending new ones, and keeping the trip's photos on this phone for offline use.
// A photo's address never changes (a new photo gets a new id), so a saved copy is always right. The service worker shows
// them from the same cache, and adds the ones that are looked at.
import { t, tn } from "../i18n";
import { api, local, photoCache } from "./here";
import { useApp } from "./store";
import * as box from "./outbox";

const url = (id: string) => api(`blob/${id}`);

/* ---------- a new photo ---------- */
async function decode(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try { return await createImageBitmap(file); } catch { /* older Safari: fall back to an <img> */ }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}
/** Resized to fit `max` px, as WebP (much smaller than JPEG at the same look); browsers that can't write WebP give JPEG. */
function encode(src: ImageBitmap | HTMLImageElement, max: number, q: number): Promise<Blob> {
  const w = "naturalWidth" in src ? src.naturalWidth : src.width, h = "naturalHeight" in src ? src.naturalHeight : src.height;
  const s = Math.min(1, max / Math.max(w, h));
  const c = document.createElement("canvas");
  c.width = Math.round(w * s); c.height = Math.round(h * s);
  c.getContext("2d")!.drawImage(src, 0, 0, c.width, c.height);
  const as = (type: string) => new Promise<Blob | null>((res) => c.toBlob(res, type, q));
  return (async () => {
    let b = await as("image/webp");
    if (!b || b.type !== "image/webp") b = await as("image/jpeg"); // (asked for WebP, got PNG: no WebP encoder)
    c.width = c.height = 0;
    if (!b) throw new Error("encode");
    return b;
  })();
}
/** Send a photo; answers its id. Needs a connection. Error code: "offline", or the server's ("too_large", "quota"…). */
export async function uploadPhoto(file: File): Promise<string> {
  if (!navigator.onLine) throw Object.assign(new Error("offline"), { code: "offline" });
  const img = await decode(file); // decoded once, drawn twice (less memory on iPhones)
  const full = await encode(img, 1600, 0.82), small = await encode(img, 256, 0.75);
  if ("close" in img) img.close();
  const fd = new FormData();
  fd.append("full", new File([full], "full", { type: full.type }));
  fd.append("small", new File([small], "small", { type: small.type }));
  const r = await fetch(api("upload"), { method: "POST", body: fd, credentials: "same-origin", signal: AbortSignal.timeout(120_000) }); // (the form can't be saved while this runs)
  const j = await r.json().catch(() => null);
  if (!r.ok || !j?.id) { const code = j?.error || (r.status === 413 ? "too_large" : "failed"); throw Object.assign(new Error(code), { code }); }
  try { // it is here already: no need to fetch it back
    const c = await caches.open(photoCache());
    await Promise.all([c.put(url(j.id), new Response(full)), c.put(url(`${j.id}-s`), new Response(small))]);
  } catch {}
  return j.id as string;
}

/* ---------- the trip's photos, offline ---------- */
const ASSET = /^asset:([0-9a-f]{32})$/;
type Pictured = { img?: unknown; imgs?: unknown };
const idsOf = (values: unknown[]) => values.flatMap((v) => (typeof v === "string" && ASSET.exec(v)?.[1]) || []);
/** The photos to keep, in the order to fetch them: the small ones first (the list is usable at once), then each place's
 *  main photo. The gallery's full ones are kept once looked at. */
export function photosToKeep(places: Iterable<Pictured>): string[] {
  const all = [...places], main = idsOf(all.map((p) => p.img)), gallery = idsOf(all.flatMap((p) => (Array.isArray(p.imgs) ? p.imgs : [])));
  return [...new Set([...[...main, ...gallery].map((id) => `${id}-s`), ...main])];
}

const PACK = 200; // photos asked for at once; an answer holds about 4 MB of them
const DAY = 86_400_000;
const gone = () => { const s = useApp.getState(); return s.signedOut || s.deleted; };
/** Photos the trip doesn't have (id → when it said so): asked for again a day later, not at every start. */
const missing = (): Record<string, number> => { try { return JSON.parse(local.get("nophoto") || "{}") || {}; } catch { return {}; } };

/** Fetch what isn't here yet, in packs, and drop what no place shows any more. Answers how many came. */
async function savePhotos(): Promise<number> {
  const places = [...useApp.getState().places.values()], want = photosToKeep(places);
  const c = await caches.open(photoCache());
  const have = new Set((await c.keys()).map((r) => new URL(r.url).pathname.split("/").pop()!));
  const none = missing(), now = Date.now();
  for (const id of Object.keys(none)) if (!(now - none[id] < DAY)) delete none[id];
  // Never from an empty or old list: only what the server's own list has said today.
  if (places.length && useApp.getState().lastSync) {
    const { ops, rejected } = await box.snapshot(), used = new Set(JSON.stringify([places, ops, rejected]).match(/[0-9a-f]{32}/g));
    for (const id of have) if (!used.has(id.slice(0, 32))) await c.delete(url(id));
  }
  const todo = want.filter((id) => !have.has(id) && !none[id]);
  if (!todo.length) return 0;
  const { unpack } = await import("../../../lib/archive.js");
  let got = 0, stop = false;
  const worker = async () => {
    while (todo.length && !stop && !gone()) {
      const ids = todo.splice(0, PACK);
      try {
        const r = await fetch(api("pack"), { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids }), signal: AbortSignal.timeout(120_000) });
        if (!r.ok) throw new Error(String(r.status));
        const items = unpack(await r.arrayBuffer()), asked = new Set(ids);
        if (!items.length) throw new Error("empty");
        for (const { head, bytes } of items) {
          if (!asked.delete(head.id)) continue;
          if (head.missing) { none[head.id] = now; continue; }
          if (gone()) return;
          await c.put(url(head.id), new Response(bytes, { headers: { "content-type": head.type } }));
          got++;
        }
        todo.unshift(...asked); // didn't fit in this answer: the next one
      } catch { stop = true; } // offline, the connection dropped, or the phone is full: next time
    }
  };
  await Promise.all([worker(), worker()]);
  if (!gone()) local.set("nophoto", JSON.stringify(none));
  return got;
}

/** The first download on mobile data: only when the person agrees, asked once. */
function mayDownload() {
  const c = (navigator as any).connection;
  if (c?.saveData) return false;
  if (c?.type !== "cellular" || local.get("offline") === "1") return true;
  const said = local.get("cellularOk");
  if (said) return said === "1";
  const ok = confirm(t("Save all the trip’s photos on this phone for offline use? It’s a large download on mobile data. (It happens by itself on Wi-Fi.)"));
  local.set("cellularOk", ok ? "1" : "0");
  return ok;
}
async function run() {
  if (gone() || !useApp.getState().loaded || !navigator.onLine || !mayDownload()) return;
  // One tab at a time does this for the trip.
  const n = navigator.locks ? await navigator.locks.request(photoCache(), { ifAvailable: true }, (l) => (l ? savePhotos() : 0)) : await savePhotos();
  if (!n || gone()) return;
  const first = local.get("offline") !== "1";
  local.set("offline", "1");
  sayLater(first ? t("Photos saved for offline ✓") : tn(n, "Updated {n} photo", "Updated {n} photos"));
}
/** News that can wait: never in place of a message that is being read, such as where someone wants to meet. */
function sayLater(text: string) {
  if (gone()) return;
  if (useApp.getState().toastMsg) setTimeout(sayLater, 500, text); else useApp.getState().toast(text);
}

/** Keep the photos up to date while the app is open: after the start, when places change, and back online. */
export function keepPhotos() {
  if (!("caches" in window)) return;
  let timer: number | undefined, busy = false, again = false;
  const go = async () => {
    if (busy) { again = true; return; }
    busy = true;
    await run().catch(() => {});
    busy = false;
    if (again) { again = false; soon(); }
  };
  const soon = (ms = 20_000) => { clearTimeout(timer); timer = window.setTimeout(go, ms); }; // a burst of changes: once, after it
  let last = "";
  const look = (ms?: number) => {
    const s = useApp.getState(), list = s.loaded ? photosToKeep(s.places.values()).join() : "";
    if (list && list !== last) { last = list; soon(ms); }
  };
  look(3000); // not during start-up
  useApp.subscribe((s, was) => { if (s.places !== was.places || s.loaded !== was.loaded) look(last ? undefined : 3000); });
  addEventListener("online", () => soon(5000));
}
