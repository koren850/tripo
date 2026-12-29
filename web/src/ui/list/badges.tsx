// Small pieces shown both on a list card and on a place's page: rating, vegetarian, the trip's own fields.
import { Fragment } from "react";
import {
  byAssistant,
  fieldsFor,
  fieldLabel,
  fieldText,
  plannedFor,
  stayDates,
  isStay,
  type Place,
} from "../../lib/places";
import { useApp } from "../../data/store";
import { useT, useLangKey } from "../../i18n";
import { Icon } from "../icons";

/** A short number: 1200 → 1.2k. */
export function fmtN(n: number) {
  if (n >= 10000) return Math.round(n / 1000) + "k";
  if (n >= 1000) return (n / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(n);
}
/** A star and 4.6, on cards. */
export const Stars = ({ p }: { p: Place }) =>
  typeof p.rating === "number" ? (
    <span className="stars" title={p.ratingSrc || undefined}>
      <Icon n="star" size={12} solid /> {p.rating.toFixed(1)}
    </span>
  ) : null;
/** The trip's own fields of a place (distance, ascent, difficulty…). short, for a card: the day it is planned for and the
 *  first values, three in all. On its page: all of them. Each value stands by itself (<bdi>): in Hebrew "3.1 km · 60 m"
 *  would else have its numbers and units mixed up. inDay: the card is in the list of that day, which needn't be said. hours: whether it is open now, in words, to go first; open: it is. */
export function Facts({
  p,
  short,
  inDay,
  hours,
  open,
}: {
  p: Place;
  short?: boolean;
  inDay?: boolean;
  hours?: string;
  open?: boolean;
}) {
  const t = useT();
  useLangKey();
  const facts = fieldsFor(p.cat)
    .map((f) => [f.key, fieldLabel(f), fieldText(f, p.extra?.[f.key])] as const)
    .filter(([, , v]) => v);
  const dates = isStay(p) ? stayDates(p) : "";
  if (dates) facts.unshift(["_dates", t("Dates"), dates]);
  const plan = short && !inDay && !isStay(p) ? plannedFor(p) : "";
  if (plan) facts.unshift(["_plan", t("Day"), plan]);
  if (hours) facts.unshift(["_hours", t("Hours"), hours]);
  if (!facts.length) return null;
  if (short)
    return (
      <div className="facts small">
        {facts.slice(0, 3).map(([key, , value], i) => (
          <Fragment key={key}>
            {i > 0 && " · "}
            <bdi className={key === "_hours" ? `hours${open ? " on" : ""}` : undefined}>{value}</bdi>
          </Fragment>
        ))}
      </div>
    );
  return (
    <dl className="factlist">
      {facts.map(([key, label, value]) => (
        <div key={key}>
          <dt>{label}</dt>
          <dd>
            <bdi>{value}</bdi>
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** Suggested by an assistant: said only while one is connected to the trip. */
export const AssistantBadge = ({ p }: { p: Place }) => {
  const t = useT();
  const on = useApp((s) => s.assistant);
  return on && byAssistant(p) ? (
    <span className="badge b-claude">
      <Icon n="spark" size={14} /> {t("Assistant’s pick")}
    </span>
  ) : null;
};
/** "Vegetarian", or for food and drinks "Veg options". */
export const VegBadge = ({ p }: { p: Place }) => {
  const t = useT();
  if (p.veg === "great")
    return (
      <span className="badge b-veg">
        <Icon n="leaf" size={14} /> {t("Vegetarian")}
      </span>
    );
  if (p.veg === "ok" && ["food", "drinks", "sweets"].includes(p.cat))
    return (
      <span className="badge b-veg">
        <Icon n="leaf" size={14} /> {t("Veg options")}
      </span>
    );
  return null;
};
