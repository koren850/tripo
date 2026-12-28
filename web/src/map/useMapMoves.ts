// What moves the map, except a finger and the phone's own position (useMyLocation.ts): the first look at the places, a
// place that is opened, a filter or a search, "Where I stay", "Show on map", and a trip area that changed. Once the person
// has moved the map, it stays where they left it until they ask for something.
import { useEffect, useRef } from "react";
import type L from "leaflet";
import { filterCount, useApp } from "../data/store";
import { stayOn } from "../lib/days";
import { edges, isWide, useOnItsSide, useWide } from "../lib/layout";
import { letGo, useLoc } from "../lib/locate";
import { linkedPlace } from "../lib/placelink";
import { HOME, hasPos, hasStart, type Place } from "../lib/places";
import { TRIP, inArea } from "../lib/trip";
import { useVisible, type Row } from "../lib/visible";
import { SHOW_ALL, useFurtherAway } from "./FurtherAway";
import { firstLook } from "./firstlook";
import { headedFor } from "./glide";
import type { MapParts } from "./parts";
import { forgetPalette } from "./sprites";
import { staysNear } from "./stays";
import { lookAtStart } from "./useLeafletMap";
import { STREETS, centreFor, freeMiddle, go, isWorld, lookAt, lookAtAll, minZoomFor, pinAt } from "./view";

/** Centres the open place, or the open meeting point, above the drawer; a place again, as close as it is, when the screen is turned, and when the list goes
 *  beside the map or back under it. */
export function useCentreOnOpened(parts: MapParts) {
  const sel = useApp((s) => s.sel);
  const view = useApp((s) => s.view);
  const meetSel = useApp((s) => s.meetSel);
  useEffect(() => {
    const { places, meets } = useApp.getState();
    const place = view === "detail" && sel ? places.get(sel) : null;
    const meet = view === "meet" && meetSel ? meets.find(({ id }) => id === meetSel) : null;
    const spot = meet ?? (hasPos(place) ? place : null);
    if (!spot) return;
    const { map } = parts;
    letGo();
    const frame = requestAnimationFrame(() => {
      const zoom = Math.max(map.getZoom(), STREETS);
      lookAt(map, spot, zoom);
    });
    return () => cancelAnimationFrame(frame);
  }, [sel, view, meetSel]);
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
  if (!look) return;
  const centre = centreFor(map, look, look.zoom, freeMiddle(free));
  go(map, centre, look.zoom, atOnce);
  useFurtherAway.setState({ ids: leftOut(map, rows, centre, look.zoom) });
}

/** The places that are off the screen when the map looks there. (One outside of the trip's area is on no view of it.) */
function leftOut(map: L.Map, rows: Row[], centre: L.LatLng, zoom: number) {
  const { left, bottom } = edges();
  const size = map.getSize();
  const corner = map.project(centre, zoom).subtract(size.divideBy(2));
  const start = isWide() ? left : 0;
  const end = size.y - (isWide() ? 0 : bottom - BUTTONS);
  return rows.flatMap(([id, place]) => {
    if (!hasPos(place) || !inArea(place.lat, place.lng)) return [];
    const { x, y } = map.project([place.lat, place.lng], zoom).subtract(corner);
    return x >= start && x <= size.x && y >= 0 && y <= end ? [] : [id];
  });
}
/** The room for the buttons above the drawer, in what edges() gives for its bottom. */
const BUTTONS = 84;

/** Shows all of these places, where distances start, and the stays among them, which show whatever the filters say. Of an
 *  open day: where one sleeps that night, which may be another town than today's. */
function showAll(map: L.Map, rows: Row[], places: Map<string, Place>, homeId: string | null) {
  useFurtherAway.setState({ ids: [] });
  const { filters, meId, q } = useApp.getState();
  const pins = rows.flatMap(([, place]) => (hasPos(place) ? [pinAt(place)] : []));
  if (!pins.length) return;
  if (filters.day && !q) {
    const night = places.get(stayOn(places, meId, filters.day) || "");
    if (hasPos(night)) pins.push(pinAt(night));
  } else if (hasStart()) pins.push(pinAt(HOME));
  lookAtAll(map, [...pins, ...staysNear(pins, places, homeId)]);
}

/** What the person does to the map with their own hands. */
const BY_HAND = ["wheel", "touchmove", "dblclick", "keydown"];
/** The keys that move it (Enter opens a house or a meeting point, and Tab goes on to the next). */
const MOVING_KEY = /^(Arrow|[-+=_]$)/;

/** How the map was when the list was left. moves: parts.moves then. places: the trip's places then.
 *  away: those that "N places further away" spoke of, when a search has taken it off the map. */
type Left = { center: L.LatLng; zoom: number; moves: number; places: Map<string, Place>; away?: string[] };
/** Someone who comes back and opens the next place so soon meets the map still on its way: it is as good as there. */
const ON_ITS_WAY_MS = 800;
/** Back on the list, the map is where it was before a place (or anything else) was opened, and after a search where it was
 *  before that, unless the person has moved it
 *  since, or the list shows other places now. firstLook: the look at the places that a place opened by a link came before;
 *  it answers whether it was still to come. */
function useLookAgain(parts: MapParts, firstLook: () => boolean) {
  const later = useRef(firstLook);
  later.current = firstLook;
  useEffect(() => {
    let left: Left | null = null;
    /** The map before the search was opened, while it is. fitTick: the category and the filters then. */
    let beforeSearch: (Left & { fitTick: number }) | null = null;
    let backAt = -Infinity;
    let frame = 0;
    const leave = (places: Map<string, Place>) => {
      const { map, moves } = parts;
      const same = left?.moves === moves && performance.now() - backAt < ON_ITS_WAY_MS;
      left = same ? { ...left!, places } : { ...headedFor(map), moves, places };
    };
    const comeBack = (sel: string | null) => {
      if (later.current() || !left || left.moves !== parts.moves) return;
      if (useLoc.getState().centred) return; // it follows the phone
      if (sel && !left.places.has(sel)) return; // a new place: it stays in sight
      backAt = performance.now();
      const { center, zoom, away } = left;
      const { map } = parts;
      let asked = false; // whatever led back wants to show something itself ("Show them on the map")
      const other = () => (asked = true);
      map.once("movestart", other);
      frame = requestAnimationFrame(() => {
        map.off("movestart", other);
        if (asked) return;
        go(map, center, zoom);
        if (away) useFurtherAway.setState({ ids: away });
      });
    };
    /** What the search showed is over: back to where the map was, or a place that is still open leads back there later. */
    const searchOver = (s: ReturnType<typeof useApp.getState>) => {
      const was = beforeSearch;
      beforeSearch = null;
      if (!was || was.moves !== parts.moves || was.fitTick !== s.fitTick || useLoc.getState().centred) return;
      if (s.view !== "list") left = was;
      else {
        const now = headedFor(parts.map);
        if (!was.center.equals(now.center) || was.zoom !== now.zoom) go(parts.map, was.center, was.zoom);
        useFurtherAway.setState({ ids: was.away ?? [] });
      }
    };
    const stop = useApp.subscribe((s, was) => {
      if (s.searching && !was.searching && s.loaded) {
        const { map, moves } = parts;
        const now = { ...headedFor(map), moves, places: s.places, away: useFurtherAway.getState().ids };
        beforeSearch = { ...((s.view !== "list" && left) || now), fitTick: s.fitTick };
      } else if (!s.searching && was.searching) searchOver(s);
      if (s.view === was.view || (s.view !== "list" && was.view !== "list")) return;
      cancelAnimationFrame(frame);
      if (was.view === "list") leave(was.places);
      else if (s.fitTick !== was.fitTick || s.q !== was.q) backAt = -Infinity;
      else comeBack(was.sel);
    });
    return () => {
      stop();
      cancelAnimationFrame(frame);
    };
  }, []);
}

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
    const byHand = (e?: Event | L.LeafletEvent) => {
      if (!(e instanceof KeyboardEvent) || MOVING_KEY.test(e.key)) parts.moves++;
      letGo();
      parts.movedByHand ||= !isWorld(TRIP); // (the whole world is no place to stay at)
    };
    map.on("dragstart", byHand);
    for (const event of BY_HAND) box.addEventListener(event, byHand, { passive: true });
    return () => {
      for (const event of BY_HAND) box.removeEventListener(event, byHand);
    };
  }, []);
  // The pill "4 places further away" was pressed: all of them, as asked for as by a finger.
  const everyPlace = useRef(() => {});
  everyPlace.current = () => {
    letGo();
    parts.moves++;
    parts.movedByHand = true;
    showAll(parts.map, rows, places, homeId);
  };
  useEffect(() => {
    const all = () => everyPlace.current();
    addEventListener(SHOW_ALL, all);
    return () => removeEventListener(SHOW_ALL, all);
  }, []);
  // It goes also when the person has found them alone.
  useEffect(() => {
    const { map } = parts;
    const look = () => {
      const { ids } = useFurtherAway.getState();
      if (!ids.length) return;
      const { places } = useApp.getState();
      const view = map.getBounds();
      const seen = ids.every((id) => {
        const place = places.get(id);
        return !hasPos(place) || view.contains([place.lat, place.lng]);
      });
      if (seen) useFurtherAway.setState({ ids: [] });
    };
    map.on("moveend", look);
    return () => {
      map.off("moveend", look);
    };
  }, []);
  const looked = useRef(false);
  const due = useRef(false); // …and a place was opened before it
  useEffect(() => {
    if (!fitTick) return;
    due.current = false; // this is a look at the places: none is still to come
    show();
  }, [fitTick]);
  useLookAgain(parts, () => {
    if (!due.current) return false;
    due.current = false;
    if (!parts.movedByHand) show();
    return true;
  });
  useEffect(() => {
    if (looked.current || !loaded) return;
    if (!hasPos(stay) && !rows.some(([, place]) => hasPos(place))) return;
    looked.current = true;
    const { view, sel, picking } = useApp.getState();
    // A link's place comes first: looking at all of them for a moment would only be a jump.
    const opening = linkedPlace() ?? (view === "detail" ? sel : null);
    due.current = !!opening && hasPos(places.get(opening));
    if (!due.current && !parts.movedByHand && !picking) show(true); // (nor away from under a pin that is being dropped)
  }, [loaded, rows, homeId, places]);
  useEffect(() => {
    if (!q) return;
    const timer = setTimeout(() => {
      // (not when a place was opened, or a point is being chosen, in the meantime)
      const { view, picking } = useApp.getState();
      if (view !== "list" || picking) return;
      due.current = false;
      show();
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
      lookAt(map, spot, zoom);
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
    if (noPlaces && !parts.movedByHand) lookAtStart(map, trip);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area]);
}
