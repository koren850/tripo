// Choosing a point on the map: move the map under the crosshair and press the button, or tap the spot. While the form is
// open, the chosen point also shows as a pin on the map.
import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import L from "leaflet";
import { heightBeforeForm, useApp } from "../../data/store";
import { catSvg, categoryColor, personColor } from "../../lib/places";
import { isWide, useWide, visFor } from "../../lib/layout";
import { useBackStep } from "../../lib/nav";
import { meetIcon } from "../../map/useMeetPins";
import { STREETS, centreFor, go, lookAt, lookAtAll, middleAbove, pinAt, setCrosshair } from "../../map/view";
import { useT } from "../../i18n";

/** A point on the map. */
export type At = { lat: number; lng: number };
/** The open map (map/useLeafletMap.ts puts it there). */
const theMap = () => (window as { __map?: L.Map }).__map;
/** Show all these points, with the sheet half open (or the panel) beside them. */
export function showAll(points: At[]) {
  const map = theMap();
  if (map) lookAtAll(map, points.map(pinAt));
}

/** Choose a point on the map. `at`: the point so far, to start from; without one it starts at what the person was looking
 *  at. The sheet closes meanwhile; pulling it up again and the phone's back button are the same as Cancel. */
export function DropPin({ at, onDone, onCancel }: { at: At | null; onDone: (p: At) => void; onCancel: () => void }) {
  const t = useT();
  const wide = useWide();
  const cross = useRef<HTMLDivElement>(null);
  const done = useRef({ onDone, onCancel });
  done.current = { onDone, onCancel };
  useBackStep(true, onCancel);
  /** The chosen point. The map goes on beyond the date line, where a longitude would be more than 180. */
  const take = ({ lat, lng }: At) =>
    done.current.onDone({ lat, lng: Math.abs(lng) > 180 ? L.latLng(lat, lng).wrap().lng : lng });
  /** Where the crosshair stands, from the map's top left corner. */
  const crosshair = () => {
    const box = cross.current?.getBoundingClientRect();
    const frame = theMap()?.getContainer().getBoundingClientRect();
    return box && frame && L.point(box.left + box.width / 2 - frame.left, box.top + box.height / 2 - frame.top);
  };
  /** Take the point under it. */
  const middle = () => {
    const spot = crosshair();
    if (!spot) return;
    take(theMap()!.containerPointToLatLng(spot));
  };
  useEffect(() => {
    const map = theMap();
    const s = useApp.getState();
    // The middle of the free part, before the form came up over it. (A form can be opened from a closed drawer.)
    const wasClosed = s.view === "form" && heightBeforeForm(s) === 0;
    const free = () => middleAbove(wasClosed ? 0 : visFor(1, innerHeight, 0));
    const looked = map?.containerPointToLatLng(free());
    useApp.setState({ snap: 0, picking: take });
    let aimed = free();
    const aim = () => {
      aimed = crosshair() ?? free();
      setCrosshair(aimed);
    };
    aim();
    if (map && looked) {
      // At once: the button takes what is under the crosshair.
      const zoom = at ? Math.max(map.getZoom(), STREETS) : map.getZoom();
      go(map, centreFor(map, at ?? looked, zoom, aimed), zoom, true); // (or after a zoom that is on its way)
    }
    addEventListener("resize", aim);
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
      removeEventListener("resize", aim);
      setCrosshair(null);
      // What was under the crosshair goes to the free part, which is higher up when the drawer comes back.
      if (map) {
        const under = map.containerPointToLatLng(aimed);
        map.setView(centreFor(map, under, map.getZoom(), free()), map.getZoom(), { animate: false });
      }
      document.removeEventListener("keydown", keys);
      useApp.setState({ picking: null });
    };
  }, []);
  return createPortal(
    <>
      <p className="crosshint" role="status">
        {wide
          ? t("Move the map under the crosshair, or click the spot")
          : t("Move the map under the crosshair, or tap the spot")}
      </p>
      <div className="crosshair" ref={cross} aria-hidden="true" />
      <div className="pickbar" id="pickBar" role="group" aria-label={t("Pick on the map")}>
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

/** The point as a pin on the map. null: none. key: says when it looks different. */
function useIconOnMap(at: At | null, key: string, icon: () => L.DivIcon) {
  const lat = at?.lat;
  const lng = at?.lng;
  useEffect(() => {
    const map = theMap();
    if (!map || lat === undefined || lng === undefined) return;
    const marker = L.marker([lat, lng], {
      icon: icon(),
      zIndexOffset: 1000,
      interactive: false,
      keyboard: false,
    }).addTo(map);
    return () => {
      marker.remove();
    };
  }, [lat, lng, key]);
}
const placeIcon = (cat: string) =>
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

/** The point of a place that is being written, with its category's icon, moved into view beside the panel on a wide
 *  screen. */
export function usePinOnMap(at: At | null, cat: string) {
  useIconOnMap(at, cat, () => placeIcon(cat));
  useEffect(() => {
    const map = theMap();
    if (map && at && isWide()) lookAt(map, at, Math.max(map.getZoom(), 15));
  }, [at?.lat, at?.lng]);
}
/** A meeting point that isn't shared yet, moved into the free part of the map. me: whose it will be. */
export function useMeetOnMap(at: At | null, me: string | null) {
  useIconOnMap(at, me || "", () => meetIcon(personColor(me || "")));
  useEffect(() => {
    const map = theMap();
    if (map && at) lookAt(map, at, Math.max(map.getZoom(), STREETS));
  }, [at?.lat, at?.lng]);
}
