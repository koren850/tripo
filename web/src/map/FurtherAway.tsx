// "4 places further away": the map starts where most of the trip is (firstlook.ts). When that leaves places out, this says so,
// and one press shows them all.
import { create } from "zustand";
import { filterCount, useApp } from "../data/store";
import { tn, useT } from "../i18n";
import { focusNext } from "../lib/focus";
import { Icon } from "../ui/icons";

/** The places that the first look left out (useMapMoves.ts). */
export const useFurtherAway = create<{ ids: string[] }>(() => ({ ids: [] }));
/** Asks the map to show every place. */
export const SHOW_ALL = "map:all";

/** The pill, over the map of the whole trip only: a category, a filter or a search shows all of its places anyway. */
export function FurtherAway() {
  useT();
  const ids = useFurtherAway((s) => s.ids);
  const n = useApp((s) => ids.filter((id) => s.places.has(id)).length);
  const whole = useApp(
    (s) => s.view === "list" && s.cat === "all" && !s.searching && !s.q && !filterCount(s.filters) && !s.picking,
  );
  if (!n || !whole) return null;
  return (
    <button
      type="button"
      className="further"
      id="further"
      onClick={() => {
        dispatchEvent(new Event(SHOW_ALL));
        focusNext("#map");
      }}
    >
      <Icon n="pin" size={16} />
      {tn(n, "{n} place further away", "{n} places further away")}
    </button>
  );
}
