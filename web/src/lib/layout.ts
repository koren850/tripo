// Shared between the drawer and the map: how much of the screen the drawer covers right now.
import { useSyncExternalStore } from "react";
export const WIDE = 860;
export const isWide = () => innerWidth >= WIDE;
/** A phone on its side: half a drawer is too little for a place's name and its buttons. (Not an upright one whose
 *  keyboard is open.) */
export const isLow = () => !isWide() && innerHeight < 480 && innerWidth > 540;
let visible = 0;
export const sheetVisible = () => (isWide() ? 0 : visible);
export const setSheetVisible = (v: number) => { visible = v; };
export const visFor = (snap: number, sheetH: number, closed: number) =>
  snap >= 2 ? sheetH : snap <= 0 ? closed : Math.min(sheetH, half());
/** The drawer's height when it is half open. */
const half = () => Math.max(140, Math.round(innerHeight * 0.5));
/** What lies over the edges of the map, in pixels: the chips, the buttons, and the list (the drawer half open, whatever it
 *  is now, so that moving it never moves the map). The rest is where the trip's area and its pins have to fit. */
export const edges = () => (isWide() ? { left: 440, top: 120, right: 84, bottom: 40 }
  : { left: 24, top: 110, right: 70, bottom: half() + 84 });
/** Whether the person asked this device for less motion. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const onResize = (f: () => void) => { addEventListener("resize", f); return () => removeEventListener("resize", f); };
/** isWide() for a component, drawn again when it changes. */
export const useWide = () => useSyncExternalStore(onResize, isWide);
/** Slide a row that scrolls sideways (tabs, chips) so that the chosen button in it is in the middle. The page never moves. */
export function showChosen(row: HTMLElement | null) {
  const on = row?.querySelector<HTMLElement>('[aria-pressed="true"],[aria-current]:not([aria-current="false"])');
  if (!row || !on) return;
  const a = row.getBoundingClientRect(), b = on.getBoundingClientRect();
  row.scrollBy({ left: b.left + b.width / 2 - a.left - a.width / 2, behavior: still() ? "auto" : "smooth" });
}
