// The two buttons that float on the map: where am I, and add a place. Under a full drawer they are gone, and the list has a +
// of its own in the same corner. Everything else is in the menu (TripMenu.tsx).
import { useState } from "react";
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
  const [asked, setAsked] = useState(false); // (not when it goes on by itself since the last time)
  const said = { off: "", wait: t("Finding you…"), on: t("Nearest to you first") }[loc];
  return (
    <div className="fab" id="fab">
      <button
        className={`iconbtn loc ${loc}`}
        id="locBtn"
        aria-pressed={loc === "on"}
        {...named(loc === "off" ? t("Show where I am now") : t("Centre on me · tap again to turn off"))}
        onClick={() => {
          setAsked(true);
          locateTap();
        }}
      >
        <Icon n="locate" />
      </button>
      <span className="sr" role="status">
        {asked && said}
      </span>
      {canEdit && (
        <button
          className="iconbtn add"
          id="addBtn"
          {...named(t("Add a place"))}
          onClick={() => useApp.getState().openForm(null)}
        >
          <Icon n="plus" />
          {/* (on a large screen: styles/desktop.css) */}
          <span className="say">{t("Add a place")}</span>
        </button>
      )}
    </div>
  );
}
