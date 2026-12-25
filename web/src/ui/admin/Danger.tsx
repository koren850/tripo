// Settings → Archive or delete. Only whoever runs the site can do it, with their own passkey (the host's).
import { useState } from "react";
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { tripTitle } from "../../lib/trip";
import { useT } from "../../i18n";
import { HostSignIn, hostKeys, sure, useHost } from "../people";
import { Wrong, useWork } from "../people/ui";
import { TRASH_DAYS, site } from "../home/api";
import { DeleteTrip } from "../home/DeleteTrip";

/** Settings → Archive or delete. */
export function Danger() {
  const t = useT();
  const host = useHost();
  const { busy, problem, run } = useWork();
  const archived = useApp((s) => s.status === "archived");
  const [del, setDel] = useState(false);
  const title = tripTitle();
  if (host.loading || host.failed || host.need)
    return (
      <>
        <p>
          {t(
            "Only the host, whoever runs this site, can archive or delete a trip. If that’s you, sign in as the host here.",
          )}
        </p>
        <HostSignIn host={host} onIn={host.reload} />
      </>
    );
  const status = (to: "active" | "archived") =>
    run(
      async () => {
        await site.setStatus(HERE.id, to);
        useApp.setState({ status: to });
        return true;
      },
      to === "archived" ? t("“{title}” is archived", { title }) : t("“{title}” is active again", { title }),
    );
  return (
    <>
      <h3>{t("Archive")}</h3>
      <p className="small">
        {archived
          ? t("This trip is archived: everyone can look at it, and nobody can change anything.")
          : t(
              "For a trip that is over. Everyone can still look at it, and nobody can change anything. You can undo it.",
            )}
      </p>
      <button
        type="button"
        className="btn"
        id="archiveBtn"
        disabled={busy}
        onClick={() => status(archived ? "active" : "archived")}
      >
        {archived ? t("Make it active again") : t("Archive the trip")}
      </button>
      <Wrong text={problem} />
      <section className="danger-zone">
        <h3>{t("Delete")}</h3>
        {del ? (
          <DeleteTrip
            trip={{ ...HERE, name: title, mayExport: true }}
            days={TRASH_DAYS}
            onCancel={() => setDel(false)}
            onDelete={async () => {
              await sure(hostKeys, () => site.remove(HERE.id));
              location.assign("/#trips");
            }}
          />
        ) : (
          <button type="button" className="btn danger" id="deleteBtn" onClick={() => setDel(true)}>
            {t("Delete the trip…")}
          </button>
        )}
      </section>
    </>
  );
}
