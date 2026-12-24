// One place of a file that is being looked at (Review.tsx).
import { useT } from "../../../i18n";
import { hasPos, type Place } from "../../../lib/places";
import { inArea } from "../../../lib/trip";
import type { Row } from "../plan";

/** One place of the file, with a tick and what is odd about it. */
export function PlaceLine({
  row: { p, twin, again, beside, on },
  onChange,
}: {
  row: Row;
  onChange: (on: boolean) => void;
}) {
  const t = useT();
  const at = hasPos(p as Place);
  return (
    <li>
      <label>
        <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
        <span className="what">
          <b>{p.name}</b>
          {(p.address || p.about || p.notes) && <span className="sub">{p.address || p.about || p.notes}</span>}
          <span className="marks">
            {twin && (
              <span className="badge b-check">
                {twin.name === p.name
                  ? t("Already on the map")
                  : t("Already on the map as “{name}”", { name: twin.name })}
              </span>
            )}
            {again && <span className="badge b-check">{t("Twice in this file")}</span>}
            {beside && !again && <span className="badge b-check">{t("Same spot as “{name}”", { name: beside })}</span>}
            {!at && <span className="badge b-check">{t("No pin")}</span>}
            {at && !inArea(p.lat!, p.lng!) && <span className="badge b-check">{t("Outside the trip’s map")}</span>}
          </span>
        </span>
      </label>
    </li>
  );
}
