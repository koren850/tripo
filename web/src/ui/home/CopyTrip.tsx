// "Copy as a new trip": the trip is exported and brought in again, here on this device, without what is only for the first one.
import { useState } from "react";
import { copyOf, exportTrip, importTrip, openArchive } from "../../data/archive";
import { useT } from "../../i18n";
import { tripKeys } from "../people/api";
import { sure } from "../people/sure";
import { Wrong, useWork } from "../people/ui";
import type { HomeTrip } from "./api";
import { Build, type Plan } from "./Build";
import { PhotoProgress, inOurWords, type Photos } from "./ExportTrip";
import { DateFields } from "./NewTrip";
import { Step } from "./Step";

/** A new trip that is a copy of another. */
export function CopyTrip({ trip, onHome }: { trip: HomeTrip; onHome: () => void }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [places, setPlaces] = useState(true);
  const [days, setDays] = useState({ start: "", end: "" });
  const [plan, setPlan] = useState<Plan | null>(null);
  const [photos, setPhotos] = useState<Photos | null>(null);
  const [title, setTitle] = useState(() => t("{title} again", { title: (trip.name || "").slice(0, 50) }));
  const wrong = !!days.start && !!days.end && days.end < days.start;
  if (plan) return <Build plan={plan} onBack={() => setPlan(null)} onHome={onHome} />;
  const go = async () => {
    const name = title.trim();
    const copy = await run(() =>
      sure(tripKeys(trip.id), async () =>
        copyOf(await openArchive(await exportTrip(trip.id, setPhotos)), { places, title: name, ...days }),
      ).catch(inOurWords),
    );
    setPhotos(null);
    if (copy)
      setPlan({
        copy: { id: trip.id, places, title: name, ...days },
        trip: {
          name,
          owner: trip.person || t("Owner"),
          config: { ...(trip.city ? { city: trip.city } : {}), ...(days.start ? { start: days.start } : {}) },
        },
        fill: (id, on) => importTrip(id, copy, on),
      });
  };
  return (
    <Step
      title={t("Copy “{title}”", { title: trip.name || "" })}
      lead={t(
        "A new trip that starts from this one. People, stays, notes, comments, bookings and the history stay behind.",
      )}
      onBack={onHome}
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          go();
        }}
      >
        <fieldset className="choices">
          <legend>{t("What to copy")}</legend>
          <label>
            <input type="radio" name="what" checked={places} onChange={() => setPlaces(true)} />
            <span>
              <b>{t("Settings and places")}</b>
              <small>{t("With their photos. Nothing is marked as visited or booked.")}</small>
            </span>
          </label>
          <label>
            <input type="radio" name="what" checked={!places} onChange={() => setPlaces(false)} />
            <span>
              <b>{t("Settings only")}</b>
              <small>{t("Map area, categories, filters and languages.")}</small>
            </span>
          </label>
        </fieldset>
        <label>
          {t("Name of the new trip")}
          <input value={title} maxLength={60} required onChange={(e) => setTitle(e.target.value)} />
        </label>
        <DateFields {...days} onChange={setDays} />
        <Wrong text={wrong ? t("The last day is before the first.") : null} />
        {busy && <PhotoProgress photos={photos} />}
        <Wrong text={problem} />
        <button className="btn primary big" disabled={busy || wrong || !title.trim()}>
          {t("Copy the trip")}
        </button>
      </form>
    </Step>
  );
}
