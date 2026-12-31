// A copy of every trip, one file each, as "Export" makes them: for the admin, whose site keeps no other backup. Trips they
// aren't in are visited for it (home/Visit.tsx), and left again.
import { useState } from "react";
import { exportTrip, fileName, saveFile } from "../../../data/archive";
import { tn, useT } from "../../../i18n";
import { call, hostKeys, tripKeys, why, type KeyApi } from "../../people/api";
import { sure } from "../../people/sure";
import { ConfirmBox, ago, useWork } from "../../people/ui";
import { inOurWords, PhotoProgress, type Photos } from "../ExportTrip";
import { noteOf } from "../api";
import type { HomeItem } from "../useTrips";
import { visit } from "../Visit";
import { nameOf } from "../cards";
import { ownsHere } from "./parts";

const WHEN = "tm-copies"; // in localStorage: when all were last saved on this device
const lastTime = () => {
  try {
    return Number(localStorage.getItem(WHEN)) || 0;
  } catch {
    return 0;
  }
};

/** The archive of one trip. */
async function copyOf(trip: HomeItem, onPhotos: (photos: Photos) => void) {
  if (ownsHere(trip)) return sure(tripKeys(trip.id), () => exportTrip(trip.id, onPhotos));
  const putBack = noteOf(trip.id);
  const opened = await visit(trip.id, true);
  if (opened.as === "person") return sure(tripKeys(trip.id), () => exportTrip(trip.id, onPhotos));
  // (too long since the admin's passkey was checked: once more, and the trip hears of it by being opened again)
  const keys: KeyApi = {
    ...hostKeys,
    confirm: async (response) => {
      await hostKeys.confirm(response);
      return visit(trip.id, true);
    },
  };
  try {
    return await sure(keys, () => exportTrip(trip.id, onPhotos));
  } finally {
    await call("DELETE", `/t/${trip.id}/api/me/visit`).catch(() => {}); // (else it ends by itself, some hours later)
    putBack();
  }
}

/** The button, how far it is, and what couldn't be saved. */
export function SaveAll({ trips }: { trips: HomeItem[] }) {
  const t = useT();
  const { busy, run } = useWork();
  const [asking, ask] = useState(false);
  const [at, setAt] = useState<{ n: number; title: string } | null>(null);
  const [photos, setPhotos] = useState<Photos | null>(null);
  const [saved, setSaved] = useState<number | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [last, setLast] = useState(lastTime);
  const all = trips.filter(({ status }) => status !== "deleted");
  if (!all.length) return null;
  const go = () =>
    run(async () => {
      ask(false);
      setSaved(null);
      setFailed([]);
      let done = 0;
      const missing: string[] = [];
      for (const [i, trip] of all.entries()) {
        setAt({ n: i + 1, title: nameOf(trip) });
        setPhotos(null);
        try {
          const blob = await copyOf(trip, setPhotos).catch(inOurWords);
          saveFile(blob, fileName(trip.slug, "zip"));
          done++;
        } catch (e) {
          if ((e as { code?: string })?.code === "dismissed") break; // (they closed the question about the passkey)
          missing.push(`${nameOf(trip)}: ${why(e)}`);
        }
      }
      setAt(null);
      setSaved(done);
      setFailed(missing);
      if (done < all.length) return;
      const now = Date.now();
      setLast(now);
      try {
        localStorage.setItem(WHEN, String(now));
      } catch {}
    });
  return (
    <div className="saveall" id="saveAll">
      <p className="small">
        {t(
          "This site keeps no backup by itself. Save a copy of every trip now and then: one file each, photos and all.",
        )}{" "}
        {last > 0 && t("Last saved on this device {when}.", { when: ago(last) })}
      </p>
      {asking && (
        <ConfirmBox yes={t("Save them")} busy={busy} from="saveAllBtn" onYes={go} onNo={() => ask(false)}>
          {t(
            "Your browser may ask whether this site may save several files: allow it, and leave this page open until all are there. Keep them private: they hold everything, also names.",
          )}
        </ConfirmBox>
      )}
      {at && (
        <>
          <p role="status">{t("Trip {n} of {total}: {title}", { n: at.n, total: all.length, title: at.title })}</p>
          <PhotoProgress photos={photos} />
        </>
      )}
      {saved !== null && (
        <p role="status" className={failed.length ? "" : "good"}>
          {tn(saved, "{n} trip saved", "{n} trips saved")}
        </p>
      )}
      {failed.length > 0 && (
        <ul className="pwrong" role="alert">
          {failed.map((one) => (
            <li key={one}>{one}</li>
          ))}
        </ul>
      )}
      {!asking && (
        <button type="button" className="btn" id="saveAllBtn" disabled={busy} onClick={() => ask(true)}>
          {t("Save a copy of every trip…")}
        </button>
      )}
    </div>
  );
}
