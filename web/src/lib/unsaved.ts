// Work on the open screen that would be gone if it closed. Escape is easy to press by accident, so it then doesn't close
// the screen (lib/focus.ts); the button at its top still does. A place's form is kept as a draft then. What is kept nowhere
// (the settings, the trip info) asks "Leave without saving?" whichever way it is left (useAsks).
import { useEffect } from "react";
import { useApp, useDraft } from "../data/store";

let open = 0; // how many such forms
/** yes: this form holds something that was typed or chosen and not saved. */
export function useUnsaved(yes: boolean) {
  useDraft(yes);
  useEffect(() => {
    if (!yes) return;
    open++;
    return () => {
      open--;
    };
  }, [yes]);
}
/** Whether closing the screen now would lose something. */
export const unsaved = () => open > 0;
/** yes: the open screen holds something that would be gone for good. Leaving it then asks first (ui/Leaving.tsx). */
export function useAsks(yes: boolean) {
  useEffect(() => {
    useApp.setState({ unsaved: yes });
    return () => useApp.setState({ unsaved: false, leaving: null });
  }, [yes]);
}
