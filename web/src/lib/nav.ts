// Moving between screens with the phone's back button.
import { useEffect, useRef } from "react";
import { useApp } from "../data/store";

/* Steps inside a screen (choosing a point, the import): back leaves the innermost one first, and the screen stays. */
const steps: (() => void)[] = [];
/** While `open`, back does this instead of leaving the screen. */
export function useBackStep(open: boolean, leave: () => void) {
  const now = useRef(leave);
  now.current = leave;
  useEffect(() => {
    if (!open) return;
    const step = () => now.current();
    steps.push(step);
    return () => { steps.splice(steps.indexOf(step), 1); };
  }, [open]);
}
/** One step back: out of the innermost step, or else of the screen. */
export function stepBack() {
  const step = steps.at(-1);
  if (step) step(); else useApp.getState().back();
}
/** Back from the current screen. Uses the history entry the app keeps while a screen is open (see useBackButton in App). */
export function goBack() {
  if (history.state?.pt) history.back(); else stepBack();
}
