// Moving between screens with the phone's back button.
import { useApp } from "../data/store";
/** Back from the current screen. Uses the history entry the app keeps while a screen is open (see useBackButton in App). */
export function goBack() {
  if (history.state?.pt) history.back(); else useApp.getState().back();
}
