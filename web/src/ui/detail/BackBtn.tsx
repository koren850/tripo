// The Back button at the head of every screen inside the sheet.
import { Icon } from "../icons";
import { useT } from "../../i18n";
import { goBack } from "../../lib/nav";

/** The button at the top left. label: where it leads. */
export function BackBtn({ label, onClick }: { label: string; onClick?: () => void }) {
  const t = useT();
  const back = t("Back");
  return (
    <button
      className="back"
      id="back"
      aria-label={label === back ? undefined : `${back}: ${label}`}
      onClick={onClick || goBack}
    >
      <Icon n="back" size={18} /> <span>{label}</span>
    </button>
  );
}
