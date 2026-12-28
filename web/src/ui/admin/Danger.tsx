// Settings → Archive or delete. An owner archives the trip and makes it active again, with their passkey. Only whoever runs
// the site can delete it, with their own (the host's).
import { useState } from "react";
import { HERE } from "../../data/here";
import { useApp } from "../../data/store";
import { people } from "../../data/sync";
import { tripTitle } from "../../lib/trip";
import { useT } from "../../i18n";
import { HostSignIn, hostKeys, sure, useHost } from "../people";
import { tripKeys } from "../people/api";
import { ConfirmBox, Wrong, useWork } from "../people/ui";
import { TRASH_DAYS, site } from "../home/api";
import { DeleteTrip } from "../home/DeleteTrip";

/** "Archive the trip", or "Make it active again". */
function Archive({ title }: { title: string }) {
  const t = useT();
  const { busy, problem, run } = useWork();
  const archived = useApp((s) => s.status === "archived");
  const [asking, setAsking] = useState(false); // "Archive the trip" was pressed
  const change = (to: "active" | "archived") =>
    run(
      async () => {
        await sure(tripKeys(HERE.id), () => people.setStatus(to));
        useApp.setState({ status: to });
        setAsking(false);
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
      {asking && !archived ? (
        <ConfirmBox
          yes={t("Archive the trip")}
          busy={busy}
          from="archiveBtn"
          onYes={() => change("archived")}
          onNo={() => setAsking(false)}
        >
          {t("Archive “{title}”? From then on nobody can change anything.", { title })}
        </ConfirmBox>
      ) : (
        <button
          type="button"
          className="btn"
          id="archiveBtn"
          disabled={busy}
          onClick={() => (archived ? change("active") : setAsking(true))}
        >
          {archived ? t("Make it active again") : t("Archive the trip")}
        </button>
      )}
      <Wrong text={problem} />
    </>
  );
}

/** "Delete the trip…", for the site's admin; for anyone else, whom to ask. */
function Delete({ title }: { title: string }) {
  const t = useT();
  const host = useHost();
  const [isHost, setIsHost] = useState(false); // they say so: then they sign in
  const [open, setOpen] = useState(false);
  if (host.loading) return null;
  if (host.failed || host.need) {
    const mustSay = host.need === "signin" && !isHost;
    return (
      <>
        <p className="small" id="askHost">
          {t("Only this site’s admin can delete a trip: ask them.")}{" "}
          {mustSay && (
            <button type="button" className="linkbtn" onClick={() => setIsHost(true)}>
              {t("That’s me")}
            </button>
          )}
        </p>
        {!mustSay && <HostSignIn host={host} inTrip />}
      </>
    );
  }
  return open ? (
    <DeleteTrip
      trip={{ ...HERE, name: title, mayExport: true }}
      days={TRASH_DAYS}
      onCancel={() => setOpen(false)}
      onDelete={async () => {
        await sure(hostKeys, () => site.remove(HERE.id));
        location.assign("/#trips");
      }}
    />
  ) : (
    <button type="button" className="btn danger" id="deleteBtn" onClick={() => setOpen(true)}>
      {t("Delete the trip…")}
    </button>
  );
}

/** Settings → Archive or delete. */
export function Danger() {
  const t = useT();
  const title = tripTitle();
  return (
    <>
      <Archive title={title} />
      <section className="danger-zone">
        <h3>{t("Delete")}</h3>
        <Delete title={title} />
      </section>
    </>
  );
}
