// The stays on the map, as houses: the viewer's own is the big one; other people's are smaller, labelled with who sleeps
// there. They always show, whatever the filters say.
import L from "leaflet";
import { useApp } from "../data/store";
import { field, t } from "../i18n";
import { catSvg, hasPos, isStay, stayKind, stayLabel, type Place } from "../lib/places";
import { namesOf } from "../lib/roster";
import { MORE_BADGE, ONE_SPOT, after, labelWidth, opens, showMore, type Drawn } from "./markers";
import type { Fixed, MapParts } from "./parts";
import type { Thing } from "./view";

/** The houses that are drawn, by the stay's id. sameSpot: the other stays on the spot of this one. */
export type Stays = { drawn: Map<string, Drawn>; sameSpot: (id: string) => string[] };
/** Before any is drawn. */
export const noStays = (): Stays => ({ drawn: new Map(), sameSpot: () => [] });

/** Puts one house on the map. words: those under it (wordsUnder). */
function addHouse(
  parts: MapParts,
  stays: Stays,
  id: string,
  stay: Place,
  house: { mine: boolean; label: string },
  words: string,
) {
  const { map } = parts;
  const { mine, label } = house;
  const icon = mine
    ? L.divIcon({
        className: "",
        html: `<div class="home mine">${catSvg("stay")}<span class="stayl"></span></div>${MORE_BADGE}`,
        iconSize: [42, 42],
        iconAnchor: [21, 21],
      })
    : L.divIcon({
        className: "",
        html: `<div class="home fam">${catSvg("stay")}<span class="stayl"></span></div>${MORE_BADGE}`,
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
  const marker = L.marker([stay.lat!, stay.lng!], { icon, keyboard: true, title: label }).addTo(map);
  const { openDetail } = useApp.getState();
  /** The place that a finger is nearer to than to the middle of the house. (A press that comes from no finger, as that of a
   *  screen reader, has no spot of its own.) */
  const placeBeside = ({ originalEvent }: L.LeafletMouseEvent) => {
    if (!originalEvent?.detail) return undefined;
    const finger = map.mouseEventToContainerPoint(originalEvent);
    return parts.pinLayer.pinNearer(finger, finger.distanceTo(map.latLngToContainerPoint(marker.getLatLng())));
  };
  // The house takes the room of a finger, and pins stand close around it: what lies nearest to the finger is meant. A tap
  // on the open house opens the next stay on that spot.
  const onTap = (e: L.LeafletMouseEvent) => {
    const beside = placeBeside(e);
    if (beside) {
      openDetail(beside.id);
      return;
    }
    const others = useApp.getState().sel === id ? stays.sameSpot(id) : [];
    openDetail(others.length ? after(others, id) : id);
  };
  opens(marker, () => openDetail(id), onTap);
  const el = marker.getElement();
  const names = el?.querySelector(".stayl");
  if (names) names.textContent = words;
  el?.setAttribute("aria-label", label); // (else only the names under the house would be read)
  return marker;
}

/** The words under a house: what the viewer calls their own ("Our hotel"), and under another who sleeps there, else a short
 *  name. */
const wordsUnder = (stay: Place, mine: boolean, me: string | null) =>
  mine ? stayLabel(stay, me) : namesOf(stay.guests).join(" & ") || field(stay, "short") || t("Stay");
/** What a screen reader says for a house. It starts with the words on the map, so that both can be asked for by them. */
function nameOfHouse(stay: Place, mine: boolean, me: string | null) {
  if (mine) return stayLabel(stay, me);
  const words = wordsUnder(stay, mine, me);
  const kind = namesOf(stay.guests).length ? stayKind(stay) : field(stay, "name");
  return kind && kind !== words ? `${words}: ${kind}` : words;
}

/** Half a house, and the line of words under it, in pixels. */
const HOUSE = 20;
const WORDS = 42;
/** The stays that lie among these spots or right beside them, with the room they and their words take: they show whatever the
 *  filters say, so the screen should not cut them. One that is far away doesn't count. */
export function staysNear(spots: Thing[], places: Map<string, Place>, homeId: string | null): Thing[] {
  const around = L.latLngBounds(spots.map(({ lat, lng }) => [lat, lng] as [number, number])).pad(0.2);
  const near = (stay: { lat: number; lng: number }) => around.contains([stay.lat, stay.lng]);
  return [...places].flatMap(([id, stay]) => {
    if (!isStay(stay) || !hasPos(stay) || !near(stay)) return [];
    const { lat, lng } = stay;
    const half = Math.max(HOUSE, labelWidth(wordsUnder(stay, id === homeId, useApp.getState().meId)) / 2);
    return [{ lat, lng, left: half, right: half, up: 0, down: WORDS }];
  });
}

/** Whose map it is: sel is the open place, homeId the viewer's own stay, me the viewer. */
export type Viewer = { sel: string | null; homeId: string | null; me: string | null };
/** Draws the houses of these places, takes away those that are gone, and says what they cover. */
export function drawStays(
  parts: MapParts,
  stays: Stays,
  places: Map<string, Place>,
  { sel, homeId, me }: Viewer,
): Fixed[] {
  const fixed: Fixed[] = [];
  const there = new Set<string>();
  for (const [id, stay] of places) {
    if (!isStay(stay) || !hasPos(stay)) continue;
    there.add(id);
    const mine = id === homeId;
    const label = nameOfHouse(stay, mine, me);
    const words = wordsUnder(stay, mine, me);
    const key = `${mine}|${label}|${words}`;
    let house = stays.drawn.get(id);
    if (house && house.key === key) house.marker.setLatLng([stay.lat, stay.lng]);
    else {
      house?.marker.remove();
      house = { marker: addHouse(parts, stays, id, stay, { mine, label }, words), key };
      stays.drawn.set(id, house);
    }
    const { marker } = house;
    marker.getElement()?.firstElementChild?.classList.toggle("on", id === sel);
    const at = marker.getLatLng();
    fixed.push(
      mine
        ? { at, r: 24, dy: 0, label: labelWidth(words), labelY: 25, far: { r: 18, labelY: 19 } }
        : { at, r: 19, dy: 0, label: labelWidth(words), labelY: 22, far: { r: 15, labelY: 18 } },
    );
  }
  for (const [id, { marker }] of stays.drawn)
    if (!there.has(id)) {
      marker.remove();
      stays.drawn.delete(id);
    }
  return fixed;
}

/** Stays at one address (two families, two flats): the open one lies on top, else the viewer's own; it says how many more
 *  there are. Which lie on each other changes with the zoom, so call the answer after each one. */
export function stackStays(map: L.Map, stays: Stays, { sel, homeId }: Viewer) {
  const rank = (id: string) => {
    if (id === sel) return 0;
    return id === homeId ? 1 : 2;
  };
  const height = (id: string) => {
    if (id === sel) return 1040;
    return id === homeId ? 1000 : 950;
  };
  const order = [...stays.drawn.keys()].sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1));
  const spotOf = (id: string) => map.project(stays.drawn.get(id)!.marker.getLatLng());
  stays.sameSpot = (id) => {
    const at = spotOf(id);
    return order.filter((other) => other !== id && spotOf(other).distanceTo(at) < ONE_SPOT);
  };
  return () => {
    const under = new Set<string>();
    for (const id of order) {
      const { marker } = stays.drawn.get(id)!;
      const covered = under.has(id);
      const below = covered ? [] : stays.sameSpot(id).filter((other) => !under.has(other));
      for (const other of below) under.add(other);
      marker.getElement()?.firstElementChild?.classList.toggle("under", covered);
      showMore(marker, below.length);
      marker.setZIndexOffset(covered ? 900 : height(id));
    }
  };
}
