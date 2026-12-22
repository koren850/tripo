// The filter panel at the top of the list, and which quick filters this trip offers.
import { Fragment, useMemo } from "react";
import { useApp, prefs, fxCount, NO_FX } from "../../data/store";
import { QUICK, quickLabel, forWho } from "../../lib/places";
import { useT } from "../../i18n";

/** The quick filters this trip has places for (an active one always stays, so it can be turned off). */
export function useQuick() {
  const places = useApp((s) => s.places), fx = useApp((s) => s.fx), trip = useApp((s) => s.trip);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => QUICK.filter((q) => fx[q.k] || [...places.values()].some((p) => q.test(p))), [places, fx, trip]);
}

/** The filter panel at the top of the list. */
export function FilterPanel() {
  const t = useT();
  const fx = useApp((s) => s.fx), places = useApp((s) => s.places), me = useApp((s) => s.me), hideDone = useApp((s) => s.hideDone), hideClaude = useApp((s) => s.hideClaude), cat = useApp((s) => s.cat);
  const people = useMemo(() => { const s = new Set<string>(); for (const p of places.values()) forWho(p).forEach((n) => s.add(n)); const l = [...s].sort(); return me && l.includes(me) ? [me, ...l.filter((n) => n !== me)] : l; }, [places, me]);
  const set = useApp.getState().setFx;
  const tog = (k: string, label: string) => <button className="chip sm" aria-pressed={!!fx[k]} onClick={() => set({ [k]: !fx[k] } )}>{label}</button>;
  return (
    <div className="fpanel" id="fpanel">
      {people.length > 0 && <div className="fgroup"><span className="flabel">{t("Good for")}</span>
        {people.map((n) => <button key={n} className="chip sm" aria-pressed={fx.who === n} onClick={() => set({ who: fx.who === n ? "" : n })}>{n === me ? t("Me") : n}</button>)}</div>}
      <div className="fgroup"><span className="flabel">{t("Only")}</span>
        {useQuick().map((q) => <Fragment key={q.k}>{tog(q.k, `${q.emoji} ${quickLabel(q)}`)}</Fragment>)}</div>
      <div className="fgroup"><span className="flabel">{t("Hide")}</span>
        <button className="chip sm" id="hideDone" aria-pressed={hideDone} onClick={() => useApp.setState({ hideDone: !hideDone })}>✓ {t("Hide done")}</button>
        {cat !== "claude" && <button className="chip sm" id="hideClaude" aria-pressed={hideClaude} onClick={() => prefs.hideClaude(!hideClaude)}>✨ {t("Claude picks")}</button>}
        {fxCount(fx) > 0 && <button className="linkbtn" onClick={() => useApp.setState({ fx: NO_FX })}>{t("Clear filters")}</button>}
      </div>
    </div>
  );
}
