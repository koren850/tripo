// For the site's host in a trip they aren't in: who sees them, and the way to join.
import { HERE } from "../../data/here";
import { useT } from "../../i18n";

/** On top of the list and of People. */
export function Visiting() {
  const t = useT();
  return (
    <section className="starter visiting" id="visiting" aria-label={t("You’re here as the admin")}>
      <div>
        <b>{t("You’re here as the admin")}</b>
        <p className="small">{t("The others don’t see you. Your changes are shown in the history.")}</p>
      </div>
      <a className="btn" href={`/#join/${HERE.id}`}>
        {t("Join the trip")}
      </a>
    </section>
  );
}
