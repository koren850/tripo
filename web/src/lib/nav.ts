// Moving between screens with the app's own Back button.
import { useApp } from "../data/store";
/** Back from the current screen, at once. The entry in the phone's history goes after it (useBackButton in App.tsx). Going
 *  back through the history instead left the app when the button was pressed twice on a slow phone. */
export const goBack = () => useApp.getState().back();
