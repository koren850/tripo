// Edits the server refused: kept, with what was typed, until the person sends them again or discards them.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../../data/store";
import { tn, useT } from "../../i18n";
import { focusNext } from "../../lib/focus";
import { Dialog } from "../people/sure";
import { RefusedEdit } from "./RefusedEdit";

/** What is in the dialog. */
function RefusedList({ onClose }: { onClose: () => void }) {
  const t = useT();
  const list = useApp((s) => s.rejected);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Not on the first button, which the browser takes: a second Enter would send that edit again.
  useEffect(() => closeButton.current?.focus(), []);
  return (
    <div id="notSavedList" className="refusedlist">
      {list.map((edit) => (
        <RefusedEdit key={edit.key} edit={edit} />
      ))}
      <div className="row">
        <button type="button" className="btn" ref={closeButton} onClick={onClose}>
          {t("Close")}
        </button>
      </div>
    </div>
  );
}

/** The button "… not saved" beside the drawer's handle, and the list it opens. */
export function NotSaved() {
  const t = useT();
  const list = useApp((s) => s.rejected);
  const [open, setOpen] = useState(false);
  const close = () => {
    setOpen(false);
    focusNext("#notSaved", "#sheethead h2", "#back");
  };
  useEffect(() => {
    if (open && !list.length) close(); // the last one is done with, and the button gone
  }, [open, list.length]);
  return (
    <>
      {/* always there, so that the button is read out when it comes */}
      <div role="status" className={list.length ? "notsavedbox" : undefined}>
        {list.length > 0 && (
          <button type="button" id="notSaved" className="notsaved" aria-haspopup="dialog" onClick={() => setOpen(true)}>
            <span>{tn(list.length, "{n} change not saved", "{n} changes not saved")}</span>
          </button>
        )}
      </div>
      {open &&
        list.length > 0 &&
        // (not inside the drawer: a finger on the list would drag it)
        createPortal(
          <Dialog title={t("Not saved")} onClose={close}>
            <RefusedList onClose={close} />
          </Dialog>,
          document.getElementById("app")!,
        )}
    </>
  );
}
