// "Leave without saving?": asked whichever way a screen is left that holds something typed (useAsks in lib/unsaved.ts).
import { useApp } from "../data/store";
import { useT } from "../i18n";
import { Dialog } from "./people/sure";

/** The question, while it is asked (`leaving` in the store). Some of these forms take many minutes to fill in: one stray
 *  press must not empty them. */
export function Leaving() {
  const t = useT();
  const go = useApp((s) => s.leaving);
  const stay = () => useApp.setState({ leaving: null });
  if (!go) return null;
  return (
    <Dialog title={t("Leave without saving?")} onClose={stay}>
      <p>{t("Your changes on this screen are not saved yet.")}</p>
      <div className="row">
        <button type="button" className="btn primary" autoFocus onClick={stay}>
          {t("Stay here")}
        </button>
        <button
          type="button"
          className="btn danger"
          id="leaveUnsaved"
          onClick={() => {
            useApp.setState({ leaving: null, unsaved: false });
            go();
          }}
        >
          {t("Leave without saving")}
        </button>
      </div>
    </Dialog>
  );
}
