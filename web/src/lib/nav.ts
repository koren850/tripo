// Moving between screens with the phone's back button.
import { useApp } from "../data/store";
/** Back from the current screen. Uses the history entry the app keeps while a screen is open (see useBackButton in App). */
export function goBack() {
  const s = useApp.getState();
  if (history.state?.pt && !s.unsaved) history.back(); else s.back(); // unsaved: it only asks, so the entry stays
}
