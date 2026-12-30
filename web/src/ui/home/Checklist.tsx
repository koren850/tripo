// The first steps of a new trip, on top of its list for the owner who made it on this phone: where it goes (when that was
// left open), a stay, three places, one of them on a day (when the trip has dates), the others, the map for
// offline use. Each ticks itself off. After the first only the next one shows, and the others behind their count. It goes away
// when all are done or the person closes it.
import { useEffect, useState } from "react";
import { local } from "../../data/here";
import { rawTripConfig } from "../../data/sync";
import { prefs, useApp } from "../../data/store";
import { isDate } from "../../lib/days";
import { focusNext } from "../../lib/focus";
import { isStay } from "../../lib/places";
import { useSavedMap } from "../../map/savedMapState";
import { t as tt, useT } from "../../i18n";
import { Icon } from "../icons";

/** Whether to show it. markNew (api.ts) starts it. */
export const useStarting = () =>
  useApp((s) => s.role === "owner" && s.loaded && s.status === "active" && !s.startOff) && local.get("start") === "1";
/** A file or copy that didn't arrive whole (Unfinished.tsx), for its owner also when it stopped before anything was sent. */
export const useUnfinished = () =>
  useApp(
    (s) =>
      s.loaded &&
      s.status === "active" &&
      (s.importing || (s.role === "owner" && !s.places.size && !!local.get("copy"))),
  );
/** Whether it is done, what it says, and where it leads. */
type Step = [boolean, string, () => void];
/** "First steps" on top of a new trip's list. */
export function Checklist() {
  const t = useT();
  const [unfolded, unfold] = useState(false);
  const places = useApp((s) => s.places);
  const others = useApp((s) => s.roster.length > 1);
  const saved = useSavedMap((s) => s.saved?.state === "saved");
  const area = useApp((s) => !!s.trip.offline || s.places.size > 0);
  const invited = local.get("invited") === "1"; // a group link was made here (people/Invite.tsx), and nobody has used it yet
  const settled = useApp((s) => !!s.trip && !!rawTripConfig().bounds); // the map has an area
  // Made without a destination: then that is the first step, and it stays in the list when it is done.
  const [open] = useState(() => !settled || local.get("nowhere") === "1");
  useEffect(() => {
    if (open) local.set("nowhere", "1");
  }, [open]);
  // Whoever gets these steps needs no "How it works" when they are done or hidden.
  useEffect(() => prefs.hintOff(), []);
  const list = [...places.values()];
  const spots = list.filter((p) => !isStay(p)).length;
  const first = useApp((s) => (isDate(s.trip.start) ? s.trip.start : ""));
  const s = useApp.getState();
  const off = () => {
    local.set("start", "0");
    useApp.setState({ startOff: true });
  };
  const steps: Step[] = [
    ...(open ? [[settled, t("Choose where you’re going"), () => s.openAdmin("area", "list")] as Step] : []),
    [list.some(isStay), t("Add where you stay"), () => s.openForm(null, "stay")],
    [
      spots >= 3,
      spots && spots < 3 ? t("Add three places ({n} so far)", { n: spots }) : t("Add three places"),
      () => s.openForm(null),
    ],
    ...(first
      ? [
          [
            list.some((p) => !isStay(p) && !!p.day),
            t("Put a place on a day"),
            () => (spots ? s.openDay(first) : s.openForm(null)),
          ] as Step,
        ]
      : []),
    [others || invited, t("Invite the others"), () => s.openPeople()],
    ...(area && "caches" in window
      ? [[saved, t("Save the map on this device"), () => s.openAdmin("area", "list")] as Step]
      : []),
  ];
  const done = steps.filter(([d]) => d).length;
  const all = done === steps.length;
  useEffect(() => {
    if (all) {
      useApp.getState().toast(tt("All set. Have a good trip!"));
      off();
    }
  }, [all]);
  const count = t("{n} of {total}", { n: done, total: steps.length });
  const step = ([ok, text, go]: Step, i: number) => (
    <li key={i}>
      <button type="button" className={ok ? "ok" : ""} disabled={ok} onClick={go}>
        <i aria-hidden="true">{ok && <Icon n="check" size={14} sw={3.5} />}</i>
        <span>
          {text}
          {ok && <span className="sr"> ({t("done")})</span>}
        </span>
      </button>
    </li>
  );
  // Once the first is done, the list of places is what one comes for: then only the next step stands above it.
  const next = steps.findIndex(([ok]) => !ok);
  const folds = done > 0 && next >= 0;
  const toggle = (
    <button
      type="button"
      className="startmore"
      id="startMore"
      aria-expanded={unfolded}
      aria-label={`${t("First steps")}: ${count}`}
      onClick={() => {
        unfold(!unfolded);
        focusNext("#startMore"); // (it is drawn anew)
      }}
    >
      {count} <Icon n="down" size={18} />
    </button>
  );
  if (folds && !unfolded)
    return (
      <section className="starter one" id="starter" aria-label={t("First steps")}>
        <ol>{step(steps[next], next)}</ol>
        {toggle}
      </section>
    );
  return (
    <section className="starter" id="starter" aria-label={t("First steps")}>
      <div className="starthead">
        <b>{t("First steps")}</b>
        {folds ? toggle : <span className="small">{count}</span>}
        <button type="button" className="linkbtn" onClick={off}>
          {t("Hide")}
        </button>
      </div>
      <ol>{steps.map(step)}</ol>
    </section>
  );
}
