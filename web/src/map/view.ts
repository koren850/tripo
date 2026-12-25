// Where the map looks: how far out it may zoom, and moving it so that a spot is in the part of the screen that is free.
import L from "leaflet";
import { edges, isWide, sheetVisible, still, visFor } from "../lib/layout";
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

/* ---------- the free part of the screen ---------- */
type Edges = ReturnType<typeof edges>;
/** The middle of what these edges leave free, in pixels from the map's top left corner. */
export const freeMiddle = ({ left, top, right, bottom }: Edges) =>
  L.point((left + innerWidth - right) / 2, (top + innerHeight - bottom) / 2);

/** The edges around one spot. The few buttons at the side don't count, so that a phone shows it in the middle of its width;
 *  and a drawer that is closed leaves more free than a half open one. (A full one covers the map: then where it will be
 *  seen when the drawer is half open again.) */
function edgesAround(drawer = sheetVisible()): Edges {
  const all = edges();
  if (isWide()) return { ...all, right: 0 };
  const buttons = all.bottom - visFor(1, innerHeight, 0); // that ride on the drawer
  return { ...all, left: 0, right: 0, bottom: Math.min(all.bottom, drawer + buttons) };
}

/* ---------- moving ---------- */
type LatLng = { lat: number; lng: number };
/** Where the middle of the map has to be, for this spot to be at a point of the screen: `at`, or the middle of what the list
 *  or the drawer leaves free. */
export function centreFor(map: L.Map, spot: LatLng, zoom: number, at = freeMiddle(edgesAround())) {
  const fromMiddle = map.getSize().divideBy(2).subtract(at);
  return map.unproject(map.project([spot.lat, spot.lng], zoom).add(fromMiddle), zoom);
}
/** Moves the map so that this spot is there. */
export const lookAt = (map: L.Map, spot: LatLng, zoom: number, at?: L.Point) =>
  go(map, centreFor(map, spot, zoom, at), zoom);
/** The middle of the free part, as if this much of the drawer showed. */
export const middleAbove = (drawer?: number) => freeMiddle(edgesAround(drawer));

/** Something that has to be on the screen: where it is, and how far it reaches from there, in pixels. */
export type Thing = LatLng & { left: number; right: number; up: number; down: number };
/** A pin. The free part of the screen has room for one at its edges already. */
export const pinAt = ({ lat, lng }: LatLng): Thing => ({ lat, lng, left: 0, right: 0, up: 0, down: 0 });
/** The box around all of them at a zoom, in the pixels of the whole world. */
const boxOf = (map: L.Map, things: Thing[], zoom: number) =>
  L.bounds(
    things.flatMap(({ lat, lng, left, right, up, down }) => {
      const { x, y } = map.project([lat, lng], zoom);
      return [L.point(x - left, y - up), L.point(x + right, y + down)];
    }),
  );
/** Shows all of these in the free part of the screen, as close as they fit. */
export function lookAtAll(map: L.Map, things: Thing[]) {
  if (!things.length) return;
  const free = edges();
  const width = Math.max(80, innerWidth - free.left - free.right);
  const height = Math.max(80, innerHeight - free.top - free.bottom);
  const least = map.getMinZoom();
  // In half zoom levels: the map is drawn, not pictures, so it is as sharp in between.
  let zoom = Math.max(least, STREETS);
  const fits = () => {
    const { x, y } = boxOf(map, things, zoom).getSize();
    return x <= width && y <= height;
  };
  while (zoom > least && !fits()) zoom = Math.max(least, zoom - 0.5);
  const middle = boxOf(map, things, zoom).getCenter();
  lookAt(map, map.unproject(middle, zoom), zoom, freeMiddle(free));
}

let waiting: (() => void) | null = null;
/** Move the map. atOnce: without an animation, as always for people who asked their phone for less motion. */
export function go(map: L.Map, to: L.LatLngExpression, zoom: number, atOnce = still()) {
  if (!(map as any)._animatingZoom) {
    map.setView(to, zoom, atOnce || still() ? { animate: false } : undefined);
    return;
  }
  // While the map zooms, Leaflet forgets any other move: after it, then, and only the last one that was asked for.
  const mine = () => go(map, to, zoom, atOnce);
  waiting = mine;
  map.once("zoomend", () => {
    if (waiting !== mine) return;
    waiting = null;
    mine();
  });
}

let crosshair: L.Point | null = null;
/** A point is being chosen under a crosshair at this point of the screen: every spot of the trip's area can come there, also
 *  those at its edge. null: not any more. */
export const setCrosshair = (at: L.Point | null) => {
  crosshair = at;
};
/** What has to stay inside the trip's area, as distances from the edges of the screen. */
const wall = (): Edges =>
  crosshair
    ? { left: crosshair.x, top: crosshair.y, right: innerWidth - crosshair.x, bottom: innerHeight - crosshair.y }
    : edges();
/** Leaflet keeps the trip's area against the edges of the whole map, half of which is under the drawer: places in the south
 *  of a small area could then never be seen. Here the wall is around the free part of the screen. */
export function wallAroundFreePart(map: L.Map) {
  const inner = map as any;
  const whole = inner._getBoundsOffset;
  inner._getBoundsOffset = (view: L.Bounds, area: L.LatLngBounds, zoom?: number) => {
    const { left, top, right, bottom } = wall();
    return whole.call(inner, L.bounds(view.min!.add([left, top]), view.max!.subtract([right, bottom])), area, zoom);
  };
  // while a finger drags, Leaflet uses limits it worked out at the start
  map.on("dragstart", () => {
    const drag = inner.dragging;
    if (!drag._offsetLimit) return;
    const { left, top, right, bottom } = wall();
    const size = map.getSize();
    const area = map.options.maxBounds as L.LatLngBounds;
    const nw = map.latLngToContainerPoint(area.getNorthWest());
    const se = map.latLngToContainerPoint(area.getSouthEast());
    drag._offsetLimit = L.bounds([left - nw.x, top - nw.y], [size.x - right - se.x, size.y - bottom - se.y]);
  });
}
