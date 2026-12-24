// The filter panel at the top of the list, and which quick filters this trip offers.
import { Fragment, useMemo } from "react";
import { useApp, prefs, filterCount, NO_FILTERS } from "../../data/store";
import { QUICK, byAssistant, quickLabel, forWho } from "../../lib/places";
import { nameOf, present, useGroup, useMyId, useRoster } from "../../lib/roster";
import { useT } from "../../i18n";

/** The quick filters this trip has places for (an active one always stays, so it can be turned off). */
export function useQuick() {
  const places = useApp((s) => s.places);
  const filters = useApp((s) => s.filters);
  const trip = useApp((s) => s.trip);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(
    () => QUICK.filter((q) => filters[q.key] || [...places.values()].some((p) => q.test(p))),
    [places, filters, trip],
  );
}

/** The filter panel at the top of the list. */
export function FilterPanel() {
  const t = useT();
  const filters = useApp((s) => s.filters);
  const places = useApp((s) => s.places);
  const hideDone = useApp((s) => s.hideDone);
  const hideClaude = useApp((s) => s.hideClaude);
  const cat = useApp((s) => s.cat);
  const me = useMyId();
  const roster = useRoster();
  const group = useGroup();
  const assistant = useApp((s) => s.assistant);
  const quick = useQuick();
  const picks = useMemo(() => assistant && [...places.values()].some(byAssistant), [places, assistant]);
  // The people some place suits: the viewer first, the others by name.
  const people = useMemo(() => {
    const ids = [...new Set([...places.values()].flatMap((p) => present(forWho(p))))];
    return ids.sort((a, b) => +(b === me) - +(a === me) || nameOf(a)!.localeCompare(nameOf(b)!));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, me, roster]);
  const set = useApp.getState().setFilters;
  const tog = (k: string, label: string) => (
    <button className="chip sm" aria-pressed={!!filters[k]} onClick={() => set({ [k]: !filters[k] })}>
      {label}
    </button>
  );
  return (
    <div className="fpanel" id="fpanel">
      {group && people.length > 0 && (
        <div className="fgroup">
          <span className="flabel">{t("Good for")}</span>
          {people.map((id) => (
            <button
              key={id}
              className="chip sm"
              aria-pressed={filters.who === id}
              onClick={() => set({ who: filters.who === id ? "" : id })}
            >
              {id === me ? t("Me") : nameOf(id)}
            </button>
          ))}
        </div>
      )}
      {quick.length > 0 && (
        <div className="fgroup">
          <span className="flabel">{t("Only")}</span>
          {quick.map((q) => (
            <Fragment key={q.key}>{tog(q.key, `${q.emoji} ${quickLabel(q)}`)}</Fragment>
          ))}
        </div>
      )}
      <div className="fgroup">
        <span className="flabel">{t("Hide")}</span>
        <button
          className="chip sm"
          id="hideDone"
          aria-pressed={hideDone}
          onClick={() => useApp.setState({ hideDone: !hideDone })}
        >
          ✓ {t("Hide done")}
        </button>
        {cat !== "claude" && (picks || (assistant && hideClaude)) && (
          <button
            className="chip sm"
            id="hideClaude"
            aria-pressed={hideClaude}
            onClick={() => prefs.hideClaude(!hideClaude)}
          >
            ✨ {t("Assistant’s picks")}
          </button>
        )}
        {filterCount(filters) > 0 && (
          <button className="linkbtn" onClick={() => useApp.setState({ filters: NO_FILTERS })}>
            {t("Clear filters")}
          </button>
        )}
      </div>
    </div>
  );
}
