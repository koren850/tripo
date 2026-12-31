// The places on the map: which of them the canvas draws and in which order, the open place's own pin, and the stays.
import { useEffect, useMemo, useRef } from "react";
import L from "leaflet";
import { useApp } from "../data/store";
import { field, useLangKey } from "../i18n";
import { catSvg, categoryColor, hasPos, isStay, type Place } from "../lib/places";
import { useMyId, useRoster } from "../lib/roster";
import { useVisible, type Row } from "../lib/visible";
import { importance } from "./declutter";
import { FAR_BELOW, MORE_BADGE, ONE_SPOT, after, labelWidth, press, showMore } from "./markers";
import type { MapParts, Pin } from "./parts";
import { drawStays, noStays, stackStays } from "./stays";

/** The visible places with a position, the most important first (the same order on every phone, whatever the list is
 *  sorted by). The open one has a pin of its own, and a stay that was searched for its house. */
const pinsOf = (rows: Row[], open: string | null, wants: (id: string) => number | undefined): Pin[] =>
  rows
    .filter(([id, place]) => hasPos(place) && !isStay(place) && id !== open)
    .map(([id, place]) => ({ id, place, weight: importance(place, wants(id)) }))
    .sort((a, b) => b.weight - a.weight || (a.id < b.id ? -1 : 1))
    .map(({ id, place }) => ({ id, place, at: L.latLng(place.lat as number, place.lng as number) }));

/** Whether a place is drawn the same. */
const looksLike = (a: Place, b: Place) =>
  a === b || (a.lat === b.lat && a.lng === b.lng && a.cat === b.cat && !a.must === !b.must && !a.done === !b.done);
/** The pins that are on the map, when nobody could tell the new ones from them: most changes of a place, and most hearts,
 *  leave the map as it is. They get the places as they are now. */
function keepPins(shown: Pin[], next: Pin[]): Pin[] {
  const same =
    shown.length === next.length && shown.every((p, i) => p.id === next[i].id && looksLike(p.place, next[i].place));
  if (!same) return next;
  shown.forEach((pin, i) => {
    pin.place = next[i].place;
  });
  return shown;
}

/** Up to so many places each get a full pin first, also right beside a stay or a meeting point. */
const FEW_PINS = 10;

/** What the open place's pin keeps free: its head, and the name under its tip (map.css: .pin.sel and .pinname). */
const OPEN_PIN = { r: 26, dy: -25, labelY: 8 };

/** The open place's pin: a marker, on top of all others, larger than they are and with its name. fresh: it has just been
 *  opened, and its pin grows. */
function addOpenPin(parts: MapParts, id: string, place: Place & { lat: number; lng: number }, fresh: boolean) {
  const { map } = parts;
  const looks = ["pin", place.must ? "must" : "", place.done ? "done" : "", "sel", fresh ? "fresh" : ""].join(" ");
  const icon = L.divIcon({
    className: "",
    html: `<div class="${looks}" style="--c:${categoryColor(place.cat)}">${catSvg(place.cat)}</div><span class="pinname" dir="auto" aria-hidden="true"></span>${MORE_BADGE}`,
    iconSize: [30, 30],
    iconAnchor: [15, 30],
  });
  // (Not a stop for the Tab key: its page is open. Over the stays, which may be at the same address.)
  const marker = L.marker([place.lat, place.lng], {
    icon,
    zIndexOffset: 1050,
    title: field(place, "name"),
    keyboard: false,
  }).addTo(map);
  marker.getElement()!.querySelector(".pinname")!.textContent = field(place, "name"); // text, never HTML
  // Several places in one building: zooming in can't part them, so the pin says how many more and a tap opens the next.
  const others = () => {
    const at = map.project(marker.getLatLng());
    return parts.pins.filter((pin) => map.project(pin.at).distanceTo(at) < ONE_SPOT).map((pin) => pin.id);
  };
  const count = () => showMore(marker, others().length);
  count();
  map.on("zoomend", count);
  marker.on("remove", () => map.off("zoomend", count));
  const openNext = () => {
    const next = after(others(), id);
    if (next) useApp.getState().openDetail(next);
  };
  marker.on("click", () => press(marker, openNext));
  return marker;
}

/** Draws the places again whenever something they show has changed. */
export function usePins(parts: MapParts) {
  const { rows } = useVisible();
  const places = useApp((s) => s.places);
  const marks = useApp((s) => s.marks);
  const sel = useApp((s) => s.sel);
  const homeId = useApp((s) => s.homeId);
  const trip = useApp((s) => s.trip);
  const me = useMyId();
  const people = useRoster();
  const langKey = useLangKey();
  const openPin = useRef<L.Marker | null>(null);
  const opened = useRef<string | null>(null);
  const stays = useRef(noStays()).current;
  const painted = useRef<unknown[]>([]); // what the last drawing was made of
  const pins = useMemo(() => pinsOf(rows, sel, (id) => marks.get(id)?.length), [rows, sel, marks]);

  useEffect(() => {
    const { map } = parts;
    const sought = !!useApp.getState().q.trim() || pins.length <= FEW_PINS;
    parts.pins = sought === parts.sought ? keepPins(parts.pins, pins) : pins;
    parts.sought = sought;

    openPin.current?.remove();
    openPin.current = null;
    const open = sel ? places.get(sel) : undefined;
    if (sel && hasPos(open) && !isStay(open)) openPin.current = addOpenPin(parts, sel, open, opened.current !== sel);
    opened.current = sel;

    const viewer = { sel, homeId, me };
    const houses = drawStays(parts, stays, places, viewer);
    const stack = stackStays(map, stays, viewer);
    const zoomed = () => {
      map.getContainer().classList.toggle("far", map.getZoom() < FAR_BELOW); // (map.css: smaller houses)
      stack();
    };
    zoomed();
    map.on("zoomend", zoomed);

    const openAt = openPin.current?.getLatLng();
    const fixed = openAt ? [{ at: openAt, ...OPEN_PIN, label: labelWidth(field(open!, "name")) }, ...houses] : houses;
    if (JSON.stringify(fixed) !== JSON.stringify(parts.fixed)) parts.fixed = fixed;
    const now = [parts.pins, parts.fixed, trip, langKey];
    if (now.some((one, i) => one !== painted.current[i])) parts.pinLayer.paint();
    painted.current = now;
    return () => {
      map.off("zoomend", zoomed);
    };
  }, [pins, sel, places, me, people, homeId, langKey, trip]); // (trip: new category icons or colours repaint the pins)
}
