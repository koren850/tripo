// On a small phone the buttons of a place may not fit on the half open drawer. Then it opens fully by itself. (Back puts it
// where the list had it: data/store.ts.)
import { SNAP } from "../../lib/layout";
import { useApp } from "../../data/store";

/** Open the drawer fully for this place. */
export const raiseDrawer = () => useApp.getState().setSnap(SNAP.full);
