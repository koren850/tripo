// The focus on these screens, for whoever uses a keyboard or a screen reader: what closes gives it back to the control that
// opened it. (Between whole screens it is moved by lib/focus.ts.)
import { useEffect, useRef, type FocusEvent } from "react";

/** Nothing has the focus: what had it is gone, or was greyed out. */
export const focusLost = () => !document.activeElement || document.activeElement === document.body;
/** Give the focus to a control, unless something else has it by now. By its id, because it may have been drawn anew. */
export const focusBack = (id?: string) => {
  if (id && focusLost()) document.getElementById(id)?.focus();
};
/** When this part closes, the focus goes back to the control with this id. */
export function useFocusBack(id?: string) {
  const to = useRef(id);
  to.current = id;
  useEffect(() => () => focusBack(to.current), []);
}
/** For a list whose rows can go (someone is removed or brought back): when the row that had the focus is gone, the control
 *  with this id gets it. Give the result to the onFocus of what is around the list. */
export function useFocusAfterRow(list: unknown, id: string) {
  const last = useRef<Element | null>(null);
  useEffect(() => {
    if (!last.current || last.current.isConnected) return;
    last.current = null;
    if (focusLost()) document.getElementById(id)?.focus({ preventScroll: true });
  }, [list, id]);
  return (e: FocusEvent) => {
    last.current = e.target;
  };
}
