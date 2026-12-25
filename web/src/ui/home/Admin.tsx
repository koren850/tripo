// The host's own pages, #host, called "Admin" on screen. Four parts, each with an address of its own: the overview, the
// trips (and a page for each: #host/trip/<id>), the log, and who has access. They are in admin/; this file is their frame.
// The button to it stands at the top of the home page (Page in Home.tsx).
import { tk, useT } from "../../i18n";
import type { Host } from "../people";
import { AccessPart } from "./admin/Access";
import { useOverview } from "./admin/api";
import { LogPart } from "./admin/Log";
import { OverviewPart } from "./admin/Overview";
import type { AdminProps } from "./admin/props";
import { TripPart } from "./admin/Trip";
import { TripsPart } from "./admin/Trips";
import { Step } from "./Step";

/** The parts by their name in the address. */
const PARTS: Record<string, string> = {
  "": tk("Overview"),
  trips: tk("Trips"),
  log: tk("Log"),
  access: tk("Access"),
};

/** part, trip: what the address says after "host/". listed: whether the list of trips is there. */
export function Admin({
  part,
  trip: id,
  host,
  listed,
  go,
  onBack,
  ...props
}: Omit<AdminProps, "overview" | "numbersOf"> & {
  part: string;
  trip: string;
  host: Host;
  listed: boolean;
  go: (hash: string) => void;
  onBack: () => void;
}) {
  const t = useT();
  const { trips } = props;
  // Asked again when a trip was made, archived, deleted or brought back.
  const overview = useOverview(trips.map((trip) => `${trip.id} ${trip.status}`).join());
  const numbersOf = (trip: string) => overview.answer?.trips[trip];
  // What only the numbers know of trips the admin isn't in: their city, dates and look.
  const all = trips.map((trip) => {
    const { city, start, end, color, preset, local } = numbersOf(trip.id) ?? {};
    return trip.elsewhere ? { city, start, end, color, preset, local, ...trip } : trip;
  });
  const each = { ...props, trips: all, overview, numbersOf };
  if (part === "trip") {
    const trip = all.find((one) => one.id === id);
    const toList = () => go("host/trips");
    if (trip) return <TripPart key={id} {...each} trip={trip} go={go} onBack={toList} />;
    if (!listed) return props.problem || <p className="status">{t("Loading…")}</p>;
    return (
      <Step title={t("There is no such trip")} onBack={toList}>
        <p>{t("It may have been erased.")}</p>
      </Step>
    );
  }
  const at = part in PARTS ? part : "";
  return (
    <Step title={t("Admin")} onBack={onBack}>
      <nav className="adminnav" aria-label={t("Admin")}>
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
        {at === "access" && <AccessPart host={host} />}
      </div>
    </Step>
  );
}
