// What moves the map, except a finger and the phone's own position (useMyLocation.ts): the first look at the places, a
// place that is opened, a filter or a search, "Where I stay", "Show on map", and a trip area that changed. Once the person
// has moved the map, it stays where they left it until they ask for something.
import { useEffect, useRef } from "react";
import L from "leaflet";
import { filterCount, useApp } from "../data/store";
import { edges, still } from "../lib/layout";
import { letGo } from "../lib/locate";
import { HOME, hasPos, hasStart, type Place } from "../lib/places";
import { TRIP } from "../lib/trip";
import { useVisible, type Row } from "../lib/visible";
import { firstLook } from "./firstlook";
import type { MapParts } from "./parts";
import { forgetPalette } from "./sprites";
import { STREETS, centreFor, go, isWorld, minZoomFor, startZoom } from "./view";

/** Centres the open place above the drawer. */
export function useCentreOnOpened(parts: MapParts) {
  const sel = useApp((s) => s.sel);
  const view = useApp((s) => s.view);
  useEffect(() => {
    if (view !== "detail" || !sel) return;
    const place = useApp.getState().places.get(sel);
    if (!hasPos(place)) return;
    const { map } = parts;
    letGo();
    requestAnimationFrame(() => {
      const zoom = Math.max(map.getZoom(), STREETS);
      go(map, centreFor(map, place, zoom), zoom);
    });
  }, [sel, view]);
}

/** Shows where most of the trip happens (firstlook.ts). stay: the viewer's own. */
function lookAround(map: L.Map, rows: Row[], stay: Place | null | undefined) {
  const { left, top, right, bottom } = edges();
  const size = map.getSize();
  const look = firstLook(rows.map(([, place]) => place).filter(hasPos), hasPos(stay) ? stay : null, {
    w: Math.max(80, size.x - left - right),
    h: Math.max(80, size.y - top - bottom),
    min: minZoomFor(TRIP),
    max: 15, // with the streets around it
  });
  if (!look) return;
  const middle = map.project([look.lat, look.lng], look.zoom).add([(right - left) / 2, (bottom - top) / 2]);
  go(map, map.unproject(middle, look.zoom), look.zoom);
}

/** Shows all of these places, and where distances start. */
function showAll(map: L.Map, rows: Row[]) {
  const spots = rows.filter(([, p]) => hasPos(p)).map(([, p]) => [p.lat, p.lng] as [number, number]);
  if (!spots.length) return;
  if (hasStart()) spots.push([HOME.lat, HOME.lng]);
  const { left, top, right, bottom } = edges();
  const area = L.latLngBounds(spots);
  const topLeft = L.point(left, top);
  const bottomRight = L.point(right, bottom);
  // In half zoom levels: the map is drawn, not pictures, so it is as sharp in between.
  const fits = Math.floor(2 * map.getBoundsZoom(area, false, topLeft.add(bottomRight))) / 2;
  const zoom = Math.max(map.getMinZoom(), Math.min(STREETS, fits));
  if (!Number.isFinite(zoom)) return;
  const middle = map
    .project(area.getSouthWest(), zoom)
    .add(map.project(area.getNorthEast(), zoom))
    .divideBy(2)
    .add(bottomRight.subtract(topLeft).divideBy(2));
  go(map, map.unproject(middle, zoom), zoom);
}

/** What the person does to the map with their own hands. */
const BY_HAND = ["wheel", "touchmove", "dblclick", "keydown"];
/** The first look at the places, and again when no filter or search is left; the visible ones after a filter change or a
 *  search pause. */
export function useShowPlaces(parts: MapParts) {
  const { rows } = useVisible();
  const places = useApp((s) => s.places);
  const homeId = useApp((s) => s.homeId);
  const loaded = useApp((s) => s.loaded);
  const fitTick = useApp((s) => s.fitTick);
  const q = useApp((s) => s.q);
  const stay = homeId ? places.get(homeId) : null;
  const show = () => {
    const { cat, sub, filters, q } = useApp.getState();
    const everything = cat === "all" && !sub && !q && !filterCount(filters);
    if (everything) lookAround(parts.map, rows, stay);
    else showAll(parts.map, rows);
  };

  useEffect(() => {
    const { map } = parts;
    const box = map.getContainer();
    const byHand = () => {
      letGo();
      parts.movedByHand ||= !isWorld(TRIP); // (the whole world is no place to stay at)
    };
    map.on("dragstart", byHand);
    for (const event of BY_HAND) box.addEventListener(event, byHand, { passive: true });
    return () => {
      for (const event of BY_HAND) box.removeEventListener(event, byHand);
    };
  }, []);
  useEffect(() => {
    if (fitTick) show();
  }, [fitTick]);
  const looked = useRef(false);
  useEffect(() => {
    if (looked.current || !loaded) return;
    if (!hasPos(stay) && !rows.some(([, place]) => hasPos(place))) return;
    looked.current = true;
    if (!parts.movedByHand && !useApp.getState().picking) show(); // (nor away from under a pin that is being dropped)
  }, [loaded, rows, homeId, places]);
  useEffect(() => {
    if (!q) return;
    const timer = setTimeout(() => {
      // (not when a place was opened, or a point is being chosen, in the meantime)
      const { view, picking } = useApp.getState();
      if (view === "list" && !picking) show();
    }, 450);
    return () => clearTimeout(timer);
  }, [q]);
}

/** "Where I stay" (the event pt:home). */
export function useGoHome(parts: MapParts) {
  useEffect(() => {
    const { map } = parts;
    const goHome = () => {
      if (hasStart()) go(map, centreFor(map, HOME, STREETS), STREETS);
      else useApp.setState((s) => ({ fitTick: s.fitTick + 1 })); // no stay, no area: to the places
    };
    addEventListener("pt:home", goHome);
    // For the tests: where the map is.
    const tellCentre = () => {
      const { lat, lng } = map.getCenter();
      (window as any).__mapCenter = { lat, lng };
    };
    map.on("moveend", tellCentre);
    tellCentre();
    return () => removeEventListener("pt:home", goHome);
  }, []);
}

/** "Show on map" of a meeting point (the event pt:fly, with where). */
export function useFlyTo(parts: MapParts) {
  useEffect(() => {
    const fly = (e: Event) => {
      const spot = (e as CustomEvent).detail;
      if (!spot) return;
      useApp.setState({ snap: 1 });
      const { map } = parts;
      const zoom = Math.max(map.getZoom(), STREETS);
      if (still()) go(map, spot, zoom);
      else map.flyTo(spot, zoom);
    };
    addEventListener("pt:fly", fly);
    return () => removeEventListener("pt:fly", fly);
  }, []);
}

/** The trip's settings arrived or changed: other colours, and with another area new limits, and a look at it. */
export function useTripArea(parts: MapParts) {
  const trip = useApp((s) => s.trip);
  const area = JSON.stringify([trip.bounds, trip.center]);
  const shown = useRef(area);
  useEffect(() => {
    forgetPalette();
    parts.pinLayer.paint();
  }, [trip]); // its categories may have other colours, or be new
  useEffect(() => {
    const { map } = parts;
    map.setMinZoom(minZoomFor(trip));
    map.setMaxBounds(trip.bounds);
    if (area === shown.current) return;
    shown.current = area;
    const noPlaces = ![...useApp.getState().places.values()].some(hasPos);
    if (noPlaces && !parts.movedByHand) map.setView([trip.center.lat, trip.center.lng], startZoom(trip));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area]);
}
