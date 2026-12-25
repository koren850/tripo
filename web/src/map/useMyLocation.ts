// "Where am I" on the map: a blue dot with a ring for how exact it is, and the map that follows it when asked. The phone's
// position itself comes from lib/locate.ts.
import { useEffect, useRef } from "react";
import L from "leaflet";
import { still } from "../lib/layout";
import { resumeLocating, useLoc, type Pos } from "../lib/locate";
import type { MapParts } from "./parts";
import { STREETS, centreFor } from "./view";

/** So close that the circle the phone may be in is still on the screen (about 140 pixels), and never closer than the
 *  streets. */
const zoomForAccuracy = ({ lat, acc }: Pos) => {
  const metresPerPixel = 156_543 * Math.cos((lat * Math.PI) / 180); // at zoom 0
  return Math.min(STREETS, Math.log2((metresPerPixel * 140) / Math.max(1, acc)));
};

/** Where this phone is: a dot, and a ring as wide as the position is unsure (metres). */
function addDot(map: L.Map, at: L.LatLng, accuracy: number) {
  const icon = L.divIcon({
    className: "",
    html: '<div class="medot" id="meDot"></div>',
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
  return {
    ring: L.circle(at, { radius: accuracy, interactive: false, className: "mering", weight: 1 }).addTo(map),
    dot: L.marker(at, { icon, zIndexOffset: 1100, interactive: false, keyboard: false }).addTo(map),
  };
}

/** Draws the dot, follows it, and turns the location back on if it was on last time. */
export function useMyLocation(parts: MapParts) {
  const pos = useLoc((s) => s.pos);
  const follow = useLoc((s) => s.follow);
  const drawn = useRef<ReturnType<typeof addDot> | null>(null);
  useEffect(() => {
    // Whoever moves the map (a finger, or a place that is opened) ends the following. Our own moves don't say "movestart".
    parts.map.on("movestart", () => useLoc.setState({ centred: false }));
    resumeLocating();
  }, []);

  useEffect(() => {
    if (!pos) {
      drawn.current?.dot.remove();
      drawn.current?.ring.remove();
      drawn.current = null;
      return;
    }
    const at = L.latLng(pos.lat, pos.lng);
    if (drawn.current) {
      drawn.current.dot.setLatLng(at);
      drawn.current.ring.setLatLng(at).setRadius(pos.acc);
    } else drawn.current = addDot(parts.map, at, pos.acc);
    drawn.current.dot.getElement()?.firstElementChild?.classList.toggle("old", !!pos.old);
  }, [pos]);

  // (One function for good: Leaflet calls the same one only once after a zoom, however often it was asked to.)
  const centreOnMe = useRef(() => {
    const { pos: here, centred } = useLoc.getState();
    const { map } = parts;
    if (!here || !centred) return;
    // While the map zooms, Leaflet forgets any other move: after it, then.
    if ((map as any)._animatingZoom) {
      map.once("zoomend", centreOnMe);
      return;
    }
    const zoom = Math.max(map.getZoom(), zoomForAccuracy(here));
    map.setView(centreFor(map, here, zoom), zoom, {
      ...(still() && { animate: false }),
      zoom: { noMoveStart: true },
      pan: { noMoveStart: true },
    } as L.ZoomPanOptions);
  }).current;
  useEffect(() => {
    if (follow) centreOnMe();
  }, [follow]);
}
