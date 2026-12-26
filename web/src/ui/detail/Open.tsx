// Opening hours on a place's page: open now or not, and the week.
import { useEffect, useState, type ReactNode } from "react";
import { allDay, dayName, hoursText, saysMore, tripClock, weekOf, type Hours, type OpenState } from "../../lib/open";
import { stateNow } from "../../lib/now";
import { niceDate, type Place } from "../../lib/places";
import { field, locale, useT } from "../../i18n";

/** "Open now, until 18:00": only for places with hours the app can read, in the trip's time. */
export function OpenNow({ p }: { p: Place }) {
  const t = useT();
  const [, tick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => tick((n) => n + 1), 60_000);
    return () => clearInterval(i);
  }, []);
  const s = stateNow(p);
  if (!s) return null;
  if (s.open)
    return (
      <p className="opennow on" id="openNow">
        {s.until ? t("Open now, until {time}", { time: s.until }) : t("Open now")}
      </p>
    );
  return (
    <p className="opennow" id="openNow">
      {closedText(t, s.today, s.next)}
    </p>
  );
}

/** "09:00–12:00", "10-18", "9.30 am - 5 pm": from one time to another. */
const RANGE = /(\d{1,2}(?:[:.]\d{2})?(?:\s?[ap]m)?\s?[–-]\s?\d{1,2}(?:[:.]\d{2})?(?:\s?[ap]m)?)(,?)/i;
/** Opening hours as text, in which no line ends inside a time range, or before its comma. The range runs from left to right
 *  in every language, the comma with the text around it. */
export const keepRanges = (text: string): ReactNode[] => {
  const out: ReactNode[] = [];
  const parts = text.split(RANGE); // text, range, comma, text, …
  for (let i = 0; i < parts.length; i += 3) {
    out.push(parts[i]);
    if (i + 1 < parts.length)
      out.push(
        <span key={i} className="range">
          <bdi dir="ltr">{parts[i + 1]}</bdi>
          {parts[i + 2]}
        </span>,
      );
  }
  return out;
};

/** For a place that is closed now. today: whether it has opening hours today. next: when it opens again, if that is known. */
function closedText(t: ReturnType<typeof useT>, today: boolean, next: Extract<OpenState, { open: false }>["next"]) {
  if (!next) return today ? t("Closed now") : t("Closed today");
  if (next.inDays === 0) return t("Closed now, opens at {time}", { time: next.at });
  const at = { time: next.at, day: next.inDays === 1 ? t("tomorrow") : dayName(next.day, locale()) };
  return today ? t("Closed now, opens {day} at {time}", at) : t("Closed today, opens {day} at {time}", at);
}

/** The opening hours: the week, and what is known only in words. */
export function HoursBlock({ p }: { p: Place }) {
  const t = useT();
  const open = p.open && typeof p.open === "object" ? p.open : {};
  const now = tripClock().day;
  const week = weekOf(open).map(
    ([a, b, h]) =>
      [a, a === b ? dayName(a, locale()) : `${dayName(a, locale())} – ${dayName(b, locale())}`, h] as const,
  );
  const say = (hours: Hours) => {
    if (!hours.length) return t("Closed");
    return allDay(hours) ? t("All day") : keepRanges(hoursText(hours));
  };
  const other = Object.entries(open.except || {})
    .filter(([d]) => d >= now)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .slice(0, 6);
  if (!p.hours && !week.length && !other.length) return null;
  // Beside the week, words that say the same are left out.
  const words = field(p, "hours");
  const showsWords = !!p.hours && saysMore(words, open, [locale(), "en"], [t("Closed"), t("All day")]);
  return (
    <div className="block">
      <h3>{t("Hours")}</h3>
      {showsWords && <p>{keepRanges(words)}</p>}
      {week.length + other.length > 0 && (
        <dl className="week">
          {week.map(([d, name, h]) => (
            <div key={d}>
              <dt>{name}</dt>
              <dd>{say(h)}</dd>
            </div>
          ))}
          {other.map(([d, h]) => (
            <div key={d} className="other">
              <dt>{niceDate(d)}</dt>
              <dd>{say(h)}</dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
