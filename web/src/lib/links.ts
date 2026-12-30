// What leads out of a place: its links, its page in Google Maps, and the addresses of its photos.
import { t, tn } from "../i18n";
import { wholeText } from "../../../lib/schema.ts";
import { isGoogleMaps } from "../../../lib/maplink.ts";
import { isHonest } from "../../../lib/text-links.ts";
import { tooFarToWalk } from "./distance";
import type { Place } from "./places";
import { TRIP } from "./trip";

/* ---------- links ---------- */
/** Only http(s) links that lead where they seem to ever reach an href (data comes from people and from assistants). */
export const safeUrl = (u?: string) => {
  const url = typeof u === "string" ? u.trim() : "";
  return /^https?:\/\//i.test(url) && isHonest(url) ? url : undefined;
};
/** How Google Maps should lead there. */
const travelMode = (p: Place) => {
  if (TRIP.travel === "drive") return "driving";
  return tooFarToWalk(p) ? "transit" : "walking";
};
/** Directions to the place in Google Maps. */
export const dirUrl = (p: Place) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}&travelmode=${travelMode(p)}`;
/** The place in Google Maps: its own link, or a search for it. (The button says "Google Maps": it leads nowhere else.) */
export const gmapsUrl = (p: Place) => {
  const ownLink = safeUrl(p.gmaps);
  if (ownLink && isGoogleMaps(ownLink)) return ownLink;
  const words = wholeText(`${p.name || ""}, ${p.address || TRIP.city}`);
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(words)}`;
};

/** "example.com" */
export const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};
/** The place's links, with the Instagram posts older versions kept as codes. Without a title: the site's name, numbered
 *  when there are several of one site. */
export function linksOf(p: Place): { url: string; title: string }[] {
  const posts = (Array.isArray(p.reels) ? p.reels : [])
    .filter((code) => typeof code === "string")
    .map((code) => ({ url: `https://www.instagram.com/p/${encodeURIComponent(code)}/`, title: "" }));
  const links = [...(Array.isArray(p.links) ? p.links : []), ...posts].flatMap((link) => {
    const url = safeUrl(link?.url);
    return url ? [{ url, title: link.title || "" }] : [];
  });
  const untitled = links.map((link) => (link.title ? "" : siteOf(link.url)));
  const count: Record<string, number> = {};
  return links.map((link, i) => {
    const site = untitled[i];
    if (!site) return link;
    count[site] = (count[site] || 0) + 1;
    const several = untitled.filter((other) => other === site).length > 1;
    return { url: link.url, title: several ? `${site} ${count[site]}` : site };
  });
}

/* ---------- photos: in a place they are "asset:<id>" ---------- */
let photos = "/";
/** Where this trip's photos are: /t/<tripId>/api/blob/ (set once at the start, when the trip is known). */
export const setPhotoBase = (path: string) => {
  photos = path;
};
const idOf = (asset: string) => asset.slice("asset:".length);
/** The id in what a place holds as a photo; undefined: it isn't one. */
export const photoIdOf = (value: unknown): string | undefined =>
  typeof value === "string" ? /^asset:([0-9a-f]{32})$/.exec(value)?.[1] : undefined;
/** A photo's address ("asset:<id>" → <base><id>, or its small version). */
export const blobUrl = (asset: string, small = false) => `${photos}${idOf(asset)}${small ? "-s" : ""}`;
/** Full-size and small image URLs. Uploaded photos (asset:<id>) have unique ids, so they never get stuck in a cache. */
export function imgSrc(p: Place, small = false): string {
  const { img } = p;
  if (!img || typeof img !== "string") return "";
  return img.startsWith("asset:") ? blobUrl(img, small) : "";
}
/** The gallery: up to MAX_GALLERY more photos besides the main one (place.imgs). */
export const MAX_GALLERY = 6;
/** The photos besides the main one. */
export const galleryOf = (p: Place) => (Array.isArray(p.imgs) ? p.imgs.filter(photoIdOf).slice(0, MAX_GALLERY) : []);
/** A change of a place's photos in words ("2 photos added"): their ids say nothing to people. Each side is a
 *  photo, a list or nothing. */
export function photosSaid(before: unknown, after: unknown): string {
  const listOf = (v: unknown) => [...new Set((Array.isArray(v) ? v : [v]).filter((x) => x && typeof x === "string"))];
  const was = listOf(before);
  const now = listOf(after);
  const added = now.filter((photo) => !was.includes(photo)).length;
  const removed = was.filter((photo) => !now.includes(photo)).length;
  const said = [
    added && tn(added, "{n} photo added", "{n} photos added"),
    removed && tn(removed, "{n} photo removed", "{n} photos removed"),
  ];
  return said.filter(Boolean).join(", ") || t("in a new order");
}
/** Who made a photo ("asset:<id>") and where it is from, when that is known. */
export function creditOf(p: Place, asset: string) {
  const credit = p.credits?.[idOf(asset)];
  if (!credit) return null;
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const author = text(credit.author);
  const license = text(credit.license);
  const source = safeUrl(credit.source);
  return author || license || source ? { author, license, source } : null;
}
