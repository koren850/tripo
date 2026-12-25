// The ✕ at the end of a row in the category editor.
import { useT } from "../../i18n";
import { Icon, named } from "../icons";

/** name: what the row is about ("" while it has no name), so that a screen reader says which one goes. */
export function RemoveButton({ name, disabled, onRemove }: { name: string; disabled?: boolean; onRemove: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className="btn danger removebtn"
      {...named(name.trim() ? t("Remove {name}", { name }) : t("Remove"))}
      disabled={disabled}
      onClick={onRemove}
    >
      <Icon n="close" size={18} />
    </button>
  );
}
