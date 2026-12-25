// What moves the map, except a finger and the phone's own position (useMyLocation.ts): the first look at the places, a
// place that is opened, a filter or a search, "Where I stay", "Show on map", and a trip area that changed. Once the person
// has moved the map, it stays where they left it until they ask for something.
import { useEffect, useRef } from "react";
import type L from "leaflet";
import { filterCount, useApp } from "../data/store";
import { edges, still, useOnItsSide, useWide } from "../lib/layout";
import { letGo } from "../lib/locate";
import { HOME, hasPos, hasStart, type Place } from "../lib/places";
import { TRIP } from "../lib/trip";
import { useVisible, type Row } from "../lib/visible";
import { firstLook } from "./firstlook";
import type { MapParts } from "./parts";
import { forgetPalette } from "./sprites";
import { staysNear } from "./stays";
import { STREETS, centreFor, freeMiddle, go, isWorld, lookAt, lookAtAll, minZoomFor, pinAt, startZoom } from "./view";

/** Centres the open place above the drawer; again, as close as it is, when the screen is turned, and when the list goes
 *  beside the map or back under it. */
export function useCentreOnOpened(parts: MapParts) {
  const sel = useApp((s) => s.sel);
  const view = useApp((s) => s.view);
  useEffect(() => {
    if (view !== "detail" || !sel) return;
    const place = useApp.getState().places.get(sel);
    if (!hasPos(place)) return;
    const { map } = parts;
    letGo();
    const frame = requestAnimationFrame(() => {
      const zoom = Math.max(map.getZoom(), STREETS);
      lookAt(map, place, zoom);
    });
    return () => cancelAnimationFrame(frame);
  }, [sel, view]);
  const layout = `${useWide()} ${useOnItsSide()}`;
  const was = useRef(layout);
  useEffect(() => {
    if (was.current === layout) return;
    was.current = layout;
    const { sel, view, places } = useApp.getState();
    const place = sel ? places.get(sel) : null;
    if (view !== "detail" || !hasPos(place)) return;
    const frame = requestAnimationFrame(() => {
      const { map } = parts;
      map.invalidateSize({ pan: false }); // (it may not have heard of the new size yet)
      lookAt(map, place, map.getZoom());
    });
    return () => cancelAnimationFrame(frame);
  }, [layout]);
}

/** Shows where most of the trip happens (firstlook.ts). stay: the viewer's own. atOnce: without flying there. */
function lookAround(map: L.Map, rows: Row[], stay: Place | null | undefined, atOnce: boolean) {
  const free = edges();
  const size = map.getSize();
  const look = firstLook(rows.map(([, place]) => place).filter(hasPos), hasPos(stay) ? stay : null, {
    w: Math.max(80, size.x - free.left - free.right),
    h: Math.max(80, size.y - free.top - free.bottom),
    min: minZoomFor(TRIP),
    max: 15, // with the streets around it
  });
  if (look) go(map, centreFor(map, look, look.zoom, freeMiddle(free)), look.zoom, atOnce);
}

/** Shows all of these places, where distances start, and the stays among them, which show whatever the filters say. */
function showAll(map: L.Map, rows: Row[], places: Map<string, Place>, homeId: string | null) {
  const pins = rows.flatMap(([, place]) => (hasPos(place) ? [pinAt(place)] : []));
  if (!pins.length) return;
  if (hasStart()) pins.push(pinAt(HOME));
  lookAtAll(map, [...pins, ...staysNear(pins, places, homeId)]);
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
  const show = (atOnce = false) => {
    const { cat, sub, filters, q } = useApp.getState();
    const everything = cat === "all" && !sub && !q && !filterCount(filters);
    if (everything) lookAround(parts.map, rows, stay, atOnce);
    else showAll(parts.map, rows, places, homeId);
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
    if (!parts.movedByHand && !useApp.getState().picking) show(true); // (nor away from under a pin that is being dropped)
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

/** "Where I stay" (the event map:home). */
export function useGoHome(parts: MapParts) {
  useEffect(() => {
    const { map } = parts;
    const goHome = () => {
      if (hasStart()) lookAt(map, HOME, STREETS);
      else useApp.setState((s) => ({ fitTick: s.fitTick + 1 })); // no stay, no area: to the places
    };
    addEventListener("map:home", goHome);
    // For the tests: where the map is.
    const tellCentre = () => {
      const { lat, lng } = map.getCenter();
      (window as any).__mapCenter = { lat, lng };
    };
    map.on("moveend", tellCentre);
    tellCentre();
    return () => removeEventListener("map:home", goHome);
  }, []);
}

/** "Show on map" of a meeting point (the event map:fly, with where). */
export function useFlyTo(parts: MapParts) {
  useEffect(() => {
    const fly = (e: Event) => {
      const spot = (e as CustomEvent).detail;
      if (!spot) return;
      useApp.setState({ snap: 1 });
      const { map } = parts;
      const zoom = Math.max(map.getZoom(), STREETS);
      if (still()) lookAt(map, spot, zoom);
      else map.flyTo(centreFor(map, spot, zoom), zoom);
    };
    addEventListener("map:fly", fly);
    return () => removeEventListener("map:fly", fly);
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
