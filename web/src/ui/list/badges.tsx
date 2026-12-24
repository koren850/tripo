// Small pieces shown both on a list card and on a place's page: rating, vegetarian, the trip's own fields.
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

/** A short number: 1200 → 1.2k. */
export const fmtN = (n: number) =>
  n >= 10000 ? Math.round(n / 1000) + "k" : n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, "") + "k" : String(n);
/** ★ 4.6 on cards. */
export const Stars = ({ p }: { p: Place }) =>
  typeof p.rating === "number" ? (
    <span className="stars" title={p.ratingSrc || undefined}>
      ★ {p.rating.toFixed(1)}
    </span>
  ) : null;
/** The trip's own fields of a place (distance, ascent, difficulty…): on the card the day it is planned for and the first values, three in all, on the page all. */
export function Facts({ p, short }: { p: Place; short?: boolean }) {
  const t = useT();
  useLangKey();
  const fs = fieldsFor(p.cat)
    .map((f) => [f.key, fieldLabel(f), fieldText(f, p.extra?.[f.key])] as const)
    .filter(([, , v]) => v);
  const dates = isStay(p) ? stayDates(p) : "";
  if (dates) fs.unshift(["_dates", t("Dates"), dates]);
  const plan = short && !isStay(p) ? plannedFor(p) : "";
  if (plan) fs.unshift(["_plan", t("Day"), plan]);
  if (!fs.length) return null;
  if (short)
    return (
      <div className="facts small">
        {fs
          .slice(0, 3)
          .map(([, , v]) => v)
          .join(" · ")}
      </div>
    );
  return (
    <dl className="factlist">
      {fs.map(([k, l, v]) => (
        <div key={k}>
          <dt>{l}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Suggested by an assistant: said only while one is connected to the trip. */
export const AssistantBadge = ({ p }: { p: Place }) => {
  const t = useT();
  const on = useApp((s) => s.assistant);
  return on && byAssistant(p) ? <span className="badge b-claude">✨ {t("Assistant’s pick")}</span> : null;
};
/** "Vegetarian", or for food and drinks "Veg options". */
export const VegBadge = ({ p }: { p: Place }) => {
  const t = useT();
  return p.veg === "great" ? (
    <span className="badge b-veg">🌱 {t("Vegetarian")}</span>
  ) : p.veg === "ok" && ["food", "drinks"].includes(p.cat) ? (
    <span className="badge b-veg">🌱 {t("Veg options")}</span>
  ) : null;
};
