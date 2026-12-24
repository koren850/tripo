// What a tap on the map does, and the name that shows beside the mouse. (Markers answer for themselves: markers.ts.)
import L from "leaflet";
import { useApp } from "../data/store";
import { field } from "../i18n";
import { isWide } from "../lib/layout";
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

/** With a mouse: the name of the place under it. Returns how to stop that. */
export function nameUnderMouse(parts: MapParts) {
  const { map, pinLayer } = parts;
  const box = map.getContainer();
  const tip = L.tooltip({ direction: "top", className: "pintip", opacity: 1, offset: [0, -4] });
  let over: string | null = null; // the place whose name shows
  let frame = 0;
  let stopped = false;

  const show = (pin?: Pin) => {
    const id = pin?.id ?? null;
    if (id === over) return;
    over = id;
    box.classList.toggle("overpin", !!pin);
    if (!pin) {
      tip.remove();
      return;
    }
    const mark = pinLayer.marks()[parts.pins.indexOf(pin)];
    const origin = map.getPixelOrigin();
    const name = document.createElement("span");
    name.textContent = field(pin.place, "name"); // text, never HTML
    tip
      .setContent(name)
      .setLatLng(map.layerPointToLatLng(L.point(mark.x - origin.x, mark.y - mark.r - origin.y)))
      .addTo(map);
  };
  const onMouse = (e: MouseEvent) => {
    cancelAnimationFrame(frame);
    const free =
      e.type === "mousemove" &&
      !e.buttons &&
      !useApp.getState().picking &&
      !(e.target as Element).closest(".leaflet-marker-icon");
    frame = requestAnimationFrame(() => {
      if (!stopped) show(free ? pinLayer.pinAt(map.mouseEventToContainerPoint(e)) : undefined);
    });
  };
  if (matchMedia("(hover: hover) and (pointer: fine)").matches)
    for (const event of ["mousemove", "mouseleave"] as const) box.addEventListener(event, onMouse);
  map.on("zoomstart movestart", () => show());
  return () => {
    stopped = true;
  };
}
