// Types for lib/photon.js (used by the app).
import type { Bounds, LatLng } from "./geo.js";
/** A place that was found. bounds: how far a town, region or country reaches (a single address has none). kind: "city",
 *  "state", "country", "house"… region: the state it is in. tag: what OpenStreetMap says it is, as "amenity=cafe", if the server tells. */
export type Found = {
  name: string;
  address: string;
  lat: number;
  lng: number;
  bounds?: Bounds;
  kind?: string;
  region?: string;
  tag?: string;
};
/** The address to ask. near: what is close to this point comes first. lang: names in that language, if the server has it;
 *  otherwise the local ones. */
export function photonUrl(words: string, o?: { near?: LatLng; lang?: string; limit?: number; server?: string }): URL;
/** The places in Photon's answer, or null when it isn't one. */
export function placesFound(data: unknown): Found[] | null;
/** Whether this status means: not so fast, ask again later. */
export function isBusy(status: number): boolean;
