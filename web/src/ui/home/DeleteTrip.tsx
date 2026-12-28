// "Delete…": on the home page, and in a trip's settings.
import { useEffect, useRef, useState } from "react";
import { useT } from "../../i18n";
import { Wrong, useWork } from "../people/ui";
import { ExportTrip } from "./ExportTrip";

/** Deleting for good: export first, then the name typed by hand. onDelete asks for the passkey. */
export function DeleteTrip({
  trip,
  days,
  onDelete,
  onCancel,
}: {
  trip: { id: string; slug: string | null; name: string; mayExport: boolean };
  days: number;
  onDelete: () => Promise<unknown>;
  onCancel: () => void;
}) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const [typed, setTyped] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const plain = (s: string) => s.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
  useEffect(() => {
    box.current?.focus();
  }, []);
  return (
    <form
      className="deltrip"
      onSubmit={(e) => {
        e.preventDefault();
        if (plain(typed) === plain(trip.name)) run(onDelete);
      }}
    >
      <p>
        {t(
          "The trip closes on every phone, and their saved copies go too. Changes that were not sent yet wait on those phones in case you bring it back, which you can do for {n} days. After that it is erased.",
          { n: days },
        )}
      </p>
      {trip.mayExport && (
        <details>
          <summary>{t("Export it first")}</summary>
          <ExportTrip trip={trip} />
        </details>
      )}
      <label className="pfield">
        <span>
          {t("Type the trip’s name to delete it:")}{" "}
          <bdi>
            <b>{trip.name}</b>
          </bdi>{" "}
          {trip.slug && <bdi dir="ltr" className="small">{`/${trip.slug}/`}</bdi>}
        </span>
        <input
          ref={box}
          id="delname"
          value={typed}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => setTyped(e.target.value)}
        />
      </label>
      <Wrong text={problem} />
      <div className="row">
        <button className="btn danger" disabled={busy || plain(typed) !== plain(trip.name)}>
          {t("Delete the trip")}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}
