// The two buttons that float on the map: where am I, and add a place. Under a full drawer they are gone, and the list has a +
// of its own in the same corner. Everything else is in the menu (TripMenu.tsx).
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { locateTap, useLoc } from "../../lib/locate";
import { SNAP, useWide } from "../../lib/layout";
import { useMayEdit } from "../../lib/roster";
import { Icon, named } from "../icons";

/** The + over a list that fills the screen of a phone. */
export function AddOverList() {
  const t = useT();
  const canEdit = useMayEdit();
  const wide = useWide();
  const isBare = useApp(
    (s) => s.view === "list" && s.snap === SNAP.full && s.loaded && !s.searching && !s.filtersOpen && !s.menuOpen,
  );
  if (!canEdit || wide || !isBare) return null;
  return (
    <button
      className="iconbtn add overlist"
      id="addOver"
      {...named(t("Add a place"))}
      onClick={() => useApp.getState().openForm(null)}
    >
      <Icon n="plus" />
    </button>
  );
}

/** The round buttons on the map. */
export function Fab() {
  const t = useT();
  const canEdit = useMayEdit();
  const loc = useLoc((s) => s.mode);
  return (
    <div className="fab">
      <button
        className={`iconbtn loc ${loc}`}
        id="locBtn"
        aria-pressed={loc !== "off"}
        {...named(loc === "off" ? t("Show where I am now") : t("Centre on me · tap again to turn off"))}
        onClick={locateTap}
      >
        <Icon n="locate" />
      </button>
      {canEdit && (
        <button
          className="iconbtn add"
          id="addBtn"
          {...named(t("Add a place"))}
          onClick={() => useApp.getState().openForm(null)}
        >
          <Icon n="plus" />
        </button>
      )}
    </div>
  );
}
