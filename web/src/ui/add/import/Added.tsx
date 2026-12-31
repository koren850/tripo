// The last screen of the import: the places are on the map.
import { useMemo, useRef, useState } from "react";
import { NO_FILTERS, useApp } from "../../../data/store";
import { db } from "../../../data/sync";
import { tn, useT } from "../../../i18n";
import { hasPos } from "../../../lib/places";
import { showAll } from "../DropPin";
import { imports } from "../plan";

/** Added: look at them, or take them all back. */
export function Added({ batch, n, owner, onMore }: { batch: string; n: number; owner: boolean; onMore: () => void }) {
  const t = useT();
  const all = useApp((s) => s.places);
  const left = useMemo(() => imports(all).find((b) => b.batch === batch)?.ids || [], [all, batch]);
  const [undone, setUndone] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const waiting = useApp((s) => s.pending);
  const words = () => {
    if (!navigator.onLine) return t("They are on this device. Everyone else gets them when you’re back online.");
    if (!waiting) return t("Everyone on the trip sees them now.");
    return t("They are being sent, and everyone on the trip sees them bit by bit. {n} to go.", { n: waiting });
  };
  return (
    <>
      <h3 id="i-done" role="status" tabIndex={-1} ref={heading}>
        {undone ? t("The import is taken back.") : tn(n, "{n} place added", "{n} places added")}
      </h3>
      {!undone && <p>{words()}</p>}
      <div className="row">
        {!undone && (
          <button
            type="button"
            className="btn primary"
            id="i-show"
            onClick={() => {
              useApp.setState({ view: "list", sel: null, cat: "all", sub: "", q: "", filters: NO_FILTERS, snap: 1 });
              showAll(left.map((id) => all.get(id)!).filter(hasPos));
            }}
          >
            {t("Show them on the map")}
          </button>
        )}
        {!undone && owner && (
          <button
            type="button"
            className="btn danger"
            id="i-undo"
            disabled={!left.length}
            onClick={() => {
              if (!db.deletePlaces(left)) return;
              setUndone(true);
              heading.current?.focus(); // this button goes away
            }}
          >
            {t("Undo the import")}
          </button>
        )}
        <button type="button" className="btn" id="i-more" onClick={onMore}>
          {t("Import another file")}
        </button>
      </div>
    </>
  );
}
