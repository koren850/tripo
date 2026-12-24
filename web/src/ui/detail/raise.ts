// On a small phone the buttons of a place may not fit on the half open drawer. Then it opens fully by itself, and goes back
// to half when the person is back on the list, unless they have moved it in the meantime.
import { useApp } from "../../data/store";

let raised = false;
/** Open the drawer fully, for as long as this place (or what is opened from it) shows. */
export function raiseDrawer() {
  useApp.getState().setSnap(2);
  raised = true;
}
useApp.subscribe((s, was) => {
  if (!raised) return;
  if (s.snap !== 2)
    raised = false; // moved by hand, or by something else
  else if (s.view === "list" && was.view !== "list") {
    raised = false;
    s.setSnap(1);
  }
});
