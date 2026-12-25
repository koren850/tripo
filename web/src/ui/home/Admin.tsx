// The host's own page, #host, called "Admin" on screen: every trip of the site with what can be done with it, the host's
// passkeys, and what happened lately. The button to it stands at the top of the home page (Page in Home.tsx).
import type { ReactNode } from "react";
import { tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { HostSecurity, type Host } from "../people";
import { TripLine } from "./cards";
import { SiteAssistant } from "./SiteAssistant";
import { Step } from "./Step";
import type { HomeItem } from "./useTrips";

/** What the page says about a trip: its address, and whether the host is in it. */
function About({ trip }: { trip: HomeItem }) {
  const t = useT();
  const state = () => {
    if (trip.status === "archived") return t("Archived");
    if (trip.status === "unavailable") return t("Can’t be reached right now");
    return trip.elsewhere ? t("You’re not in it") : t("You’re in it");
  };
  return (
    <>
      <bdi dir="ltr">{`/${trip.slug}/`}</bdi> · {state()}
    </>
  );
}

/** trips: all but the deleted ones. deleted: how many of those there are. problem: why the list can't be shown.
 *  opening: the trip that is being opened. */
export function Admin({
  host,
  trips,
  deleted,
  problem,
  opening,
  onOpen,
  onMore,
  onBack,
}: {
  host: Host;
  trips: HomeItem[];
  deleted: number;
  problem: ReactNode;
  opening: string | null;
  onOpen: (trip: HomeItem) => void;
  onMore: (id: string) => void;
  onBack: () => void;
}) {
  const t = useT();
  return (
    <Step
      title={t("Admin")}
      lead={t("You run this site: its trips, who can manage it, and what happened.")}
      onBack={onBack}
    >
      <div className="adminparts">
        <section className="adminpart">
          <div className="parthead">
            <h2>{t("Trips")}</h2>
            <a className="btn" href="/#new">
              <Icon n="plus" size={18} sw={2.4} />
              {t("New trip")}
            </a>
          </div>
          <p className="small">
            {t("Press a trip to open it. You can manage it without being in it, and its people don’t see you there.")}
          </p>
          {problem}
          <ul className="tlines panel">
            {trips.map((trip) => (
              <TripLine
                key={trip.id}
                trip={trip}
                note={<About trip={trip} />}
                busy={opening === trip.id}
                onOpen={trip.elsewhere ? () => onOpen(trip) : undefined}
                onMore={() => onMore(trip.id)}
              />
            ))}
          </ul>
          {deleted > 0 && (
            <p className="small">
              <a href="/#trips">
                {tn(deleted, "{n} deleted trip can be brought back", "{n} deleted trips can be brought back")}
              </a>
            </p>
          )}
        </section>
        <SiteAssistant changed={host.reload} />
        <section className="adminpart">
          <h2>{t("Your access")}</h2>
          <HostSecurity host={host} />
        </section>
      </div>
    </Step>
  );
}
