// The imports of this trip whose places are still here, under the choice of a file.
import { useMemo, useState } from "react";
import { useApp } from "../../../data/store";
import { db } from "../../../data/sync";
import { locale, tn, useT } from "../../../i18n";
import { imports } from "../plan";
import { useFocusBack } from "../useFocusBack";
import { places, some } from "./words";

/** One import, as plan.ts finds it among the places. */
type Made = ReturnType<typeof imports>[number];

/** One earlier import, with a way to take it back. onRemoved: that was done, and its line goes away. */
function EarlierImport({ made, owner, onRemoved }: { made: Made; owner: boolean; onRemoved: () => void }) {
  const t = useT();
  const { ids, of, names, at } = made;
  const isPart = ids.length < of; // some were deleted since, or are still on another phone
  const [asking, setAsking] = useState(false);
  const undo = useFocusBack(asking);
  // (Places that have lost their order don't say when they came.)
  const when = Number.isFinite(at)
    ? new Intl.DateTimeFormat(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
        at,
      )
    : "";
  return (
    <li>
      <span className="what">
        <b>{isPart ? t("{n} of {places}", { n: ids.length, places: places(of) }) : places(ids.length)}</b>{" "}
        <span className="small">{when}</span>
        <span className="sub">{some(names)}</span>
      </span>
      {owner && !asking && (
        <button type="button" className="btn danger" ref={undo} onClick={() => setAsking(true)}>
          {t("Undo")}
        </button>
      )}
      {asking && (
        <div className="note" role="alert">
          {tn(
            ids.length,
            "Remove this place for everyone, with what was written on it since?",
            "Remove these {n} places for everyone, with what was written on them since?",
          )}
          {isPart && (
            <p className="small" id="i-partly">
              {t(
                "Not all of its places are here. If another phone is still sending some, they come after this, and you can undo again.",
              )}
            </p>
          )}
          <div className="row">
            <button
              type="button"
              className="btn danger"
              id="i-undo2"
              onClick={() => {
                if (!db.deletePlaces(ids)) return setAsking(false);
                useApp.getState().toast(t("The import is taken back."));
                onRemoved();
              }}
            >
              {t("Remove them")}
            </button>
            <button type="button" className="btn" autoFocus onClick={() => setAsking(false)}>
              {t("Keep")}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

/** Imports whose places are still here. The owner can take each back, whoever made it and on whichever phone. */
export function EarlierImports({ owner, onRemoved }: { owner: boolean; onRemoved: () => void }) {
  const t = useT();
  const all = useApp((s) => s.places);
  const list = useMemo(() => imports(all), [all]);
  if (!list.length) return null;
  return (
    <section className="earlier" aria-label={t("Earlier imports")}>
      <h3>{t("Earlier imports")}</h3>
      <ul>
        {list.map((made) => (
          <EarlierImport key={made.batch} made={made} owner={owner} onRemoved={onRemoved} />
        ))}
      </ul>
      {!owner && <p className="small">{t("Only the trip’s owner can take an import back.")}</p>}
    </section>
  );
}
