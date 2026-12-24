// The two buttons that float on the map: where am I, and add a place. Everything else is in the menu (TripMenu.tsx).
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { locateTap, useLoc } from "../../lib/locate";
import { mayEdit } from "../../lib/roster";
import { Icon } from "../icons";

/** The round buttons on the map. */
export function Fab() {
  const t = useT();
  const canEdit = useApp((s) => mayEdit(s.role));
  const loc = useLoc((s) => s.mode);
  return (
    <div className="fab">
      <button
        className={`iconbtn loc ${loc}`}
        id="locBtn"
        aria-pressed={loc !== "off"}
        aria-label={loc === "off" ? t("Show where I am now") : t("Centre on me · tap again to turn off")}
        onClick={locateTap}
      >
        <Icon n="locate" />
      </button>
      {canEdit && (
        <button
          className="iconbtn add"
          id="addBtn"
          aria-label={t("Add a place")}
          onClick={() => useApp.getState().openForm(null)}
        >
          <Icon n="plus" sw={2.4} />
        </button>
      )}
    </div>
  );
}
