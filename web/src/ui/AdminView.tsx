// Settings (the trip's owner only): a list of rows, each with what is set now, and a screen behind each (ui/admin/). The
// server checks the owner role on every one of these actions.
import { lazy, Suspense, useEffect, useRef, type ReactNode } from "react";
import { useApp, type AdminTab } from "../data/store";
import { HERE } from "../data/here";
import { rawTripConfig } from "../data/sync";
import { CATS } from "../lib/places";
import type { TripCfg } from "../lib/trip";
import { planAreas } from "../map/offline";
import { useSize } from "../map/savedMapState";
import { locale, t as tt, tk, tn, useT } from "../i18n";
import { BackBtn } from "./detail/BackBtn";
import PeopleBody from "./PeopleView";
import ActivityBody from "./ActivityView";
import CategoryEditor from "./CategoryEditor";
import { About } from "./home/About";
import { dates } from "./home/when";
import { closePage } from "./add/page";
import { AreaSettings } from "./admin/Area";
import { Danger, useIsHost } from "./admin/Danger";
import { Devices } from "./admin/Devices";
import { ExportScreen, ImportTrip, SettingsAsText } from "./admin/Files";
import { Languages } from "./admin/Languages";
import { apart, count, download } from "./admin/numbers";
import { StatsBody } from "./admin/Stats";
import { Basics, Cover, MapStyle } from "./admin/Trip";

const ImportPlaces = lazy(() => import("./add/Import"));

type Screen = Exclude<AdminTab, "menu">;
const TITLES: Record<Screen, string> = {
  trip: tk("Name and dates"),
  cover: tk("Colour and address"),
  area: tk("Map area and offline map"),
  look: tk("Map style and distances"),
  cats: tk("Categories and filters"),
  langs: tk("Languages"),
  people: tk("People"),
  online: tk("Devices"),
  history: tk("History"),
  stats: tk("Stats and storage"),
  export: tk("Export"),
  places: tk("Import places"),
  import: tk("Import a trip"),
  raw: tk("Advanced: edit as JSON"),
  danger: tk("Archive or delete"),
  about: tk("About and licences"),
};
// Line drawings (fixed markup, never data).
const ICONS: Record<Screen, string> = {
  trip: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  cover:
    '<path d="M12 3a9 9 0 1 0 0 18c1.6 0 2-1 1.6-2.2-.5-1.5.4-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10z"/><path d="M7.5 12h.01M10 7.8h.01M15 8h.01"/>',
  area: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>',
  look: '<path d="M3 20l6-10 4 6 3-4 5 8zM17 4v4M15 6h4"/>',
  cats: '<path d="M4 6h16M7 12h10M10 18h4"/>',
  langs: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  people:
    '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3 2.7 3 5.5"/>',
  online: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  stats: '<path d="M5 20V11M12 20V4M19 20v-6"/>',
  export: '<path d="M12 15V3M8 7l4-4 4 4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  places:
    '<path d="M12 21s-7-6.1-7-11.5A7 7 0 0 1 19 9.5C19 14.9 12 21 12 21z"/><path d="M12 6v6M9.5 9.7L12 12.2l2.5-2.5"/>',
  import: '<path d="M12 3v12M8 11l4 4 4-4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  raw: '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6"/>',
  danger: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>',
  about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};

/** The heading of the settings. */
export function AdminHead() {
  const t = useT();
  const tab = useApp((s) => s.adminTab);
  const from = useApp((s) => s.cameBy);
  /** The screen that Back leads to. */
  const before = () => {
    if (tab === "menu" || from === "list") return t("Places");
    return from === "trip" ? t("Trip info") : t("Settings");
  };
  return (
    <>
      <BackBtn label={before()} />
      <h2 id="adminTitle" tabIndex={-1}>
        {tab === "menu" ? t("Settings") : t(TITLES[tab])}
      </h2>
    </>
  );
}

/** The map area and its offline part, in a few words. bytes: about how big that part is, when it is known. */
function areaText(hasBounds: boolean, bytes?: number) {
  if (!hasBounds) return tt("Not set: the whole world");
  return bytes === undefined ? tt("Set") : tt("About {size} offline", { size: download(bytes) });
}
/** How distances are shown. */
function travelText(travel: TripCfg["travel"]) {
  if (travel === "drive") return tt("Driving");
  return travel === "hike" ? tt("Hiking") : tt("Walking");
}

/** What is set now, in a few words. */
function useNow(): Partial<Record<Screen, string>> {
  const trip = useApp((s) => s.trip);
  const langs = useApp((s) => s.langs);
  const roster = useApp((s) => s.roster);
  const places = useApp((s) => s.places);
  const raw = rawTripConfig();
  const [area] = planAreas(places.values(), trip);
  const size = useSize(area);
  const cats = Object.keys(CATS).filter((c) => c !== "stay").length;
  return {
    trip: [trip.title, dates(trip, locale())].filter(Boolean).map(apart).join(" · "),
    cover: apart(`/${HERE.slug}/`),
    area: areaText(!!raw.bounds, size ?? undefined),
    look: [
      trip.mapStyle === "topo" ? tt("Outdoors") : tt("Streets"),
      travelText(trip.travel),
      trip.units === "mi" ? tt("Miles") : tt("Kilometres"),
    ].join(" · "),
    cats: tn(cats, "{n} category", "{n} categories"),
    langs: langs.map((l) => apart(l.name)).join(", "),
    people: tn(roster.length, "{n} person", "{n} people"),
    export: tt("The whole trip, or its places for another app"),
    places: tt("GeoJSON, KML, KMZ, GPX or CSV"),
    danger: tt("Only this site’s admin can do this"),
    import: places.size ? tt("Fills a trip that has no places") : tt("Fill this trip from an exported file"),
  };
}
/** The list of settings. */
function Rows() {
  const t = useT();
  const now = useNow();
  const archived = useApp((s) => s.status === "archived");
  const isHost = useIsHost();
  const unseen = useApp((s) => s.secUnseen); // refused sign-ins, in the history
  const open = (screen: Screen) => useApp.setState({ adminTab: screen, cameBy: "menu" });
  const group = (title: string, rows: Screen[]) => (
    <section className="rows">
      <h3>{title}</h3>
      <ul>
        {rows.map((screen) => (
          <li key={screen}>
            <button
              type="button"
              id={`at-${screen}`}
              className={screen === "danger" ? "bad" : undefined}
              onClick={() => open(screen)}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: ICONS[screen] }}
              />
              <span>
                <b>{t(TITLES[screen])}</b>
                {now[screen] && <small>{now[screen]}</small>}
              </span>
              {screen === "history" && unseen > 0 && (
                <em className="secbadge">
                  {count(unseen)}
                  <span className="vh"> {t("refused sign-ins")}</span>
                </em>
              )}
              <i aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
  return (
    <>
      {archived && (
        <p className="note" role="status">
          {isHost
            ? t("This trip is archived, so nothing can be changed. Make it active again under “Archive or delete”.")
            : t("This trip is archived, so nothing can be changed. This site’s admin can make it active again.")}
        </p>
      )}
      {group(t("The trip"), ["trip", "cover", "area", "look", "cats", "langs"])}
      {group(t("Who is on it"), ["people", "online"])}
      {group(t("What it holds"), ["history", "places", "export"])}
      {group(t("More"), isHost ? ["danger", "about"] : ["about"])}
      {!isHost && (
        <p className="small" id="askHost">
          {t("Archive or delete this trip? Only this site’s admin can: ask them.")}{" "}
          <button type="button" className="linkbtn" id="at-danger" onClick={() => open("danger")}>
            {t("That’s me")}
          </button>
        </p>
      )}
      {group(t("Advanced"), ["stats", "raw", "import"])}
      <p>
        <a className="btn" href="/#trips">
          {t("All your trips")}
        </a>
      </p>
    </>
  );
}

const SCREENS: Record<Screen, () => ReactNode> = {
  trip: () => <Basics />,
  cover: () => <Cover />,
  area: () => <AreaSettings />,
  look: () => <MapStyle />,
  cats: () => <CategoryEditor />,
  langs: () => <Languages />,
  people: () => <PeopleBody />,
  online: () => <Devices />,
  history: () => <ActivityBody />,
  stats: () => <StatsBody />,
  export: () => <ExportScreen />,
  places: () => (
    <Suspense fallback={<div className="status">{tt("Loading…")}</div>}>
      <ImportPlaces />
    </Suspense>
  ),
  import: () => <ImportTrip />,
  raw: () => <SettingsAsText />,
  danger: () => <Danger />,
  about: () => <About />,
};

/** The list of settings, or the one that is open. */
export default function AdminBody() {
  const t = useT();
  const role = useApp((s) => s.role);
  const tab = useApp((s) => s.adminTab);
  const loaded = useApp((s) => s.loaded);
  const last = useRef(tab);
  useEffect(() => closePage, []);
  // What was pressed is gone with its screen: the focus goes to the new one's title, and on the way back to its row.
  useEffect(() => {
    const was = last.current;
    last.current = tab;
    if (was !== tab)
      document.getElementById(tab === "menu" ? `at-${was}` : "adminTitle")?.focus({ preventScroll: tab !== "menu" });
  }, [tab]);
  if (role !== "owner") return <div className="status">{t("Only the trip owner can open this.")}</div>;
  // The forms start from the settings as they are: not before those are here.
  if (!loaded) return <div className="status">{t("Loading…")}</div>;
  return (
    // a-area, a-cats…: the styles of one screen (styles/admin.css)
    <div className={`admin${tab === "menu" ? "" : ` a-${tab}`}`}>{tab === "menu" ? <Rows /> : SCREENS[tab]()}</div>
  );
}
