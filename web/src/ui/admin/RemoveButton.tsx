// The ✕ at the end of a row in the category editor.
import { useT } from "../../i18n";

/** name: what the row is about ("" while it has no name), so that a screen reader says which one goes. */
export function RemoveButton({ name, disabled, onRemove }: { name: string; disabled?: boolean; onRemove: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className="btn danger removebtn"
      aria-label={name.trim() ? t("Remove {name}", { name }) : t("Remove")}
      disabled={disabled}
      onClick={onRemove}
    >
      ✕
    </button>
  );
}
