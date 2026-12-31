// What a tap on the map does, and how the mouse shows which pin and which card belong together. (Markers answer for themselves: markers.ts.)
import L from "leaflet";
import { useApp } from "../data/store";
import { field } from "../i18n";
import { isWide } from "../lib/layout";
import { catSvg, categoryColor } from "../lib/places";
import type { MapParts, Pin } from "./parts";

/** A tap: chooses the point while one is being chosen, else opens the place there, else closes the drawer. */
export function openOnTap({ map, pinLayer }: MapParts) {
  map.on("click", (e: L.LeafletMouseEvent) => {
    const app = useApp.getState();
    if (app.picking) {
      app.picking(e.latlng);
      return;
    }
    const pin = pinLayer.pinAt(e.containerPoint);
    if (pin) app.openDetail(pin.id);
    else if (app.snap > 0 && !isWide()) app.setSnap(0);
  });
}

/** How a place is pointed at: on the map, or by its card in the list. */
type From = "map" | "card";

/** The pin of a place that is pointed at: larger, over all others. The canvas goes on drawing its own under it. dot: a dot
 *  under the mouse only grows a little, where it is: a whole pin there would cover the others beside it. */
function liftedPin({ id, place }: Pin, at: L.LatLng, dot: boolean) {
  const looks = ["pin", place.must ? "must" : "", place.done ? "done" : "", dot ? "liftdot" : "lift"].join(" ");
  const size = dot ? 18 : 30;
  const icon = L.divIcon({
    className: "",
    html: `<div class="${looks}" data-pin="${encodeURIComponent(id)}" style="--c:${categoryColor(place.cat)}">${catSvg(place.cat)}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, dot ? size / 2 : size],
  });
  return L.marker(at, { icon, zIndexOffset: 1040, interactive: false, keyboard: false });
}

/** With a mouse, the map and the list show which pin belongs to which card: the place under the mouse, on either side, has
 *  its pin lifted and named, and its card tinted. A card that has the keyboard's focus does the same. Nothing is scrolled
 *  or moved, and React draws nothing again. Returns how to stop that. */
export function pointBothWays(parts: MapParts) {
  const { map, pinLayer } = parts;
  const box = map.getContainer();
  if (!matchMedia("(hover: hover) and (pointer: fine)").matches) return () => {};
  const tip = L.tooltip({ direction: "top", className: "pintip", opacity: 1, offset: [0, -40] });
  let over: { id: string; from: From; pin: L.Marker; card: Element | null } | null = null;
  let frame = 0;
  const ends = new AbortController();
  const { signal } = ends;

  /** Where a place is drawn, which is not always its own spot (declutter.ts), and whether it is a dot there. */
  const drawnAt = (pin: Pin) => {
    const mark = pinLayer.marks()[parts.pins.indexOf(pin)];
    if (!mark) return { at: pin.at, dot: false };
    return { at: map.unproject([mark.x, mark.dot ? mark.y : mark.y + mark.r]), dot: mark.dot };
  };

  const show = (pin: Pin | undefined, from: From) => {
    if (pin?.id === over?.id && from === over?.from) return;
    over?.pin.remove();
    over?.card?.classList.remove("pointed");
    over = null;
    box.classList.toggle("overpin", !!pin && from === "map");
    if (!pin) {
      tip.remove();
      return;
    }
    const card = document.querySelector(`.card[data-id="${CSS.escape(pin.id)}"]`);
    if (from === "map") card?.classList.add("pointed");
    const { at, dot } = from === "map" ? drawnAt(pin) : { at: pin.at, dot: false };
    over = { id: pin.id, from, pin: liftedPin(pin, at, dot).addTo(map), card };
    const name = document.createElement("span");
    name.textContent = field(pin.place, "name"); // text, never HTML
    tip.setContent(name).setLatLng(at).addTo(map);
  };
  /** Once in a frame, however many events come: the last one says what is pointed at. */
  const soon = (find: () => Pin | undefined, from: From) => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => show(find(), from));
  };
  const onMap = (e: MouseEvent) => {
    const free =
      e.type === "mousemove" &&
      !e.buttons &&
      !useApp.getState().picking &&
      !(e.target as Element).closest(".leaflet-marker-icon");
    soon(() => (free ? pinLayer.pinAt(map.mouseEventToContainerPoint(e)) : undefined), "map");
  };
  for (const event of ["mousemove", "mouseleave"] as const) box.addEventListener(event, onMap, { signal });

  // (On the document: the cards come and go.)
  const onCard = (e: Event) => {
    if (!isWide() || (e.type === "focusin" && !(e.target as Element).matches(":focus-visible"))) return;
    const id = (e.target as Element).closest?.<HTMLElement>(".card[data-id]")?.dataset.id;
    soon(() => (id ? parts.pins.find((pin) => pin.id === id) : undefined), "card");
  };
  for (const event of ["mouseover", "focusin"] as const) document.addEventListener(event, onCard, { signal });
  document.addEventListener("focusout", () => over?.from === "card" && soon(() => undefined, "card"), { signal });

  map.on("zoomstart movestart", () => over?.from === "map" && show(undefined, "map"));
  // Other places, or another screen: what was pointed at may be gone, and its card is not told.
  const stopStore = useApp.subscribe((now, was) => {
    if (over && (["view", "sel", "places", "cat", "sub", "q", "filters"] as const).some((key) => now[key] !== was[key]))
      show(undefined, over.from);
  });
  return () => {
    cancelAnimationFrame(frame);
    ends.abort();
    stopStore();
  };
}
