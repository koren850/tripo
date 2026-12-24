// Where the map looks: how far out it may zoom, and moving it so that a spot is in the part of the screen that is free.
import L from "leaflet";
import { edges, isWide, sheetVisible, still } from "../lib/layout";
import type { TripCfg } from "../lib/trip";
import { OFFLINE } from "../../../lib/geo.js";

/* ---------- zoom ---------- */
/** With no trip area yet, the area is the whole world. */
export const isWorld = (trip: TripCfg) => trip.bounds[1][0] - trip.bounds[0][0] > 20;
/** The zoom at which the whole trip area fits on the free part of this screen (a road trip spans far more than a city). */
const fitZoom = (trip: TripCfg) => {
  const [[south, west], [north, east]] = trip.bounds;
  const mercatorY = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const { left, top, right, bottom } = edges();
  const width = Math.max(80, innerWidth - left - right);
  const height = Math.max(80, innerHeight - top - bottom);
  // At zoom 0 the world is 256 pixels wide and high, and each zoom level doubles that.
  const zoomForWidth = Math.log2((width * 360) / (256 * (east - west)));
  const zoomForHeight = Math.log2((height * 2 * Math.PI) / (256 * (mercatorY(north) - mercatorY(south))));
  return Math.max(2, Math.floor(Math.min(zoomForWidth, zoomForHeight)));
};
/** How far out you can zoom: a city trip stays at city level; with no trip area yet, the whole world. Far enough out to see
 *  the whole trip area, also with no connection, when a saved map has nothing to draw that far out (SAVED_FROM): the pins
 *  are what one wants to see then. */
export const minZoomFor = (trip: TripCfg) => (isWorld(trip) ? 2 : Math.min(13, fitZoom(trip)));
/** Where the map starts before the places are there (firstlook.ts then says where to look): the middle of the trip's area,
 *  the whole world without one. */
export const startZoom = (trip: TripCfg) =>
  isWorld(trip) ? 2 : Math.max(minZoomFor(trip), Math.min(15, fitZoom(trip) + 2));
/** From this zoom on a saved map is drawn (map zoom z draws tiles of z - 1). */
export const SAVED_FROM = OFFLINE.minZoom + 1;
/** Close enough to see the streets around one spot. */
export const STREETS = 16;

/* ---------- moving ---------- */
/** Where the middle of the map has to be for this spot to be in the middle of what the list or the drawer leaves free. */
export function centreFor(map: L.Map, spot: { lat: number; lng: number }, zoom: number) {
  const offset = isWide() ? L.point(-210, 0) : L.point(0, Math.round(sheetVisible() / 2) - 24);
  return map.unproject(map.project([spot.lat, spot.lng], zoom).add(offset), zoom);
}

let waiting: (() => void) | null = null;
/** Move the map: at once for people who asked their phone for less motion. */
export function go(map: L.Map, to: L.LatLngExpression, zoom: number) {
  if (!(map as any)._animatingZoom) {
    map.setView(to, zoom, still() ? { animate: false } : undefined);
    return;
  }
  // While the map zooms, Leaflet forgets any other move: after it, then, and only the last one that was asked for.
  const mine = () => go(map, to, zoom);
  waiting = mine;
  map.once("zoomend", () => {
    if (waiting !== mine) return;
    waiting = null;
    mine();
  });
}

/** Leaflet keeps the trip's area against the edges of the whole map, half of which is under the drawer: places in the south
 *  of a small area could then never be seen. Here the wall is around the free part of the screen. */
export function wallAroundFreePart(map: L.Map) {
  const inner = map as any;
  const whole = inner._getBoundsOffset;
  inner._getBoundsOffset = (view: L.Bounds, area: L.LatLngBounds, zoom?: number) => {
    const { left, top, right, bottom } = edges();
    return whole.call(inner, L.bounds(view.min!.add([left, top]), view.max!.subtract([right, bottom])), area, zoom);
  };
  // while a finger drags, Leaflet uses limits it worked out at the start
  map.on("dragstart", () => {
    const drag = inner.dragging;
    if (!drag._offsetLimit) return;
    const { left, top, right, bottom } = edges();
    const size = map.getSize();
    const area = map.options.maxBounds as L.LatLngBounds;
    const nw = map.latLngToContainerPoint(area.getNorthWest());
    const se = map.latLngToContainerPoint(area.getSouthEast());
    drag._offsetLimit = L.bounds([left - nw.x, top - nw.y], [size.x - right - se.x, size.y - bottom - se.y]);
  });
}
