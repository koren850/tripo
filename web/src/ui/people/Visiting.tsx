// For the site's host in a trip they aren't in, or manage as the admin: who sees them, and the way to join or to be
// themselves again.
import { api, HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { call } from "./api";
import { Wrong, useWork } from "./ui";

/** On top of the list and of People. */
export function Visiting() {
  const t = useT();
  const was = useApp((s) => s.was);
  const { busy, problem, run } = useWork();
  const back = () =>
    run(async () => {
      await call("DELETE", api("me/visit"));
      location.reload(); // (everything here was drawn for the admin)
    });
  return (
    <section className="starter visiting" id="visiting" aria-label={t("You’re here as the admin")}>
      <div>
        <b>{t("You’re here as the admin")}</b>
        <p className="small">
          {was
            ? t("What you change now stands in the history as done by the site’s admin.")
            : t("The others don’t see you. Your changes are shown in the history.")}
        </p>
        <Wrong text={problem} />
      </div>
      {was ? (
        <button type="button" className="btn" id="visitOver" disabled={busy} onClick={back}>
          {t("Go on as {name}", { name: was })}
        </button>
      ) : (
        <a className="btn" href={`/#join/${HERE.id}`}>
          {t("Join the trip")}
        </a>
      )}
    </section>
  );
}
