// "Deleted … Undo": stays a few seconds, longer while it is pointed at or focused.
import { useEffect, useState } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { Icon } from "../icons";

const STAYS = 9000;
export function UndoBar() {
  const t = useT(), undo = useApp((s) => s.undo), [held, setHeld] = useState(false);
  useEffect(() => { setHeld(false); }, [undo]);
  useEffect(() => {
    if (!undo || held) return;
    const timer = setTimeout(() => useApp.setState({ undo: null }), STAYS);
    return () => clearTimeout(timer);
  }, [undo, held]);
  return ( // the live region is always there, so that its new text is read out
    <div className={undo ? "undobar" : ""} id="undo" role="status" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {undo && <><span>{undo.text}</span><button type="button" id="undoBtn" onClick={() => { useApp.setState({ undo: null }); undo.run(); }}><Icon n="undo" size={18} /> {t("Undo")}</button></>}
    </div>
  );
}
