// The host's own pages, #host, called "Admin" on screen. Four parts, each with an address of its own: the overview, the
// trips (and a page for each: #host/trip/<id>), the log, and who has access. They are in admin/; this file is their frame.
// The button to it stands at the top of the home page (Page in Home.tsx).
import { useEffect, useRef } from "react";
import { tk, useT } from "../../i18n";
import type { Host } from "../people";
import { AccessPart } from "./admin/Access";
import { useOverview } from "./admin/api";
import { LogPart } from "./admin/Log";
import { OverviewPart } from "./admin/Overview";
import { isKnown } from "./admin/numbers";
import type { AdminProps } from "./admin/props";
import { TripPart } from "./admin/Trip";
import { TripsPart } from "./admin/Trips";
import { lookOf } from "./api";
import { SiteAssistant } from "./SiteAssistant";
import { Step } from "./Step";

/** The parts by their name in the address. */
const PARTS: Record<string, string> = {
  "": tk("Overview"),
  trips: tk("Trips"),
  log: tk("Log"),
  access: tk("Access"),
};

/** part, trip: what the address says after "host/". */
export function Admin({
  part,
  trip: id,
  host,
  go,
  onBack,
  ...props
}: Omit<AdminProps, "overview" | "numbersOf"> & {
  part: string;
  trip: string;
  host: Host;
  go: (hash: string) => void;
  onBack: () => void;
}) {
  const t = useT();
  const { trips, listed } = props;
  // Asked again when a trip was made, archived, deleted or brought back.
  const overview = useOverview(trips.map((trip) => `${trip.id} ${trip.status}`).join());
  const numbersOf = (trip: string) => overview.answer?.trips[trip];
  // Trips the admin isn't in: how they look now, which the list may have from before.
  const all = trips.map((trip) => {
    const numbers = numbersOf(trip.id);
    return trip.elsewhere && isKnown(numbers) ? { ...trip, ...lookOf(numbers) } : trip;
  });
  const each = { ...props, trips: all, overview, numbersOf };
  const cameFrom = useRef(false); // from another of these pages to a trip's: Back goes there
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    if (part !== "trip") cameFrom.current = true;
    nav.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [part]);
  if (part === "trip") {
    const trip = all.find((one) => one.id === id);
    const toList = () => (cameFrom.current ? history.back() : go("host/trips"));
    if (trip) return <TripPart key={id} {...each} trip={trip} go={go} onBack={toList} />;
    if (!listed)
      return (
        <Step title={t("Admin")} onBack={toList}>
          {props.problem || <p className="allwell">{t("Loading…")}</p>}
        </Step>
      );
    return (
      <Step title={t("There is no such trip")} onBack={toList}>
        <p>{t("It may have been erased.")}</p>
      </Step>
    );
  }
  const at = part in PARTS ? part : "";
  return (
    <Step title={t("Admin")} onBack={onBack}>
      <nav ref={nav} className="adminnav" aria-label={t("Admin")}>
        {Object.entries(PARTS).map(([name, title]) => (
          <a key={name} href={name ? `/#host/${name}` : "/#host"} aria-current={name === at ? "page" : undefined}>
            {t(title)}
          </a>
        ))}
      </nav>
      <div className="adminbody" key={at}>
        {at === "" && <OverviewPart {...each} host={host} />}
        {at === "trips" && <TripsPart {...each} />}
        {at === "log" && <LogPart {...each} />}
        {at === "access" && (
          <div className="adminparts">
            <SiteAssistant changed={host.reload} />
            <AccessPart host={host} />
          </div>
        )}
      </div>
    </Step>
  );
}
