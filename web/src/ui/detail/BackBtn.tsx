// The Back button at the head of every screen inside the sheet.
import { Icon } from "../icons";
import { goBack } from "../../lib/nav";

/** The button at the top left. label: where it leads. */
export function BackBtn({ label, onClick }: { label: string; onClick?: () => void }) {
  return (
    <button className="back" id="back" onClick={onClick || goBack}>
      <Icon n="back" size={18} /> <span>{label}</span>
    </button>
  );
}
