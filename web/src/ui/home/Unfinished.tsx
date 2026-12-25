// In place of the first steps: this trip is a copy, or gets a file, that has not arrived whole (the page was closed, the
// connection went). Until that is finished or given up, the server refuses every edit.
import { useState } from "react";
import { copyOf, exportTrip, importTrip, openArchive } from "../../data/archive";
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { refresh } from "../../data/sync";
import { t as tt, useT } from "../../i18n";
import { Problem, tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";
import { cancelImport, copyNote } from "./api";
import { Bar } from "./Build";
import { inOurWords } from "./ExportTrip";

const GONE = ["unauthorized", "not_found", "trip_deleted", "owner_only"];
/** settings: on the screen where a file is chosen. */
export default function Unfinished({ settings }: { settings?: boolean }) {
  const t = useT();
  const owner = useApp((s) => s.role === "owner");
  const importing = useApp((s) => s.importing);
  const { busy, problem, run } = useWork();
  const [from] = useState(() => copyNote.get(HERE.id));
  const [photos, setPhotos] = useState({ done: 0, total: 0 });
  if (!owner)
    return (
      <p className="note" role="status" id="unfinished">
        {t("Places are still being brought into this trip, so nothing can be changed yet.")}
      </p>
    );
  const end = () => {
    copyNote.drop(HERE.id);
    refresh();
  };
  const finish = () =>
    run(() =>
      (async () => {
        const copy = await sure(tripKeys(from!.id), async () =>
          copyOf(await openArchive(await exportTrip(from!.id, setPhotos)), from!),
        ).catch((e) => {
          throw GONE.includes(e.code)
            ? new Problem("said", tt("The trip it is a copy of can’t be opened on this device any more."))
            : e;
        });
        const send = () => importTrip(HERE.id, copy, setPhotos);
        setPhotos({ done: 0, total: 0 });
        // "exists": the other trip has changed since, so this is not the copy that was begun. That one makes room for it.
        await send().catch(async (e) => {
          if (e.code !== "exists") throw e;
          await cancelImport(HERE.id);
          return send();
        });
        end();
      })().catch(inOurWords),
    );
  const empty = () =>
    run(async () => {
      if (importing) await cancelImport(HERE.id);
      end();
    });
  return (
    <section className="starter" id="unfinished" aria-label={t("This trip isn’t complete yet")}>
      <div className="starthead">
        <b>{t("This trip isn’t complete yet")}</b>
      </div>
      <p className="small">
        {from
          ? t("The copy stopped before everything had arrived. The trip it comes from is not affected.")
          : t("A file is being brought in, or that stopped half-way. Choose the same file again and it goes on.")}{" "}
        {importing &&
          t(
            "Nothing can be changed until then. If it is still running in another window or on another device, just wait.",
          )}
      </p>
      {busy && (
        <div role="status">
          <p className="small">{photos.total ? t("Photos: {done} of {total}", photos) : t("Loading…")}</p>
          <Bar {...photos} label={t("Photos")} />
        </div>
      )}
      <Wrong text={problem} />
      <div className="row">
        {from ? (
          <button type="button" className="btn primary" disabled={busy} onClick={finish}>
            {t("Finish the copy")}
          </button>
        ) : (
          !settings && (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() => useApp.getState().openAdmin("import")}
            >
              {t("Choose the file")}
            </button>
          )
        )}
        <button type="button" className="btn" disabled={busy} onClick={empty}>
          {t("Start with an empty trip")}
        </button>
      </div>
    </section>
  );
}
