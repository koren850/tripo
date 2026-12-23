// Work on the open screen that would be gone if it closed. Escape is easy to press by accident, so it then doesn't close
// the screen (lib/focus.ts); the button at its top still does. (The settings
// ask "Leave without saving?" whichever way they are left: ui/admin/save.tsx.)
import { useEffect } from "react";
import { useDraft } from "../data/store";
let open = 0;
/** yes: this form holds something that was typed or chosen and not saved. */
export function useUnsaved(yes: boolean) {
  useDraft(yes);
  useEffect(() => { if (!yes) return; open++; return () => { open--; }; }, [yes]);
}
/** Whether closing the screen now would lose something. */
export const unsaved = () => open > 0;
