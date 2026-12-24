// Where the distances on screen start, and how that is said.
import { useApp } from "../../data/store";
import { useLoc } from "../../lib/locate";
import { useMyId, useRoster } from "../../lib/roster";
import { HOME, PHONE, isNextDoor, stayLabel, walkingDistance, distanceText, type Place } from "../../lib/places";

/** Where the distances on screen start: the phone, the viewer's stay, or (no stay yet) the trip centre. */
export function useFrom() {
  const me = useMyId();
  const places = useApp((s) => s.places);
  useRoster();
  useLoc((s) => s.from); // re-render when the phone's position starts, moves or stops counting
  const home = HOME.id ? places.get(HOME.id) : undefined;
  return { phone: !!PHONE.at, stay: home ? stayLabel(home, me, true) : "" };
}

/** "5 min walk from our Airbnb"; "" when the place has no position. */
export function fromText(
  t: (s: string, v?: Record<string, string>) => string,
  p: Place,
  { phone, stay }: { phone: boolean; stay: string },
) {
  const m = walkingDistance(p);
  const far = distanceText(m);
  if (!far) return "";
  if (isNextDoor(m)) {
    if (phone) return t("right by you");
    return stay ? t("next door to {stay}", { stay }) : t("right in the centre");
  }
  if (phone) return t("{walk} from you", { walk: far });
  return stay ? t("{walk} from {stay}", { walk: far, stay }) : t("{walk} from the centre", { walk: far });
}
