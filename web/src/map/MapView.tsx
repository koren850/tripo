// The map (Leaflet): place pins drawn on a canvas, stays as houses, the "where am I" dot, and the limits and start view
// from the trip settings. The drawn map under them (streets, names) is base.ts: it is big, so it loads after the list is
// on screen, and everything here works without it. This file puts the parts together: each hook is one of them, in a file
// of its own, and what they share is in parts.ts.
import { useRef } from "react";
import { useApp } from "../data/store";
import { useT } from "../i18n";
import { tripCity } from "../lib/trip";
import { FurtherAway } from "./FurtherAway";
import MapFoot from "./MapFoot";
import { noParts } from "./parts";
import { useLeafletMap } from "./useLeafletMap";
import { useCentreOnOpened, useFlyTo, useGoHome, useShowPlaces, useTripArea } from "./useMapMoves";
import { useMeetPins } from "./useMeetPins";
import { useMyLocation } from "./useMyLocation";
import { usePins } from "./usePins";
import { ZoomButtons } from "./ZoomButtons";

/** The map with its pins: Leaflet for touches and pins, the drawn map (base.ts) below it. */
export default function MapView() {
  const t = useT();
  const picking = useApp((s) => !!s.picking);
  const trip = useApp((s) => s.trip);
  const parts = useRef(noParts()).current;
  const { box, noMap, tooFar } = useLeafletMap(parts); // first: the others need the map
  usePins(parts);
  useCentreOnOpened(parts);
  useShowPlaces(parts);
  useGoHome(parts);
  useMeetPins(parts);
  useFlyTo(parts);
  useTripArea(parts);
  useMyLocation(parts);

  const byKey = t(
    "The arrow keys move the map, plus and minus zoom. Enter puts the pin in the middle, Escape cancels.",
  );
  return (
    <>
      <div
        id="map"
        ref={box}
        role="region"
        aria-label={trip.city ? t("Map of {city}", { city: tripCity() }) : t("Map")}
        aria-describedby="mapHow"
      />
      <p id="mapHow" hidden>
        {picking
          ? byKey
          : t(
              "The arrow keys move the map, plus and minus zoom. Stays and meeting points are buttons on the map; every other place is in the list.",
            )}
      </p>
      {picking && (
        <>
          <div id="aim" className="aim" aria-hidden="true" />
          <div className="pick-hint bykey" aria-hidden="true">
            {byKey}
          </div>
        </>
      )}
      {tooFar && !noMap && (
        <p className="nomap" role="status">
          {t("Zoom in to see the saved map.")}
        </p>
      )}
      {noMap && (
        <p className="nomap" role="status">
          {t("The map can’t be shown here. The list and the pins still work.")}
        </p>
      )}
      <FurtherAway />
      <ZoomButtons parts={parts} />
      <MapFoot />
    </>
  );
}
