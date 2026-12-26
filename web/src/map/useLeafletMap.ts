// Makes the Leaflet map, once, with what belongs to it from its start to its end: the drawn map under it, the canvas with
// the pins, taps and the mouse, and the size of the screen.
import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useApp } from "../data/store";
import { still } from "../lib/layout";
import { HOME } from "../lib/places";
import { DEFAULT_CFG, TRIP, type TripCfg } from "../lib/trip";
import { onThemeChange, startDrawnMap } from "./drawnMap";
import { useSavedMap } from "./savedMapState";
import type { MapParts } from "./parts";
import { addPinLayer, type PinLayer } from "./pinLayer";
import { pointBothWays, openOnTap } from "./pointer";
import { forgetPalette, forgetSprites, spritesLost } from "./sprites";
import { SAVED_FROM, centreFor, minZoomFor, startZoom, wallAroundFreePart } from "./view";

/** The world for a trip that has no area yet: around here most people live, and its far north, which a flat map draws so
 *  large, stays out of sight. */
const WORLD = { lat: 25, lng: 10 };
/** Where the map looks before there is a place to look at: at the middle of the trip (or `at`), or at the world. */
export function lookAtStart(map: L.Map, trip: TripCfg, at = trip.center) {
  const zoom = startZoom(trip);
  if (trip.center !== DEFAULT_CFG.center) map.setView([at.lat, at.lng], zoom);
  else map.setView(centreFor(map, WORLD, zoom), zoom, { animate: false });
}

/** The empty Leaflet map, with the trip's limits, looking at home. */
function newMap(box: HTMLElement, trip: TripCfg) {
  const map = L.map(box, {
    zoomControl: false,
    attributionControl: false,
    minZoom: minZoomFor(trip),
    maxZoom: 19,
    // A pinch stops exactly where the fingers leave it: snapping to a whole zoom level afterwards zooms around the
    // screen centre, so the spot you pinched slid away ("jumps"). Buttons, double-tap and the wheel still step by 1.
    zoomSnap: 0,
    zoomDelta: 1,
    wheelPxPerZoomLevel: 120,
    // The edge of the trip's area is a firm wall: a softer one let the map be dragged past it, then sprang back.
    maxBounds: trip.bounds,
    maxBoundsViscosity: 1,
    inertia: !still(),
  });
  wallAroundFreePart(map);
  lookAtStart(map, trip, HOME);
  return map;
}

/** Further out than the saved map goes, with no connection: then the screen says why there are only pins. */
function watchTooFar(map: L.Map, setTooFar: (far: boolean) => void) {
  const check = () => setTooFar(!navigator.onLine && !!useSavedMap.getState().saved && map.getZoom() < SAVED_FROM);
  addEventListener("online", check);
  addEventListener("offline", check);
  map.on("zoomend", check);
  const stopFollowing = useSavedMap.subscribe((s, was) => {
    if (!s.saved !== !was.saved) check();
  });
  return () => {
    stopFollowing();
    removeEventListener("online", check);
    removeEventListener("offline", check);
  };
}

/** The screen changed size (rotation, keyboard, the browser's bars): keep what's on screen where it is (the default keeps
 *  the centre, which moved the map by half the change), once per frame. */
function followScreenSize(map: L.Map) {
  let frame = 0;
  const onResize = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      map.invalidateSize({ pan: false });
      map.setMinZoom(minZoomFor(TRIP));
    });
  };
  addEventListener("resize", onResize);
  return () => {
    cancelAnimationFrame(frame);
    removeEventListener("resize", onResize);
  };
}

/** The browser's graphics started again (it was short of memory, or long in the background): every canvas is empty then, also
 *  the kept pictures of the pins. The drawn map under them comes back by itself. */
const GRAPHICS_LOST = ["contextlost", "contextrestored", "webglcontextlost", "webglcontextrestored"];
/** Draw the pins again when that happens. Gives the function that stops it. */
function redrawAfterLoss(box: HTMLElement, pinLayer: PinLayer) {
  const redraw = () => {
    forgetSprites();
    pinLayer.paint();
  };
  // Not every browser tells of a lost 2D canvas. One that lost it in the background shows it when it is looked at again.
  const look = () => {
    if (!document.hidden && spritesLost()) redraw();
  };
  for (const event of GRAPHICS_LOST) box.addEventListener(event, redraw, true); // (they don't bubble: caught on the way down)
  document.addEventListener("visibilitychange", look);
  return () => {
    for (const event of GRAPHICS_LOST) box.removeEventListener(event, redraw, true);
    document.removeEventListener("visibilitychange", look);
  };
}

/** Takes the map away, also in the middle of a zoom: Leaflet would finish that a moment later, on a map that is gone. */
function removeMap(map: L.Map) {
  (map as any)._animatingZoom = false;
  map.remove();
}

/** What others reach the map by. window.__map: the map, for choosing a point on it (lib/focus.ts, ui/add/DropPin.tsx) and
 *  for the tests. window.__pinPts(): the middle of every pin and dot on the screen, only for the tests. */
function showToOthers(parts: MapParts) {
  const { map, pinLayer } = parts;
  (window as any).__map = map;
  (window as any).__pinPts = () => {
    const box = map.getContainer().getBoundingClientRect();
    const origin = map.getPixelOrigin();
    return pinLayer.marks().map((mark, i) => {
      const at = map.layerPointToContainerPoint(L.point(mark.x - origin.x, mark.y - origin.y));
      return { id: parts.pins[i].id, x: box.left + at.x, y: box.top + at.y, dot: mark.dot };
    });
  };
}

/** Makes the map in the element that gets `box`, and fills parts.map and parts.pinLayer. noMap: streets and names can't be
 *  shown. tooFar: zoomed out further than the saved map goes. */
export function useLeafletMap(parts: MapParts) {
  const box = useRef<HTMLDivElement>(null);
  const [noMap, setNoMap] = useState(false);
  const [tooFar, setTooFar] = useState(false);
  useEffect(() => {
    const map = newMap(box.current!, useApp.getState().trip);
    parts.map = map;
    const drawnMap = startDrawnMap(map, setNoMap);
    const stopTooFar = watchTooFar(map, setTooFar);
    const pinLayer = addPinLayer(map, parts);
    parts.pinLayer = pinLayer;
    // Pin colours come from CSS variables: read them once, and again when the phone switches light/dark.
    const stopTheme = onThemeChange(() => {
      forgetPalette();
      pinLayer.paint();
      drawnMap.restyle();
    });
    showToOthers(parts);
    const stopPointing = pointBothWays(parts);
    openOnTap(parts);
    const stopSize = followScreenSize(map);
    const stopRedraw = redrawAfterLoss(box.current!, pinLayer);
    return () => {
      drawnMap.stop();
      stopPointing();
      stopTooFar();
      stopTheme();
      stopSize();
      stopRedraw();
      removeMap(map);
    };
  }, []);
  return { box, noMap, tooFar };
}
