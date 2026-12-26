// Instead of the trip, after it was deleted.
import { tn, useT } from "../../i18n";
import { Tripo } from "../Tripo";

/** name: what the trip was called, "" when that isn't known. unsent: how many edits still wait on this phone. */
export function TripGone({ name, unsent }: { name: string; unsent: number }) {
  const t = useT();
  return (
    <main className="signedout">
      <Tripo big />
      <h1>{name ? t("“{title}” is deleted", { title: name }) : t("This trip was deleted")}</h1>
      <p>{t("The site’s admin removed it, and this device’s copy is gone too.")}</p>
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
