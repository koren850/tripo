// "Are you sure?", in place of the button that asked. Every such box on these screens is this one, so that the keyboard and
// screen readers always find the same: the question is read out, and the focus is on the button that changes nothing.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useT } from "../../i18n";
import { useFocusBack } from "./focus";

/** children: the question, or what will happen. label: what the box is called when it has no question. more: what can be
 *  chosen or typed along with it; a field in it with autoFocus takes the focus. no: "Cancel" unless it says something else.
 *  from: the id of the button that opened the box, which gets the focus back. */
export function ConfirmBox({
  children,
  label,
  more,
  yes,
  no,
  danger,
  busy,
  from,
  onYes,
  onNo,
}: {
  children?: ReactNode;
  label?: string;
  more?: ReactNode;
  yes: string;
  no?: string;
  danger?: boolean;
  busy: boolean;
  from?: string;
  onYes: () => void;
  onNo: () => void;
}) {
  const t = useT();
  const question = useId();
  const box = useRef<HTMLDivElement>(null);
  const safe = useRef<HTMLButtonElement>(null);
  useFocusBack(from);
  useEffect(() => {
    if (!box.current?.contains(document.activeElement)) safe.current?.focus();
  }, []);
  return (
    <div
      className="rollbox"
      role="group"
      ref={box}
      onKeyDown={(e) => {
        // Escape only takes back the question. (From a field it leaves the field first, as everywhere.)
        if (e.key !== "Escape" || busy || (e.target as Element).matches("input, textarea, select")) return;
        e.preventDefault();
        onNo();
      }}
      {...(children ? { "aria-labelledby": question } : { "aria-label": label })}
    >
      {/* A form, so that Enter in a text field says yes. */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onYes();
        }}
      >
        {children && (
          <p className="small" id={question}>
            {children}
          </p>
        )}
        {more}
        <div className="row">
          <button
            type="button"
            className={`btn small-btn ${danger ? "danger" : "primary"}`}
            disabled={busy}
            onClick={onYes}
          >
            {yes}
          </button>
          <button type="button" className="btn small-btn" ref={safe} onClick={onNo}>
            {no || t("Cancel")}
          </button>
        </div>
      </form>
    </div>
  );
}
