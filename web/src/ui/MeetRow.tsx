// One shared meeting point as a row, in the list and under the form to share your own: who, how long ago, the note. A press
// opens it, with its pin on the map.
import { useApp, type Meet } from "../data/store";
import { sharedText } from "../lib/meets";
import { nameOf } from "../lib/roster";
import { useT } from "../i18n";
import { Icon } from "./icons";

/** Whoever shows it draws it again every minute and when the people change. */
export function MeetRow({ m }: { m: Meet }) {
  const t = useT();
  return (
    <button className="meetrow" onClick={() => useApp.getState().openMeet(m.id)}>
      <span>
        <Icon n="pin" size={16} />{" "}
        <b>
          <bdi>{nameOf(m.id)}</bdi>
        </b>{" "}
        · {t("Meet here")}
      </span>
      {m.note && (
        <span className="says">
          “<bdi>{m.note}</bdi>”
        </span>
      )}
      <span className="small">{sharedText(m)}</span>
    </button>
  );
}
