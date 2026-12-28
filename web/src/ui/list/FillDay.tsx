// An open day of the plan, filled with places the trip has already: those that have no day yet, each a press away.
import { useMemo, useState } from "react";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { closedOn } from "../../lib/open";
import { distanceText, isStay, walkingDistance, type Place } from "../../lib/places";
import { field, useT } from "../../i18n";
import { CatDot } from "../bits";
import { Icon } from "../icons";

/** Still to be planned: not done, not closed for good. */
const isFree = (p: Place) => !isStay(p) && !p.day && !p.done && p.status !== "closed";

/** "Choose from our places". Draw it with the day as its key: another day starts folded. */
export function FillDay({ day }: { day: string }) {
  const t = useT();
  const places = useApp((s) => s.places);
  const any = useMemo(() => [...places.values()].some(isFree), [places]);
  /** The places on offer, as they were when it was opened: what is chosen stays, ticked, so a wrong press can be undone. */
  const [offer, setOffer] = useState<string[] | null>(null);
  const open = () => {
    const far = (p: Place) => walkingDistance(p) ?? Infinity;
    const free = [...places].filter(([, p]) => isFree(p));
    free.sort(([, a], [, b]) => Number(!!b.must) - Number(!!a.must) || far(a) - far(b) || 0);
    setOffer(free.map(([id]) => id));
  };
  if (!any && !offer) return null;
  return (
    <section className="fillday">
      <button
        type="button"
        className="btn"
        id="fillDay"
        aria-expanded={!!offer}
        onClick={() => (offer ? setOffer(null) : open())}
      >
        <Icon n="calendar" size={18} /> {t("Choose from our places")}
      </button>
      {offer && (
        <ul id="fillList">
          {offer.map((id) => {
            const p = places.get(id);
            if (!p) return null;
            const isIn = p.day === day;
            const far = distanceText(walkingDistance(p));
            return (
              <li key={id}>
                <button
                  type="button"
                  data-fill={id}
                  aria-pressed={isIn}
                  onClick={() => db.patchPlace(id, { day: isIn ? null : day })}
                >
                  <i aria-hidden="true">{isIn ? <Icon n="check" size={14} sw={3.5} /> : <Icon n="plus" size={14} />}</i>
                  <span>
                    <b>{field(p, "name")}</b>
                    <span className="meta what">
                      <CatDot c={p.cat} />
                      {far && <span className="dotted">{far}</span>}
                      {closedOn(p.open, day) && <span className="dotted shut">{t("Closed on that day")}</span>}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
