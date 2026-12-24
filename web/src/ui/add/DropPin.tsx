// Choosing a point on the map: move the map under the crosshair and press the button, or tap the spot. While the form is
// open, the chosen point also shows as a pin on the map.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import { useApp } from "../../data/store";
import { catSvg, categoryColor } from "../../lib/places";
import { isWide, visFor } from "../../lib/layout";
import { useBackStep } from "../../lib/nav";
import { useT } from "../../i18n";

/** A point on the map. */
export type At = { lat: number; lng: number };
/** The open map (map/useLeafletMap.ts puts it there). */
const theMap = () => (window as { __map?: L.Map }).__map;
/** Half the width of the panel on a wide screen: the free part of the map has its middle that much to the right. */
const HALF_PANEL = 217;
/** Show a point in the middle of what the panel leaves free. */
function show(map: L.Map, at: At, zoom: number, animate?: boolean) {
  const right = isWide() ? HALF_PANEL : 0;
  map.setView(map.unproject(map.project(at, zoom).subtract([right, 0]), zoom), zoom, { animate });
}

/** Show all these points, with the sheet half open (or the panel) beside them. */
export function showAll(points: At[]) {
  const map = theMap();
  if (!map || !points.length) return;
  const wide = isWide();
  // What is kept free around the points: the top left corner, and the bottom right one.
  const topLeft = L.point(wide ? 440 : 30, 120);
  const bottomRight = wide ? L.point(40, 40) : L.point(30, visFor(1, innerHeight, 0) + 20);
  const box = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
  const fits = Math.floor(map.getBoundsZoom(box, false, topLeft.add(bottomRight)));
  const zoom = Math.max(map.getMinZoom(), Math.min(16, fits));
  if (!Number.isFinite(zoom)) return;
  const middle = map
    .project(box.getSouthWest(), zoom)
    .add(map.project(box.getNorthEast(), zoom))
    .divideBy(2)
    .add(bottomRight.subtract(topLeft).divideBy(2));
  map.setView(map.unproject(middle, zoom), zoom);
}

/** Choose a point on the map. `at`: the point so far, to start from. The sheet closes meanwhile; pulling it up again and the phone's back button are the same as Cancel. */
export function DropPin({ at, onDone, onCancel }: { at: At | null; onDone: (p: At) => void; onCancel: () => void }) {
  const t = useT();
  const cross = useRef<HTMLDivElement>(null);
  const done = useRef({ onDone, onCancel });
  done.current = { onDone, onCancel };
  useBackStep(true, onCancel);
  /** The point under the crosshair. */
  const middle = () => {
    const map = theMap();
    const crosshair = cross.current?.getBoundingClientRect();
    const frame = map?.getContainer().getBoundingClientRect();
    if (!map || !crosshair || !frame) return;
    const x = crosshair.left + crosshair.width / 2 - frame.left;
    const y = crosshair.top + crosshair.height / 2 - frame.top;
    const { lat, lng } = map.containerPointToLatLng([x, y]);
    done.current.onDone({ lat, lng });
  };
  useEffect(() => {
    const map = theMap();
    useApp.setState({ snap: 0, picking: (p) => done.current.onDone({ lat: p.lat, lng: p.lng }) });
    if (map && at) show(map, at, Math.max(map.getZoom(), 16), false); // at once: the button takes what is under the crosshair
    // The map gets the focus (lib/focus.ts), so the arrow keys move it.
    const keys = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        done.current.onCancel();
      }
      if (e.key === "Enter" && e.target === map?.getContainer()) {
        e.preventDefault();
        middle();
      }
    };
    const stop = useApp.subscribe((s, was) => {
      if (s.snap > 0 && was.snap === 0 && !isWide() && s.picking) done.current.onCancel();
    });
    document.addEventListener("keydown", keys);
    return () => {
      stop();
      document.removeEventListener("keydown", keys);
      useApp.setState({ picking: null });
    };
  }, []);
  return createPortal(
    <>
      <p className="crosshint" role="status">
        {t("Move the map under the crosshair, or tap the spot")}
      </p>
      <div className="crosshair" ref={cross} aria-hidden="true" />
      <div className="pickbar" role="group" aria-label={t("Drop pin")}>
        <button type="button" className="btn" id="pinCancel" onClick={onCancel}>
          {t("Cancel")}
        </button>
        <button type="button" className="btn primary" id="pinHere" onClick={middle}>
          {t("Put the pin here")}
        </button>
      </div>
    </>,
    document.getElementById("app")!,
  );
}

/** The point as a pin on the map, moved into view beside the panel on a wide screen. null: none. */
export function usePinOnMap(at: At | null, cat: string) {
  const lat = at?.lat;
  const lng = at?.lng;
  useEffect(() => {
    const map = theMap();
    if (!map || lat === undefined || lng === undefined) return;
    const icon =
      cat === "stay"
        ? L.divIcon({
            className: "",
            html: `<div class="home">${catSvg(cat)}</div>`,
            iconSize: [42, 42],
            iconAnchor: [21, 21],
          })
        : L.divIcon({
            className: "",
            html: `<div class="pin sel" style="--c:${categoryColor(cat)}">${catSvg(cat)}</div>`,
            iconSize: [30, 30],
            iconAnchor: [15, 30],
          });
    const marker = L.marker([lat, lng], { icon, zIndexOffset: 1000, interactive: false, keyboard: false }).addTo(map);
    return () => {
      marker.remove();
    };
  }, [lat, lng, cat]);
  useEffect(() => {
    const map = theMap();
    if (map && isWide() && lat !== undefined && lng !== undefined) show(map, { lat, lng }, Math.max(map.getZoom(), 15));
  }, [lat, lng]);
}
