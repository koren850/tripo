// Markers: what stands on the map as an element of its own, above the canvas with the pins (stays, the open place, "meet
// here" pins). What a tap or a key does to one, and how several on one spot are told apart.
import type L from "leaflet";
import { useApp } from "../data/store";

/** A marker, and what it was drawn from: when that changes it is drawn anew. */
export type Drawn = { marker: L.Marker; key: string };

/** How wide a short name in 12 px is, at most what map.css allows it: near enough to keep pins off it. */
export const labelWidth = (name: string) => Math.min(160, 16 + 7 * name.length);

/** A tap on a marker: opens it, except while a point is being chosen, which is then that spot. */
export const press = (marker: L.Marker, open: () => void) => {
  const { picking } = useApp.getState();
  if (picking) picking(marker.getLatLng());
  else open();
};
/** A marker that opens something: by a tap (`onTap`, if that does more than open it), and by Enter or the space bar once the
 *  Tab key is on it. (Leaflet itself makes it a stop for the Tab key, but no button.) */
export function opens(marker: L.Marker, open: () => void, onTap: (e: L.LeafletMouseEvent) => void = open) {
  marker.on("click", (e) => press(marker, () => onTap(e)));
  marker.getElement()?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (!e.repeat) press(marker, open);
  });
}

/** Zoomed out further than this, pins and houses are small: a whole city shows then. */
export const FAR_BELOW = 15;

/** Things nearer than this to each other, in pixels, count as lying on one spot: a tap can't tell them apart. */
export const ONE_SPOT = 14;
/** The next one after `id` of these, round and round. */
export const after = (ids: string[], id: string) => {
  const sorted = [...ids].sort();
  return sorted.find((other) => other > id) ?? sorted[0];
};
/** The small number on a marker that says how many more lie on its spot. */
export const MORE_BADGE = '<b class="pinmore" hidden></b>';
/** Shows it, or hides it when there are none. */
export function showMore(marker: L.Marker, count: number) {
  const badge = marker.getElement()?.querySelector<HTMLElement>(".pinmore");
  if (!badge) return;
  badge.hidden = !count;
  badge.textContent = `+${count}`;
}
