// Where the distances on screen start, and how that is said.
import { useApp } from "../../data/store";
import { useLoc } from "../../lib/locate";
import { useMyId, useRoster } from "../../lib/roster";
import { HOME, PHONE, stayLabel } from "../../lib/places";

/** Where the distances on screen start: the phone, the viewer's stay, or (no stay yet) the trip centre. */
export function useFrom() {
  const me = useMyId(), places = useApp((s) => s.places);
  useRoster();
  useLoc((s) => s.from); // re-render when the phone's position starts, moves or stops counting
  const home = HOME.id ? places.get(HOME.id) : undefined;
  return { phone: !!PHONE.at, stay: home ? stayLabel(home, me, true) : "" };
}

export const fromText = (t: (s: string, v?: Record<string, string>) => string, walk: string, from: { phone: boolean; stay: string }) =>
  from.phone ? t("{walk} from you", { walk }) : from.stay ? t("{walk} from {stay}", { walk, stay: from.stay }) : t("{walk} from the centre", { walk });
