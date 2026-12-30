// How high the drawer stands on a phone. "Visible" is how many pixels of it show above the bottom edge; it moves with
// transform (--ty), and the map and the buttons over it follow the same number (--vis). On a wide screen it stands still.
import type { RefObject } from "react";
import { SNAP, isWide, setSheetVisible, visFor } from "../../lib/layout";

/** The page's root, which carries --vis and the classes that say how high the drawer is. */
export const appElement = () => document.getElementById("app") || document.documentElement;

/** What sheetPosition gives. */
export type SheetPosition = ReturnType<typeof sheetPosition>;

/** The position of this drawer. grab: the strip with its handle. list: the part that scrolls. */
export function sheetPosition(
  sheet: RefObject<HTMLElement | null>,
  grab: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
) {
  // The sheet's height only changes on resize: measure it then, not on every touch move (that forced a layout each time).
  let measured = 0;
  let closed = 30; // how much shows when it is closed
  const height = () => measured || (measured = sheet.current?.getBoundingClientRect().height || innerHeight * 0.9);

  /** Show so many pixels of it. */
  const show = (pixels: number) => {
    const el = sheet.current!;
    const full = height();
    const app = appElement();
    const visible = Math.min(Math.max(pixels, closed), full);
    el.classList.toggle("closed", visible <= closed + 4);
    el.classList.toggle("tall", visible > innerHeight - 130);
    el.style.setProperty("--ty", full - visible + "px");
    app.style.setProperty("--vis", visible + "px");
    app.classList.toggle("sheet-high", visible > innerHeight * 0.7);
    app.classList.toggle("sheet-low", visible <= closed + 4);
    setSheetVisible(visible);
  };

  /** On a wide screen (also a tablet that was turned): nothing of the drawer may stay behind. */
  const standStill = () => {
    const el = sheet.current!;
    setSheetVisible(0);
    el.style.removeProperty("--ty");
    el.style.removeProperty("--below");
    el.classList.remove("closed", "tall");
    appElement().classList.remove("sheet-high", "sheet-low");
    if (list.current) list.current.style.touchAction = "";
  };

  return {
    show,
    /** Measure it again: the screen may have changed. */
    remeasure: () => {
      measured = 0;
    },
    /** How much of it shows now. */
    visible: () => height() - (parseFloat(sheet.current!.style.getPropertyValue("--ty")) || 0),
    /** How much shows when it is closed, half open and full. */
    stops: () => Object.values(SNAP).map((snap) => visFor(snap, height(), closed)),
    /** Go to one of the stops (SNAP). */
    moveTo: (snap: number) => {
      if (isWide()) {
        standStill();
        return;
      }
      // Closed, only the handle shows, above the strip that a phone keeps for its own swipe up.
      closed =
        Math.max(30, Math.round(grab.current?.offsetHeight || 30)) +
        (parseFloat(getComputedStyle(sheet.current!).getPropertyValue("--home-bar")) || 0);
      if (list.current) list.current.style.touchAction = snap >= SNAP.full ? "pan-y" : "none";
      const visible = visFor(snap, height(), closed);
      // Half open, its lower part is under the edge of the screen: a bar with Save stands above that (.formbar in forms.css).
      sheet.current!.style.setProperty("--below", (snap === SNAP.half ? height() - visible : 0) + "px");
      show(visible);
    },
  };
}
