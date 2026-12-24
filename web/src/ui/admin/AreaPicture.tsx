// The map area as a drawing, not a map: nothing is fetched for it. It shows how far the map goes, the part that is saved
// for offline use, and the places.
import type { Bounds } from "../../../../lib/geo.js";
import { categoryColor, isStay, type Place } from "../../lib/places";
import { useT } from "../../i18n";
import { widthAndHeight } from "./numbers";

const KM_PER_DEGREE = 111.32; // of latitude
/** How many km wide (across its middle) and high an area is. */
function sizeOf([[south, west], [north, east]]: Bounds): [number, number] {
  const middle = ((south + north) / 2) * (Math.PI / 180);
  return [(east - west) * KM_PER_DEGREE * Math.cos(middle), (north - south) * KM_PER_DEGREE];
}

/** A box in the drawing: its edges as parts of the whole picture (0 to 1), counted from the top left. */
type Box = { left: number; top: number; right: number; bottom: number };
const percent = (part: number) => `${(part * 100).toFixed(2)}%`;
/** Below this part of the picture's height there is no room for a line of text under a box. */
const LINE = 0.16;

/** Where the name of the offline part stands: under its box, or inside at its bottom when there is no room under it. It
 *  starts at the box's side that is nearer to the picture's edge, so that it grows to where there is room. */
function besideBox({ left, right, bottom }: Box) {
  const isLeftHalf = left + right < 1;
  return {
    ...(1 - bottom > LINE ? { top: percent(bottom) } : { bottom: percent(1 - bottom) }),
    ...(isLeftHalf ? { left: percent(left) } : { right: percent(1 - right) }),
  };
}

/** offline: null when it is made from where the places are. The unit of the drawing is a degree of latitude. */
export function AreaPicture({
  bounds,
  offline,
  places,
  inMiles,
}: {
  bounds: Bounds;
  offline: Bounds | null;
  places: Place[];
  inMiles: boolean;
}) {
  const t = useT();
  const [[south, west], [north, east]] = bounds;
  // A degree of longitude gets shorter towards the poles.
  const narrowing = Math.max(0.1, Math.cos((((south + north) / 2) * Math.PI) / 180));
  const x = (lng: number) => (lng - west) * narrowing;
  const y = (lat: number) => north - lat;
  const areaWidth = x(east);
  const areaHeight = y(south);
  const inner = Math.max(areaWidth, areaHeight * 1.6); // the picture is 1.6 times as wide as high
  const pad = inner * 0.06;
  const width = inner + 2 * pad;
  const height = inner / 1.6 + 2 * pad;
  const startX = (areaWidth - width) / 2;
  const startY = (areaHeight - height) / 2;
  const dot = inner / 90;
  const boxOf = ([[s, w], [n, e]]: Bounds): Box => ({
    left: (x(w) - startX) / width,
    right: (x(e) - startX) / width,
    top: (y(n) - startY) / height,
    bottom: (y(s) - startY) / height,
  });
  const rect = ([[s, w], [n, e]]: Bounds, className: string) => (
    <rect className={className} x={x(w)} y={y(n)} width={x(e) - x(w)} height={y(s) - y(n)} rx={dot} />
  );
  const area = boxOf(bounds);
  const areaName = t("Trip area: {size}", { size: widthAndHeight(sizeOf(bounds), inMiles) });
  const offlineName = offline && t("Saved offline: {size}", { size: widthAndHeight(sizeOf(offline), inMiles) });
  return (
    <figure className="areafig">
      <div className="areapic">
        <svg
          viewBox={[startX, startY, width, height].join(" ")}
          role="img"
          aria-label={[areaName, offlineName].filter(Boolean).join(". ")}
        >
          {rect(bounds, "abox")}
          {offline && rect(offline, "aoff")}
          {places
            .filter((p) => typeof p.lat === "number" && typeof p.lng === "number")
            .map((p, i) => (
              <circle
                key={i}
                cx={x(p.lng!)}
                cy={y(p.lat!)}
                r={isStay(p) ? dot * 1.5 : dot}
                fill={categoryColor(p.cat)}
              />
            ))}
        </svg>
        <span aria-hidden="true" style={{ left: percent(area.left), top: percent(area.top) }}>
          {areaName}
        </span>
        {offline && (
          <span aria-hidden="true" className="off" style={besideBox(boxOf(offline))}>
            {offlineName}
          </span>
        )}
      </div>
      <figcaption>
        <span>
          <i className="abox" /> {t("how far the map goes")}
        </span>
        {offline && (
          <span>
            <i className="aoff" /> {t("what is saved for offline use")}
          </span>
        )}
        {places.length > 0 && (
          <span>
            <i className="adot" /> {t("the places")}
          </span>
        )}
      </figcaption>
    </figure>
  );
}
