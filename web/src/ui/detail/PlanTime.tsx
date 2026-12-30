// The time a place is planned for, beside its day: on its page (PlanDay.tsx) and in an open day of the list (list/FillDay.tsx).
import { useEffect, useRef, useState } from "react";
import { db } from "../../data/sync";
import { closedThen } from "../../lib/hours";
import { hoursText } from "../../lib/open";
import type { Place } from "../../lib/places";
import { t, useT } from "../../i18n";
import { Icon } from "../icons";
import { keepRanges } from "./Open";

/** What speaks against being there on this day, at this time: "Closed on that day". "": nothing that is known. */
export function whyNotThen(p: Pick<Place, "open" | "hours" | "srcLang">, day: string, time?: string) {
  const closed = closedThen(p, day, time);
  if (!closed) return "";
  return closed === "closed"
    ? t("Closed on that day")
    : t("Not open at that time. Open {hours}", { hours: hoursText(closed).replace(/[^,\s]+/g, "\u2066$&\u2069") });
}

/** A line that says why not then (whyNotThen), or nothing. */
export function ClosedThen({ p, day, time, id }: { p: Place; day: string; time?: string; id?: string }) {
  useT();
  const why = whyNotThen(p, day, time);
  if (!why) return null;
  return (
    <p className="closedday" id={id} role="status">
      <Icon n="clock" size={16} /> {keepRanges(why)}
    </p>
  );
}

/** So long after the last digit the time is taken as typed. */
const TYPED_MS = 1200;

/** The field for the time. It is saved when it is left, with Enter, when the page is left, or a moment after it was typed (not
 *  sooner: every digit makes another time). label: what it is called on the screen; name: to a screen reader, when that is not enough. */
export function PlanTime({
  id,
  p,
  input,
  label,
  name,
}: {
  id: string;
  p: Place;
  input: string;
  label: string;
  name?: string;
}) {
  const [typed, setTyped] = useState(p.time || "");
  const stored = useRef(p.time || "");
  // Somebody else changed it meanwhile, or the place was taken out of the plan.
  useEffect(() => {
    stored.current = p.time || "";
    setTyped(p.time || "");
  }, [p.time]);
  const now = useRef(typed);
  now.current = typed;
  const save = () => {
    if (now.current === stored.current) return;
    stored.current = now.current;
    db.patchPlace(id, { time: now.current || null });
  };
  useEffect(() => save, []);
  useEffect(() => {
    if (!typed || typed === stored.current) return;
    const timer = setTimeout(save, TYPED_MS);
    return () => clearTimeout(timer);
  }, [typed]);
  return (
    <label className="plantime">
      <span>{label}</span>
      <input
        type="time"
        id={input}
        aria-label={name}
        value={typed}
        onChange={(e) => setTyped(e.target.value)}
        onBlur={(e) => {
          if (!e.target.validity.badInput) save(); // (half a time is none)
        }}
        onKeyDown={(e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          e.currentTarget.blur();
        }}
      />
    </label>
  );
}
