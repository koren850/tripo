// Settings → Map area: where the map opens, how far it goes, and the part "Save map offline" saves. A small drawing shows
// both with the trip's places, and places that would fall outside are named before anything is saved.
import { useMemo, useState } from "react";
import type { Bounds, LatLng } from "../../../../lib/geo.js";
import { useApp } from "../../data/store";
import { col, isStay, type Place } from "../../lib/places";
import { OfflinePanel } from "../../map/OfflineMap";
import { planAreas } from "../../map/offline";
import { field, t as tt, tn, useT } from "../../i18n";
import { areaOf, around, boxAround, common, middle, offlineSize, outside, union } from "../home/area";
import { Destination } from "../home/Destination";
import { mb } from "../home/Move";
import { Trouble, useFields, useSave, useUnsaved } from "./save";

type Data = Record<string, unknown>;
type Area = { center: LatLng; bounds: Bounds | null; offline: Bounds | null; city?: string };
const read = (d: Data): Area => {
  const bounds = (d.bounds as Bounds) || null;
  const center = (d.center as LatLng) || (bounds ? middle(bounds) : { lat: 20, lng: 0 });
  return { center, bounds, offline: (d.offline as { bounds?: Bounds })?.bounds || null };
};
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const RADII = [2, 4, 7, 12, 20, 35, 60];

/** The area as a drawing, not a map: nothing is fetched for it. */
function Picture({ a, places }: { a: Area; places: Place[] }) {
  const t = useT();
  if (!a.bounds) return null;
  const [[s, w], [n, e]] = a.bounds;
  const k = Math.max(0.1, Math.cos((((s + n) / 2) * Math.PI) / 180));
  const W = (e - w) * k;
  const H = n - s;
  const size = Math.max(W, H * 1.6);
  const pad = size * 0.06;
  const x = (lng: number) => (lng - w) * k;
  const y = (lat: number) => n - lat;
  const r = size / 90;
  const box = (b: Bounds, cls: string) => (
    <rect
      className={cls}
      x={x(b[0][1])}
      y={y(b[1][0])}
      width={x(b[1][1]) - x(b[0][1])}
      height={y(b[0][0]) - y(b[1][0])}
      rx={r}
    />
  );
  return (
    <svg
      className="areapic"
      viewBox={`${W / 2 - size / 2 - pad} ${H / 2 - size / 3.2 - pad} ${size + 2 * pad} ${size / 1.6 + 2 * pad}`}
      role="img"
      aria-label={t("The map area with its places, and the part that is saved for offline use")}
    >
      {box(a.bounds, "abox")}
      {a.offline && box(a.offline, "aoff")}
      {places
        .filter((p) => typeof p.lat === "number" && typeof p.lng === "number")
        .map((p, i) => (
          <circle key={i} cx={x(p.lng!)} cy={y(p.lat!)} r={isStay(p) ? r * 1.5 : r} fill={col(p.cat)} />
        ))}
    </svg>
  );
}

/** Settings → Map area. */
export function AreaSettings() {
  const t = useT();
  const s = useSave();
  const all = useApp((x) => x.places);
  const trip = useApp((x) => x.trip);
  const places = useMemo(() => [...all.values()], [all]);
  const { f: a, setF: setA, sent, answered } = useFields(() => read(s.data));
  const [pick, setPick] = useState(!s.data.bounds);
  const dirty = !same(a, read(s.data));
  const left = a.bounds ? outside(places, a.bounds) : [];
  useUnsaved(dirty);
  const saved = useMemo(() => planAreas(places, trip)[0], [places, trip]);
  /** Choices for the offline part, as long as they may be saved. */
  const sizes = useMemo(
    () =>
      !a.bounds
        ? []
        : RADII.flatMap((km) => {
            const b = common(boxAround(a.center, km), a.bounds!);
            if (!b) return [];
            const o = offlineSize(b);
            return o.fits ? [{ km, b, bytes: o.bytes }] : [];
          }).filter((o, i, l) => !i || !same(o.b, l[i - 1].b)),
    [a.bounds, a.center],
  );
  const chosen = sizes.find((o) => same(o.b, a.offline));
  const name = (p: Place) => field(p, "name");
  const include = (b: Bounds) => setA((x) => ({ ...x, bounds: x.bounds ? union(x.bounds, b) : b }));
  const save = async () => {
    sent();
    const d = await s.save({
      center: a.center,
      bounds: a.bounds,
      offline: a.offline ? { bounds: a.offline } : null,
      ...(a.city && !s.data.city ? { city: a.city } : {}),
    });
    if (d) answered(read(d));
  };
  return (
    <div className="form" id="areaForm">
      <Picture a={a} places={places} />
      {!a.bounds && <p>{t("The map has no area yet, so it shows the whole world.")}</p>}
      {pick ? (
        <>
          <Destination
            label={t("Where to?")}
            onPick={(p) => {
              const n = areaOf(p, trip.travel === "drive");
              setA({
                center: n.center,
                bounds: n.bounds,
                offline: n.offline?.bounds || null,
                city: p.name.slice(0, 60),
              });
              setPick(false);
            }}
          />
          {!!a.bounds && (
            <button type="button" className="btn small-btn" onClick={() => setPick(false)}>
              {t("Cancel")}
            </button>
          )}
        </>
      ) : (
        <div className="row">
          <button type="button" className="btn" onClick={() => setPick(true)}>
            {t("Move it to another place…")}
          </button>
          {places.some((p) => p.lat != null) && (
            <button
              type="button"
              className="btn"
              onClick={() => {
                const b = around(places);
                if (b) include(b);
              }}
            >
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
            <button
              type="button"
              className="btn small-btn"
              onClick={() => {
                const b = around(left);
                if (b) include(b);
              }}
            >
              {t("Make the area bigger")}
            </button>
          </div>
        </div>
      )}
      {a.bounds && (
        <label>
          {t("Saved for offline use")}
          <select
            id="offsize"
            value={chosen ? chosen.km : a.offline ? "own" : ""}
            onChange={(e) => {
              const o = sizes.find((x) => String(x.km) === e.target.value);
              if (e.target.value !== "own") setA({ ...a, offline: o ? o.b : null });
            }}
          >
            <option value="">{t("Around the places")}</option>
            {a.offline && !chosen && <option value="own">{sizeText(offlineSize(a.offline))}</option>}
            {sizes.map((o) => (
              <option key={o.km} value={o.km}>
                {t("{km} km around the centre · about {size} MB", { km: o.km, size: mb(o.bytes) })}
              </option>
            ))}
          </select>
          <span className="small">{t("Each phone saves it only when its owner presses the button.")}</span>
        </label>
      )}
      <Trouble s={s} onData={(d, over) => answered({ ...read(d), ...(over ? {} : { city: a.city }) })} />
      <button
        type="button"
        className="btn primary"
        id="areaSave"
        disabled={s.busy || !dirty || !a.bounds}
        onClick={save}
      >
        {t("Save the area")}
      </button>
      {!dirty && saved && "caches" in window && <OfflinePanel area={saved} />}
    </div>
  );
}
const sizeText = (o: { bytes: number; fits: boolean }) =>
  o.fits ? tt("As it is now · about {size} MB", { size: mb(o.bytes) }) : tt("As it is now: too big to save");
