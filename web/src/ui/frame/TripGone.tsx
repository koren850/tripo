// Instead of the trip, after it was deleted.
import { tn, useT } from "../../i18n";
import { Tripo } from "../Tripo";

/** unsent: how many edits still wait on this phone. */
export function TripGone({ unsent }: { unsent: number }) {
  const t = useT();
  return (
    <main className="signedout">
      <Tripo big />
      <h1>{t("This trip was deleted")}</h1>
      <p>{t("Its owner removed it, and this device’s copy is gone too.")}</p>
      {unsent > 0 && (
        <p>
          {tn(
            unsent,
            "{n} change was not sent yet. It waits on this phone in case the trip is brought back.",
            "{n} changes were not sent yet. They wait on this phone in case the trip is brought back.",
          )}
        </p>
      )}
      <p>
        <a href="/#trips">{t("Your trips")}</a>
      </p>
    </main>
  );
}
