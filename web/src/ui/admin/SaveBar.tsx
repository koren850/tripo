// The bar with Save under a long screen of settings. It looks like the one of the place form (.formbar in forms.css), and
// is there only while there is something to save.
import { useEffect, type ReactNode } from "react";
import { focusLost } from "../people/focus";
import { Wrong } from "../people/ui";

/** problem: why it wasn't saved, said beside the button, where one looks. onSave: left out in a <form>, which the button then
 *  sends (so does Enter). children: more buttons. */
export const SaveBar = ({
  id,
  label,
  problem,
  busy,
  onSave,
  children,
}: {
  id: string;
  label: string;
  problem?: string | null;
  busy: boolean;
  onSave?: () => void;
  children?: ReactNode;
}) => {
  // Saved: the bar goes, and the focus with it. Then it is at the screen's title, not at the start of the page.
  useEffect(
    () => () => {
      requestAnimationFrame(() => {
        if (focusLost()) document.getElementById("adminTitle")?.focus({ preventScroll: true });
      });
    },
    [],
  );
  return (
    <div className="formbar savebar">
      <Wrong text={problem || null} />
      <button type={onSave ? "button" : "submit"} className="btn primary" id={id} disabled={busy} onClick={onSave}>
        {label}
      </button>
      {children}
    </div>
  );
};
