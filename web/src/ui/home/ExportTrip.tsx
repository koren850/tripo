// "Export": the whole trip as one file, in its settings and in its menu on the home page. Also what the other screens for a
// trip as a file share: how far the photos are, a size, and what went wrong in our words.
import { useState } from "react";
import { exportTrip, fileName, saveFile, whyArchive } from "../../data/archive";
import { locale, useT } from "../../i18n";
import { Icon } from "../icons";
import { Problem, tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";
import { Bar } from "./Build";

/** An error of the archive in our words, for useWork. */
export const inOurWords = (e: unknown): never => {
  const why = whyArchive(e);
  throw why ? new Problem("said", why) : e;
};
/** A size in megabytes, as a number to show. */
export const megabytes = (bytes: number) =>
  new Intl.NumberFormat(locale(), { maximumFractionDigits: bytes < 1e7 ? 1 : 0 }).format(Math.max(0.1, bytes / 1e6));

/** How many photos have arrived. */
export type Photos = { done: number; total: number };
/** How far collecting a trip is. photos: null until it is known how many there are. */
export function PhotoProgress({ photos }: { photos: Photos | null }) {
  const t = useT();
  return (
    <div role="status">
      <p>{photos?.total ? t("Photos: {done} of {total}", photos) : t("Collecting…")}</p>
      <Bar done={photos?.done || 0} total={photos?.total || 0} label={t("Photos")} />
    </div>
  );
}

/** The whole trip as one file. For an owner; asks for the passkey. */
export function ExportTrip({ trip }: { trip: { id: string; slug: string | null } }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [photos, setPhotos] = useState<Photos | null>(null);
  const [file, setFile] = useState<{ blob: Blob; name: string } | null>(null);
  const go = async () => {
    setFile(null);
    const blob = await run(() => sure(tripKeys(trip.id), () => exportTrip(trip.id, setPhotos)).catch(inOurWords));
    setPhotos(null);
    if (!blob) return;
    const made = { blob, name: fileName(trip.slug, "zip") };
    setFile(made);
    saveFile(made.blob, made.name);
  };
  return (
    <div className="export">
      <p className="small">
        {t(
          "One file with everything: places, photos, notes, comments, trip info, languages, history and people’s names. No invitations or passkeys. Keep it private.",
        )}{" "}
        {t("To use it again, make a new trip and choose “Import a trip”.")}
      </p>
      {busy && <PhotoProgress photos={photos} />}
      {file && (
        <p role="status" className="good">
          <Icon n="check" size={18} />
          <span>
            <bdi>{file.name}</bdi> · <bdi>{t("{n} MB", { n: megabytes(file.blob.size) })}</bdi>
          </span>
        </p>
      )}
      <Wrong text={problem} />
      <div className="row">
        {file && (
          <button type="button" className="btn primary" onClick={() => saveFile(file.blob, file.name)}>
            {t("Save the file again")}
          </button>
        )}
        <button type="button" className={`btn${file ? "" : " primary"}`} id="exportAll" disabled={busy} onClick={go}>
          {file ? t("Export again") : t("Export the whole trip")}
        </button>
      </div>
    </div>
  );
}
