// Work on the open screen that isn't saved yet. (The three questions about it are listed in lib/editing.ts.)
// - Would Escape lose it? Escape is easy to press by accident, so it then doesn't close the screen (lib/focus.ts). The
//   button at its top still does; a place's form is kept as a draft then.
// - Must leaving ask first? What is kept nowhere (the settings, the trip info) asks "Leave without saving?" whichever way
//   it is left (useAsks, and ui/Leaving.tsx).
import { useEffect } from "react";
import { useApp, useDraft } from "../data/store";

let changedForms = 0;
/** yes: this form holds something that was typed or chosen and not saved. Escape and a reload then leave it alone. */
export function useUnsaved(yes: boolean) {
  useDraft(yes);
  useEffect(() => {
    if (!yes) return;
    changedForms++;
    return () => {
      changedForms--;
    };
  }, [yes]);
}
/** Whether closing the screen with Escape now would lose something. */
export const escapeWouldLoseWork = () => changedForms > 0;
/** yes: the open screen holds something that would be gone for good. Leaving it then asks first (ui/Leaving.tsx). */
export function useAsks(yes: boolean) {
  useEffect(() => {
    useApp.setState({ unsaved: yes });
    return () => useApp.setState({ unsaved: false, leaving: null });
  }, [yes]);
}
