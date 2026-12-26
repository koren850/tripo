// "Deleted … Undo": stays a few seconds, longer while it is pointed at or focused.
import { useEffect, useRef, useState } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { FadesAway } from "../../lib/motion";
import { Icon } from "../icons";
import { toHeading } from "./remove";

const STAYS = 9000;
/** "Undo" after a place was deleted. */
export function UndoBar() {
  const t = useT();
  const undo = useApp((s) => s.undo);
  const [held, setHeld] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  // The button that was pressed is gone. With the keyboard, Undo is too far away to be found in time, so it has the focus.
  useEffect(() => {
    setHeld(false);
    if (undo?.byKey) button.current?.focus();
    else if (undo && !document.activeElement?.matches("input, textarea")) toHeading(); // (a photo came: they write already)
  }, [undo]);
  useEffect(() => {
    if (!undo || held) return;
    const timer = setTimeout(() => useApp.setState({ undo: null }), STAYS);
    return () => clearTimeout(timer);
  }, [undo, held]);
  return (
    // the live region is always there, so that its new text is read out
    <div
      ref={bar}
      className={undo ? "undobar" : ""}
      id="undo"
      role="status"
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          useApp.setState({ undo: null });
          toHeading();
        }
      }}
    >
      {undo && (
        <>
          <FadesAway of={bar} />
          <span>{undo.text}</span>
          <button type="button" ref={button} id="undoBtn" onClick={undo.run}>
            <Icon n="undo" size={18} /> {t("Undo")}
          </button>
        </>
      )}
    </div>
  );
}
