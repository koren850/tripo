// Two owners changed the trip's settings at once: the second one decides, and nothing is lost unseen.
import { useT } from "../i18n";

export function Clash({ mine, theirs }: { mine: () => void; theirs: () => void }) {
  const t = useT();
  return (
    <div className="rollbox" id="clash" role="alert">
      <p className="small">{t("Someone else changed these settings after you opened them, so yours are not saved. You can see theirs, without your edits, or save yours over them.")}</p>
      <div className="row">
        <button type="button" className="btn small-btn primary" id="clashTheirs" onClick={theirs}>{t("Show theirs")}</button>
        <button type="button" className="btn small-btn danger" id="clashMine" onClick={mine}>{t("Save mine over theirs")}</button>
      </div>
    </div>
  );
}
