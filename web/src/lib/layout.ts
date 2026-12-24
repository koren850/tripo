// Shared between the drawer and the map: how much of the screen the drawer covers right now.
import { useSyncExternalStore } from "react";

/** From this width on, the list stands beside the map and not over it. */
export const WIDE = 860;
/** Whether the screen is that wide now. */
export const isWide = () => innerWidth >= WIDE;
/** A phone on its side: half a drawer is too little for a place's name and its buttons. (Not an upright one whose
 *  keyboard is open.) */
export const isLow = () => !isWide() && innerHeight < 480 && innerWidth > 540;
let visible = 0;
/** How many pixels at the bottom of the map the drawer covers. */
export const sheetVisible = () => (isWide() ? 0 : visible);
/** The drawer (ui/Sheet.tsx) says how high it stands. */
export const setSheetVisible = (v: number) => {
  visible = v;
};
/** The drawer's height when it is half open. */
const half = () => Math.max(140, Math.round(innerHeight * 0.5));
/** The drawer's visible height in a position: snap 0 is closed, 1 half open, 2 full. */
export const visFor = (snap: number, sheetH: number, closed: number) => {
  if (snap >= 2) return sheetH;
  return snap <= 0 ? closed : Math.min(sheetH, half());
};
/** What lies over the edges of the map, in pixels: the chips, the buttons, and the list (the drawer half open, whatever it
 *  is now, so that moving it never moves the map). The rest is where the trip's area and its pins have to fit. */
export const edges = () =>
  isWide() ? { left: 440, top: 120, right: 84, bottom: 40 } : { left: 24, top: 110, right: 70, bottom: half() + 84 };
/** Whether the person asked this device for less motion. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const onResize = (f: () => void) => {
  addEventListener("resize", f);
  return () => removeEventListener("resize", f);
};
/** isWide() for a component, drawn again when it changes. */
export const useWide = () => useSyncExternalStore(onResize, isWide);
