// What the parts of the map share. MapView.tsx makes one MapParts; every part is a file of its own that gets it.
import type L from "leaflet";
import type { Place } from "../lib/places";
import type { PinLayer } from "./pinLayer";

/** A place that is drawn on the canvas: every visible one, except the open place and the stays. */
export type Pin = { id: string; place: Place; at: L.LatLng };
/** What always shows and keeps its place free of pins: stays, the open place, "meet here" pins. dy: from the spot to the
 *  middle of the round thing drawn there. label: the width of the name beside it, whose top is labelY from the spot. */
export type Fixed = Round & { at: L.LatLng; dy: number; label?: number; far?: Round };
/** far: the same when zoomed out (FAR_BELOW), where it is drawn smaller. */
type Round = { r: number; labelY?: number };

/** The pins and the fixed things are replaced as a whole when anything about how they are drawn changes: pinLayer.ts compares
 *  the lists themselves. */
export type MapParts = {
  map: L.Map; // there from the first effect on (useLeafletMap.ts), like pinLayer
  pinLayer: PinLayer;
  pins: Pin[]; // the most important first
  sought: boolean; // these pins are what the person looks for: a search is on, or there are only a few. Set with `pins`
  fixed: Fixed[]; // stays and the open place
  meetFixed: Fixed[]; // "meet here" pins
  movedByHand: boolean; // from then on only what the person does moves the map
  moves: number; // how often the person has moved it, to see whether they did since a place was opened
};
/** The parts before there is a map. */
export const noParts = () =>
  ({ pins: [], sought: false, fixed: [], meetFixed: [], movedByHand: false, moves: 0 }) as unknown as MapParts;
