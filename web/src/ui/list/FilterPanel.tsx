// The filter panel at the top of the list, and which quick filters this trip offers.
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { useApp, prefs, filterCount, NO_FILTERS } from "../../data/store";
import { QUICK, byAssistant, isStay, quickLabel, forWho, type Quick } from "../../lib/places";
import { nameOf, present, useGroup, useMyId, useRoster } from "../../lib/roster";
import { focusNext } from "../../lib/focus";
import { OPEN, useOffersOpen } from "../../lib/now";
import { FadesAway, makeRoom } from "../../lib/motion";
import { useT } from "../../i18n";
import { Icon } from "../icons";

/** The quick filters this trip has places for (an active one always stays, so it can be turned off). */
export function useQuick() {
  const places = useApp((s) => s.places);
  const filters = useApp((s) => s.filters);
  const trip = useApp((s) => s.trip);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(
    () => QUICK.filter((q) => filters[q.key] || [...places.values()].some((p) => !isStay(p) && q.test(p))),
    [places, filters, trip],
  );
}

/** Chips under one name. */
const Group = ({ name, children }: { name: string; children: ReactNode }) => (
  <div className="fgroup" role="group" aria-label={name}>
    <span className="flabel" aria-hidden="true">
      {name}
    </span>
    <div className="fchips">{children}</div>
  </div>
);
/** Close the panel, and go back to its button. */
const close = () => {
  useApp.setState({ filtersOpen: false });
  focusNext("#fOpen");
};

/** The filter panel at the top of the list. */
export function FilterPanel() {
  const t = useT();
  const panel = useRef<HTMLDivElement>(null);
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
  const offersOpen = useOffersOpen();
  const picks = useMemo(() => assistant && [...places.values()].some(byAssistant), [places, assistant]);
  // The people some place suits: the viewer first, the others by name.
  const people = useMemo(() => {
    const ids = [...new Set([...places.values()].flatMap((p) => present(forWho(p))))];
    return ids.sort((a, b) => +(b === me) - +(a === me) || nameOf(a)!.localeCompare(nameOf(b)!));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [places, me, roster]);
  useLayoutEffect(() => {
    const el = panel.current!;
    makeRoom(el, true);
    return () => {
      if (!useApp.getState().q) makeRoom(el, false); // (typing never moves the results)
    };
  }, []);
  const set = useApp.getState().setFilters;
  const chip = (key: string, icon: ReactNode, label: string) => (
    <button
      key={key}
      className="chip sm"
      data-only={key}
      aria-pressed={!!filters[key]}
      onClick={() => set({ [key]: !filters[key] })}
    >
      {icon} {label}
    </button>
  );
  const only = [
    ...(offersOpen || filters[OPEN] ? [chip(OPEN, <Icon n="clock" size={16} />, t("Open now"))] : []),
    ...quick.map((q: Quick) => chip(q.key, q.icon ? <Icon n={q.icon} size={16} /> : q.emoji, quickLabel(q))),
  ];
  return (
    <div
      ref={panel}
      className="fpanel"
      id="fpanel"
      role="group"
      aria-label={t("Filters")}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault(); // (it closes one thing at a time: a search stays)
        close();
      }}
    >
      <FadesAway of={panel} />
      {group && people.length > 0 && (
        <Group name={t("Good for")}>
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
        </Group>
      )}
      {only.length > 0 && <Group name={t("Only")}>{only}</Group>}
      <Group name={t("Hide")}>
        <button
          className="chip sm"
          id="hideDone"
          aria-pressed={hideDone}
          onClick={() => useApp.setState({ hideDone: !hideDone })}
        >
          <Icon n="check" size={16} /> {t("Been there")}
        </button>
        {cat !== "claude" && (picks || (assistant && hideClaude)) && (
          <button
            className="chip sm"
            id="hideClaude"
            aria-pressed={hideClaude}
            onClick={() => prefs.hideClaude(!hideClaude)}
          >
            <Icon n="spark" size={16} /> {t("Assistant’s picks")}
          </button>
        )}
        {filterCount({ ...filters, day: "" }) > 0 && (
          <button
            className="linkbtn"
            onClick={() => {
              useApp.setState({ filters: { ...NO_FILTERS, day: filters.day } });
              focusNext("#hideDone");
            }}
          >
            {t("Clear filters")}
          </button>
        )}
      </Group>
    </div>
  );
}
