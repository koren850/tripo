// What a pasted link or text says about a place: its position, and its name if the link carries one.
import { isLink, pinFromLink } from "../../../../lib/maplink.ts";

/** What a pasted link says. at null: it doesn't say where. */
export type FromLink = { at: { lat: number; lng: number } | null; name: string };

/** OpenStreetMap's own links name the marker, or only the part of the map on screen. (geo: links read like "lat, lng".) */
function osm(text: string) {
  const at =
    /[?&]mlat=(-?[\d.]+)&mlon=(-?[\d.]+)/.exec(text) ||
    /openstreetmap\.org\/\S*#map=[\d.]+\/(-?[\d.]+)\/(-?[\d.]+)/.exec(text);
  const lat = Number(at?.[1]);
  const lng = Number(at?.[2]);
  return at && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}
/** The words in /maps/place/<words>/ or ?q=<words>: a name, often with its address. */
function nameIn(text: string) {
  const raw =
    /\/maps\/(?:place|search)\/([^/?#@]+)/i.exec(text)?.[1] || /[?&](?:q|query)=([^&#]+)/i.exec(text)?.[1] || "";
  let name = raw.replace(/\+/g, " ");
  try {
    name = decodeURIComponent(name);
  } catch {
    /* as it is */
  }
  return pinFromLink(name) || /^(loc:|place_id:|data=)/i.test(name) || !/\p{L}/u.test(name)
    ? ""
    : name.trim().slice(0, 200);
}
/** Read a pasted map link. */
export const readLink = (text: string): FromLink => ({
  at: osm(text) || pinFromLink(text),
  name: isLink(text) ? nameIn(text) : "",
});

/** The kind of link that says nothing by itself: the server has to ask where it leads. */
export const shortLink = (text: string) =>
  /https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\/[^\s]+/i.exec(text)?.[0] || "";
/** Links that ought to say where something is. */
const isMapLink = (text: string) =>
  /goo\.gl\/|maps\.google\.|google\.[a-z.]+\/maps|maps\.apple\b|openstreetmap\.org/i.test(text);
/** The page in a pasted link that leads to no map (a post, a restaurant's own site): it is kept with the place. "": none. */
export const pageIn = (text: string) =>
  isMapLink(text) ? "" : (/https?:\/\/[^\s<>"]+/i.exec(text)?.[0].replace(/[).,;:!?'’”»\]]+$/, "") ?? "");
export { isLink };
