// The first stop of the Tab key: past the map, the search and the chips, to the list. It shows only while it has the focus.
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { focusHeading } from "../../lib/focus";
import { SNAP } from "../../lib/layout";

/** From the list's heading, the next stops are the trip's menu and the places. */
function toList() {
  useApp.getState().expand(SNAP.half); // (what is in a closed drawer can't have the focus)
  requestAnimationFrame(() => {
    const heading = document.getElementById("listTitle");
    if (heading) focusHeading(heading);
  });
}

/** Only over the list: any other screen takes the focus itself when it opens (lib/focus.ts). */
export function SkipToList() {
  const t = useT();
  const isList = useApp((s) => s.view === "list");
  if (!isList) return null;
  return (
    <button type="button" className="btn skip" id="skip" onClick={toList}>
      {t("Skip to the list")}
    </button>
  );
}
