// Choosing a point on the map: move the map under the crosshair and press the button, or tap the spot. While the form is
// open, the chosen point also shows as a pin on the map.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import { useApp } from "../../data/store";
import { catSvg, col } from "../../lib/places";
import { isWide, visFor } from "../../lib/layout";
import { useBackStep } from "../../lib/nav";
import { useT } from "../../i18n";

/** A point on the map. */
export type At = { lat: number; lng: number };
/** The open map (map/MapView.tsx puts it there). */
const theMap = () => (window as { __map?: L.Map }).__map;
/** Show a point in the middle of what the panel leaves free. x, y: that middle, from the middle of the map. */
function show(map: L.Map, at: At, z: number, x = isWide() ? 217 : 0, y = 0, animate?: boolean) {
  map.setView(map.unproject(map.project(at, z).subtract([x, y]), z), z, { animate });
}

/** Show all these points, with the sheet half open (or the panel) beside them. */
export function showAll(points: At[]) {
  const map = theMap();
  if (!map || !points.length) return;
  const wide = isWide();
  const tl = L.point(wide ? 440 : 30, 120);
  const br = wide ? L.point(40, 40) : L.point(30, visFor(1, innerHeight, 0) + 20);
  const box = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
  const z = Math.max(map.getMinZoom(), Math.min(16, Math.floor(map.getBoundsZoom(box, false, tl.add(br)))));
  if (!Number.isFinite(z)) return;
  const mid = map
    .project(box.getSouthWest(), z)
    .add(map.project(box.getNorthEast(), z))
    .divideBy(2)
    .add(br.subtract(tl).divideBy(2));
  map.setView(map.unproject(mid, z), z);
}

/** `at`: the point so far, to start from. The sheet closes meanwhile; pulling it up again and the phone's back button are the same as Cancel. */
export function DropPin({ at, onDone, onCancel }: { at: At | null; onDone: (p: At) => void; onCancel: () => void }) {
  const t = useT();
  const cross = useRef<HTMLDivElement>(null);
  const done = useRef({ onDone, onCancel });
  done.current = { onDone, onCancel };
  useBackStep(true, onCancel);
  /** The point under the crosshair. */
  const middle = () => {
    const map = theMap();
    const c = cross.current?.getBoundingClientRect();
    const m = map?.getContainer().getBoundingClientRect();
    if (!map || !c || !m) return;
    const p = map.containerPointToLatLng([c.left + c.width / 2 - m.left, c.top + c.height / 2 - m.top]);
    done.current.onDone({ lat: p.lat, lng: p.lng });
  };
  useEffect(() => {
    const map = theMap();
    useApp.setState({ snap: 0, picking: (p) => done.current.onDone({ lat: p.lat, lng: p.lng }) });
    if (map && at) show(map, at, Math.max(map.getZoom(), 16), undefined, 0, false); // at once: the button takes what is under the crosshair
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
            html: `<div class="pin sel" style="--c:${col(cat)}">${catSvg(cat)}</div>`,
            iconSize: [30, 30],
            iconAnchor: [15, 30],
          });
    const m = L.marker([lat, lng], { icon, zIndexOffset: 1000, interactive: false, keyboard: false }).addTo(map);
    return () => {
      m.remove();
    };
  }, [lat, lng, cat]);
  useEffect(() => {
    const map = theMap();
    if (map && isWide() && lat !== undefined && lng !== undefined) show(map, { lat, lng }, Math.max(map.getZoom(), 15));
  }, [lat, lng]);
}
