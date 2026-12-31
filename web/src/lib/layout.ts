// Shared between the drawer and the map: which layout this is, and how much of the map the drawer or the panel covers now.
// The same numbers in CSS: styles/tokens.css (--panel-…) and the media queries at 744px.
import { useSyncExternalStore } from "react";

/** From this width on, the list stands in a panel beside the map and not over it: an upright tablet, a phone on its side. */
export const WIDE = 744;
/** Whether the screen is that wide now. */
export const isWide = () => innerWidth >= WIDE;
/** A small phone on its side: half a drawer is too little for a place's name and its buttons. (Not an upright one whose
 *  keyboard is open. Larger ones have the panel.) */
export const isLow = () => !isWide() && innerHeight < 480 && innerWidth > 540;

/* ---------- the drawer ---------- */
/** Where the drawer stops: only its handle shows, half of the screen, or all of it. The store's `snap` is one of these. */
export const SNAP = { closed: 0, half: 1, full: 2 } as const;
/** The least height at which a place shows its name and its buttons. */
export const leastForPlace = () => (isLow() ? SNAP.full : SNAP.half);
let visible = 0;
/** How many pixels at the bottom of the map the drawer covers. */
export const sheetVisible = () => (isWide() ? 0 : visible);
/** The drawer (ui/Sheet.tsx) says how high it stands. */
export const setSheetVisible = (v: number) => {
  visible = v;
};
/** The drawer's height when it is half open. */
const half = () => Math.max(140, Math.round(innerHeight * 0.5));
/** The drawer's visible height at a stop (SNAP). */
export const visFor = (snap: number, sheetH: number, closed: number) => {
  if (snap >= SNAP.full) return sheetH;
  return snap <= SNAP.closed ? closed : Math.min(sheetH, half());
};

/* ---------- the panel ---------- */
/** The gap beside the panel and its width, in pixels: --panel-gap and --panel-w in styles/tokens.css, and for a large window
 *  in styles/desktop.css. */
function panelWidth() {
  if (innerWidth >= 2300 && innerHeight >= 1000) return [20, 600];
  if (innerWidth >= 1900 && innerHeight >= 860) return [16, 510];
  if (innerWidth >= 1600 && innerHeight >= 760) return [16, 460];
  return [12, Math.min(410, Math.max(340, innerWidth * 0.42))];
}
/** Where the panel ends, in pixels from the left: measured, because its place depends on the phone's rounded corners. Before
 *  it is in the page: what the styles say. */
export function panelEnd() {
  const panel = typeof document === "undefined" ? null : document.getElementById("sheet");
  if (panel) return panel.getBoundingClientRect().right;
  const [gap, width] = panelWidth();
  return gap + width;
}

/** What lies over the edges of the map, in pixels: the chips, the buttons, and the list (the drawer half open, whatever it
 *  is now, so that moving it never moves the map). The rest is where the trip's area and its pins have to fit. */
export function edges() {
  if (!isWide()) return { left: 24, top: 110, right: 70, bottom: half() + 84 };
  return { left: Math.round(panelEnd()) + 18, top: innerHeight <= 480 ? 100 : 120, right: 84, bottom: 40 };
}

/* ---------- the device ---------- */
/** Whether the person asked this device for less motion. */
export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const onResize = (f: () => void) => {
  addEventListener("resize", f);
  return () => removeEventListener("resize", f);
};
/** isWide() for a component, drawn again when it changes. */
export const useWide = () => useSyncExternalStore(onResize, isWide);
/** isLow() for a component, drawn again when it changes. */
export const useLow = () => useSyncExternalStore(onResize, isLow);

let width = 0;
let onItsSide = false;
/** Whether the screen is wider than high. Asked again only when its width changes: an open keyboard takes height alone, and
 *  is no turn. */
const isOnItsSide = () => {
  if (innerWidth !== width) {
    width = innerWidth;
    onItsSide = innerWidth > innerHeight;
  }
  return onItsSide;
};
/** For a component, drawn again when the screen was turned. */
export const useOnItsSide = () => useSyncExternalStore(onResize, isOnItsSide);
