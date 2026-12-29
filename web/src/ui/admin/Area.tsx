// Settings → Map area: where the map opens, how far it goes, and the part "Save map offline" saves. A small drawing
// (AreaPicture.tsx) shows both with the trip's places, and places that would fall outside are named before anything is saved.
import { useMemo, useState } from "react";
import type { Bounds, LatLng } from "../../../../lib/geo.ts";
import { useApp } from "../../data/store";
import type { Found } from "../../lib/geocode";
import type { Place } from "../../lib/places";
import { OfflinePanel } from "../../map/OfflinePanel";
import { planAreas } from "../../map/offline";
import { sizeOf, useSavedMap } from "../../map/savedMapState";
import { field, t as tt, tn, useT } from "../../i18n";
import { areaOf, around, boxAround, common, middle, offlineSize, outside, union } from "../home/area";
import { Destination } from "../home/Destination";
import { AreaPicture } from "./AreaPicture";
import type { Data } from "./merge";
import { distance, download } from "./numbers";
import { Trouble, useAskBeforeLeaving, useFields, useSave } from "./save";
import { SaveBar } from "./SaveBar";

/** What is set here. offline: the part that "Save map offline" saves, or null for around the places. */
type Area = { center: LatLng; bounds: Bounds | null; offline: Bounds | null; city?: string };
const read = (data: Data): Area => {
  const bounds = (data.bounds as Bounds) || null;
  const center = (data.center as LatLng) || (bounds ? middle(bounds) : { lat: 20, lng: 0 });
  return { center, bounds, offline: (data.offline as { bounds?: Bounds })?.bounds || null };
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Kilometres around the centre, for the offline part. */
const RADII = [2, 4, 7, 12, 20, 35, 60];

/** How big an offline part is, as the panel below says it. drawn: the map has been on screen, so the guess is a good one
 *  (map/savedMapState.ts). */
function sizeNow(bounds: Bounds, drawn: boolean) {
  const { bytes, fits } = offlineSize(bounds);
  return { fits, bytes: drawn ? sizeOf({ bounds, estBytes: bytes }) : bytes };
}
/** Choices for the offline part, as long as they may be saved: so many km around the centre, but not outside the area. */
function offlineChoices({ bounds, center }: Area, drawn: boolean) {
  if (!bounds) return [];
  return RADII.flatMap((km) => {
    const box = common(boxAround(center, km), bounds);
    if (!box) return [];
    const { fits, bytes } = sizeNow(box, drawn);
    return fits ? [{ km, box, bytes }] : [];
  }).filter((choice, i, all) => !i || !same(choice.box, all[i - 1].box));
}
/** The size of an offline part that is none of the choices. */
const sizeText = ({ bytes, fits }: { bytes: number; fits: boolean }) =>
  fits ? tt("As it is now · about {size}", { size: download(bytes) }) : tt("As it is now: too big to save");

/** Settings → Map area. */
export function AreaSettings() {
  const t = useT();
  const saving = useSave();
  const all = useApp((s) => s.places);
  const trip = useApp((s) => s.trip);
  const inMiles = trip.units === "mi";
  const places = useMemo(() => [...all.values()], [all]);
  const { form: area, setForm: setArea, sent, answered } = useFields(() => read(saving.data));
  const [picking, setPicking] = useState(!saving.data.bounds); // another town or region
  const dirty = !same(area, read(saving.data));
  const left = area.bounds ? outside(places, area.bounds) : []; // places that the map would leave out
  useAskBeforeLeaving(dirty);
  const drawn = useSavedMap((s) => s.drawn);
  const saved = useMemo(() => planAreas(places, trip)[0], [places, trip, drawn]);
  const sizes = useMemo(() => offlineChoices(area, drawn), [area.bounds, area.center, drawn]);
  const chosen = sizes.find((size) => same(size.box, area.offline));
  const name = (p: Place) => field(p, "name");
  /** Make the area as big as these places need. */
  const include = (some: Place[]) => {
    const box = around(some);
    if (box) setArea((old) => ({ ...old, bounds: old.bounds ? union(old.bounds, box) : box }));
  };
  const save = async (area: Area) => {
    sent();
    const data = await saving.save({
      center: area.center,
      bounds: area.bounds,
      offline: area.offline ? { bounds: area.offline } : null,
      ...(area.city && !saving.data.city ? { city: area.city } : {}),
    });
    if (data) answered(read(data));
    return !!data;
  };
  /** Another town or region. The first one of a trip is only a choice, so it is saved at once, unless it would leave places
   *  out: the bar with Save then waits, as after any other change. */
  const moveTo = async (found: Found) => {
    const { center, bounds, offline } = areaOf(found, trip.travel === "drive");
    const next = { center, bounds, offline: offline?.bounds || null, city: found.name.slice(0, 60) };
    const isFirst = !saving.data.bounds && !outside(places, bounds).length;
    if (!isFirst || !(await save(next))) setArea(next);
    setPicking(false);
  };
  return (
    <div className="form fill" id="areaForm">
      {area.bounds && <AreaPicture bounds={area.bounds} offline={area.offline} places={places} inMiles={inMiles} />}
      {!area.bounds && <p>{t("The map has no area yet, so it shows the whole world.")}</p>}
      {picking ? (
        <>
          <Destination label={t("Where to?")} start={area.bounds ? "" : trip.city} onPick={moveTo} />
          {!!area.bounds && (
            <button type="button" className="btn small-btn" onClick={() => setPicking(false)}>
              {t("Cancel")}
            </button>
          )}
        </>
      ) : (
        <div className="row">
          <button type="button" className="btn" onClick={() => setPicking(true)}>
            {t("Move it to another place…")}
          </button>
          {places.some((p) => p.lat != null) && (
            <button type="button" className="btn" onClick={() => include(places)}>
              {t("Fit all places")}
            </button>
          )}
        </div>
      )}
      {left.length > 0 && (
        <div className="rollbox" role="status" id="areaOutside">
          <p>
            {tn(
              left.length,
              "{n} place lies outside this area, where the map doesn’t go:",
              "{n} places lie outside this area, where the map doesn’t go:",
            )}{" "}
            {left.slice(0, 3).map(name).join(", ")}
            {left.length > 3 ? "…" : ""}
          </p>
          <div className="row">
            <button type="button" className="btn small-btn" onClick={() => include(left)}>
              {t("Make the area bigger")}
            </button>
          </div>
        </div>
      )}
      {area.bounds && (
        <label>
          {t("Saved for offline use")}
          <select
            id="offsize"
            value={chosen?.km ?? (area.offline ? "own" : "")}
            onChange={(e) => {
              const size = sizes.find(({ km }) => String(km) === e.target.value);
              if (e.target.value !== "own") setArea({ ...area, offline: size ? size.box : null });
            }}
          >
            <option value="">{t("Around the places")}</option>
            {area.offline && !chosen && <option value="own">{sizeText(sizeNow(area.offline, drawn))}</option>}
            {sizes.map(({ km, bytes }) => (
              <option key={km} value={km}>
                {t("{distance} around the centre · about {size}", {
                  distance: distance(km, inMiles),
                  size: download(bytes),
                })}
              </option>
            ))}
          </select>
          <span className="small">{t("Each device saves it only when its owner presses the button.")}</span>
        </label>
      )}
      <Trouble
        saving={saving}
        onData={(data, over) => answered({ ...read(data), ...(over ? {} : { city: area.city }) })}
      />
      {!dirty && saved && "caches" in window && <OfflinePanel area={saved} />}
      {dirty && area.bounds && (
        <SaveBar id="areaSave" label={t("Save the area")} busy={saving.busy} onSave={() => save(area)} />
      )}
    </div>
  );
}
