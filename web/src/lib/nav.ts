// Moving between screens with the app's own Back button and the phone's.
import { useEffect, useRef } from "react";
import { useApp } from "../data/store";

/* Steps inside a screen (choosing a point, the import), or something over it (the list "Not saved"): back leaves the
   innermost one first, and the screen stays. */
const steps: (() => void)[] = [];
/** While `open`, back does this instead of leaving the screen. */
export function useBackStep(open: boolean, leave: () => void) {
  const now = useRef(leave);
  now.current = leave;
  useEffect(() => {
    if (!open) return;
    const step = () => now.current();
    const count = () => useApp.setState({ steps: steps.length }); // (so that the phone's Back button knows, also over the list)
    steps.push(step);
    count();
    return () => {
      steps.splice(steps.indexOf(step), 1);
      count();
    };
  }, [open]);
}
/** One step back: out of the innermost step, or else of the screen. */
export function stepBack() {
  const step = steps.at(-1);
  if (step) step();
  else useApp.getState().back();
}
/** The app's Back button and Escape: at once. The entry in the phone's history goes after it (useBackButton in App.tsx).
 *  Going back through the history instead left the app when the button was pressed twice on a slow phone. */
export const goBack = stepBack;
