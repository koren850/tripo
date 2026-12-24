// Settings → Map area: where the map opens, how far it goes, and the part "Save map offline" saves. A small drawing shows
// both with the trip's places, and places that would fall outside are named before anything is saved.
import { useMemo, useState } from "react";
import type { Bounds, LatLng } from "../../../../lib/geo.js";
import { useApp } from "../../data/store";
import { categoryColor, isStay, type Place } from "../../lib/places";
import { OfflinePanel } from "../../map/OfflineMap";
import { planAreas } from "../../map/offline";
import { field, t as tt, tn, useT } from "../../i18n";
import { areaOf, around, boxAround, common, middle, offlineSize, outside, union } from "../home/area";
import { Destination } from "../home/Destination";
import { mb } from "../home/Move";
import type { Data } from "./merge";
import { Trouble, useFields, useSave, useUnsaved } from "./save";

/** What is set here. offline: the part that "Save map offline" saves, or null for around the places. */
type Area = { center: LatLng; bounds: Bounds | null; offline: Bounds | null; city?: string };
const read = (d: Data): Area => {
  const bounds = (d.bounds as Bounds) || null;
  const center = (d.center as LatLng) || (bounds ? middle(bounds) : { lat: 20, lng: 0 });
  return { center, bounds, offline: (d.offline as { bounds?: Bounds })?.bounds || null };
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Kilometres around the centre, for the offline part. */
const RADII = [2, 4, 7, 12, 20, 35, 60];

/** The area as a drawing, not a map: nothing is fetched for it. Its unit is a degree of latitude; the corner is north-west. */
function Picture({ area, places }: { area: Area; places: Place[] }) {
  const t = useT();
  if (!area.bounds) return null;
  const [[south, west], [north, east]] = area.bounds;
  // A degree of longitude gets shorter towards the poles.
  const narrowing = Math.max(0.1, Math.cos((((south + north) / 2) * Math.PI) / 180));
  const x = (lng: number) => (lng - west) * narrowing;
  const y = (lat: number) => north - lat;
  const width = x(east);
  const height = y(south);
  const size = Math.max(width, height * 1.6); // the picture is 1.6 times as wide as high
  const pad = size * 0.06;
  const dot = size / 90;
  const viewBox = [
    width / 2 - size / 2 - pad,
    height / 2 - size / 3.2 - pad,
    size + 2 * pad,
    size / 1.6 + 2 * pad,
  ].join(" ");
  const box = ([[bottom, left], [top, right]]: Bounds, cls: string) => (
    <rect className={cls} x={x(left)} y={y(top)} width={x(right) - x(left)} height={y(bottom) - y(top)} rx={dot} />
  );
  return (
    <svg
      className="areapic"
      viewBox={viewBox}
      role="img"
      aria-label={t("The map area with its places, and the part that is saved for offline use")}
    >
      {box(area.bounds, "abox")}
      {area.offline && box(area.offline, "aoff")}
      {places
        .filter((p) => typeof p.lat === "number" && typeof p.lng === "number")
        .map((p, i) => (
          <circle key={i} cx={x(p.lng!)} cy={y(p.lat!)} r={isStay(p) ? dot * 1.5 : dot} fill={categoryColor(p.cat)} />
        ))}
    </svg>
  );
}

/** Choices for the offline part, as long as they may be saved: so many km around the centre, but not outside the area. */
function offlineChoices({ bounds, center }: Area) {
  if (!bounds) return [];
  return RADII.flatMap((km) => {
    const box = common(boxAround(center, km), bounds);
    if (!box) return [];
    const { fits, bytes } = offlineSize(box);
    return fits ? [{ km, box, bytes }] : [];
  }).filter((choice, i, all) => !i || !same(choice.box, all[i - 1].box));
}
/** The size of an offline part that is none of the choices. */
const sizeText = ({ bytes, fits }: { bytes: number; fits: boolean }) =>
  fits ? tt("As it is now · about {size} MB", { size: mb(bytes) }) : tt("As it is now: too big to save");

/** Settings → Map area. */
export function AreaSettings() {
  const t = useT();
  const s = useSave();
  const all = useApp((x) => x.places);
  const trip = useApp((x) => x.trip);
  const places = useMemo(() => [...all.values()], [all]);
  const { f: area, setF: setArea, sent, answered } = useFields(() => read(s.data));
  const [picking, setPicking] = useState(!s.data.bounds); // another town or region
  const dirty = !same(area, read(s.data));
  const left = area.bounds ? outside(places, area.bounds) : []; // places that the map would leave out
  useUnsaved(dirty);
  const saved = useMemo(() => planAreas(places, trip)[0], [places, trip]);
  const sizes = useMemo(() => offlineChoices(area), [area.bounds, area.center]);
  const chosen = sizes.find((size) => same(size.box, area.offline));
  const name = (p: Place) => field(p, "name");
  /** Make the area as big as these places need. */
  const include = (some: Place[]) => {
    const box = around(some);
    if (box) setArea((old) => ({ ...old, bounds: old.bounds ? union(old.bounds, box) : box }));
  };
  const save = async () => {
    sent();
    const data = await s.save({
      center: area.center,
      bounds: area.bounds,
      offline: area.offline ? { bounds: area.offline } : null,
      ...(area.city && !s.data.city ? { city: area.city } : {}),
    });
    if (data) answered(read(data));
  };
  return (
    <div className="form" id="areaForm">
      <Picture area={area} places={places} />
      {!area.bounds && <p>{t("The map has no area yet, so it shows the whole world.")}</p>}
      {picking ? (
        <>
          <Destination
            label={t("Where to?")}
            onPick={(found) => {
              const { center, bounds, offline } = areaOf(found, trip.travel === "drive");
              setArea({ center, bounds, offline: offline?.bounds || null, city: found.name.slice(0, 60) });
              setPicking(false);
            }}
          />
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
              {t("Hold all places")}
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
            {area.offline && !chosen && <option value="own">{sizeText(offlineSize(area.offline))}</option>}
            {sizes.map(({ km, bytes }) => (
              <option key={km} value={km}>
                {t("{km} km around the centre · about {size} MB", { km, size: mb(bytes) })}
              </option>
            ))}
          </select>
          <span className="small">{t("Each phone saves it only when its owner presses the button.")}</span>
        </label>
      )}
      <Trouble s={s} onData={(data, over) => answered({ ...read(data), ...(over ? {} : { city: area.city }) })} />
      <button
        type="button"
        className="btn primary"
        id="areaSave"
        disabled={s.busy || !dirty || !area.bounds}
        onClick={save}
      >
        {t("Save the area")}
      </button>
      {!dirty && saved && "caches" in window && <OfflinePanel area={saved} />}
    </div>
  );
}
