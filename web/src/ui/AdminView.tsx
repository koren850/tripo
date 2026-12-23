// Settings (the trip's owner only): a list of rows, each with what is set now, and a screen behind each (ui/admin/). The
// server checks the owner role on every one of these actions.
import { useEffect, useRef, type ReactNode } from "react";
import { useApp, type AdminTab } from "../data/store";
import { HERE } from "../data/here";
import { rawTripConfig } from "../data/sync";
import { CATS } from "../lib/places";
import { planAreas } from "../map/offline";
import { locale, t as tt, tk, tn, useT } from "../i18n";
import { BackBtn } from "./views";
import PeopleBody from "./PeopleView";
import ActivityBody from "./ActivityView";
import CategoryEditor from "./CategoryEditor";
import { About } from "./home/About";
import { mb } from "./home/Move";
import { dates } from "./home/when";
import { AreaSettings } from "./admin/Area";
import { Danger } from "./admin/Danger";
import { Devices } from "./admin/Devices";
import { Export, Import, Raw } from "./admin/Files";
import { Languages } from "./admin/Languages";
import { StatsBody } from "./admin/Stats";
import { Dialog } from "./people/sure";
import { AssistantRights, Basics, Cover, Look } from "./admin/Trip";

type Screen = Exclude<AdminTab, "menu">;
const TITLES: Record<Screen, string> = {
  trip: tk("Name and dates"), cover: tk("Colour and address"), area: tk("Map area and offline map"), look: tk("Map style and distances"), cats: tk("Categories and filters"), langs: tk("Languages"),
  people: tk("People"), online: tk("Devices"), assist: tk("What assistants may do"),
  history: tk("History"), stats: tk("Numbers and storage"), export: tk("Export"), import: tk("Bring in a trip"), raw: tk("All settings as text"),
  danger: tk("Archive or delete"), about: tk("About and licences"),
};
// Line drawings (fixed markup, never data).
const ICONS: Record<Screen, string> = {
  trip: '<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M8 3v4M16 3v4M3.5 10h17"/>', cover: '<path d="M12 3a9 9 0 1 0 0 18c1.6 0 2-1 1.6-2.2-.5-1.5.4-2.8 2-2.8H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10z"/><path d="M7.5 12h.01M10 7.8h.01M15 8h.01"/>',
  area: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14"/>', look: '<path d="M3 20l6-10 4 6 3-4 5 8zM17 4v4M15 6h4"/>', cats: '<path d="M4 6h16M7 12h10M10 18h4"/>', langs: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  people: '<circle cx="9" cy="8" r="3.5"/><path d="M3 20c0-4 2.5-6 6-6s6 2 6 6M16 5a3.5 3.5 0 0 1 0 6.5M18 14.5c2 .8 3 2.7 3 5.5"/>', online: '<rect x="7" y="3" width="10" height="18" rx="2.5"/><path d="M11 18h2"/>', assist: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM18.5 16v4M16.5 18h4"/>',
  history: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', stats: '<path d="M5 20V11M12 20V4M19 20v-6"/>', export: '<path d="M12 15V3M8 7l4-4 4 4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>', import: '<path d="M12 3v12M8 11l4 4 4-4M4 14v5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/>',
  raw: '<path d="M8 6l-5 6 5 6M16 6l5 6-5 6"/>', danger: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/>', about: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
};

export function AdminHead() {
  const t = useT(), tab = useApp((s) => s.adminTab);
  return <><BackBtn label={tab === "menu" ? t("Places") : t("Settings")} /><h2 id="adminTitle" tabIndex={-1} style={{ textAlign: "end" }}>{tab === "menu" ? t("Settings") : t(TITLES[tab])}</h2></>;
}

/** What is set now, in a few words. */
function useNow(): Partial<Record<Screen, string>> {
  const trip = useApp((s) => s.trip), langs = useApp((s) => s.langs), roster = useApp((s) => s.roster), places = useApp((s) => s.places), raw = rawTripConfig();
  const [area] = planAreas(places.values(), trip), may = (raw.assistant || {}) as { delete?: boolean; settings?: boolean }, cats = Object.keys(CATS).filter((c) => c !== "stay").length;
  return {
    trip: [trip.title, dates(trip, locale())].filter(Boolean).join(" · "), cover: `/${HERE.slug}/`,
    area: !raw.bounds ? tt("Not set: the whole world") : area ? tt("About {size} MB offline", { size: mb(area.estBytes) }) : tt("Set"),
    look: [trip.mapStyle === "topo" ? tt("Outdoors") : tt("Streets"), trip.travel === "drive" ? tt("Driving") : trip.travel === "hike" ? tt("Hiking") : tt("Walking"), trip.units === "mi" ? tt("Miles") : tt("Kilometres")].join(" · "),
    cats: tn(cats, "{n} category", "{n} categories"), langs: langs.map((l) => l.name).join(", "), people: tn(roster.length, "{n} person", "{n} people"),
    assist: may.delete && may.settings ? tt("Also delete, and change settings") : may.delete ? tt("Also delete places") : may.settings ? tt("Also change settings") : tt("Add and change places"),
    export: tt("The whole trip, or its places for another app"), import: places.size ? tt("Fills a trip that has no places") : tt("Fill this trip from an exported file"),
  };
}
function Rows() {
  const t = useT(), now = useNow(), archived = useApp((s) => s.status === "archived"), sec = useApp((s) => s.secUnseen);
  const group = (title: string, rows: Screen[]) => (
    <section className="rows"><h3>{title}</h3><ul>{rows.map((k) => (
      <li key={k}><button type="button" id={`at-${k}`} className={k === "danger" ? "bad" : undefined} onClick={() => useApp.setState({ adminTab: k })}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[k] }} />
        <span><b>{t(TITLES[k])}</b>{now[k] && <small>{now[k]}</small>}</span>{k === "history" && sec > 0 && <em>{sec}</em>}<i aria-hidden="true" /></button></li>
    ))}</ul></section>
  );
  return (
    <>
      {archived && <p className="note" role="status">{t("This trip is archived, so nothing can be changed. Make it active again under “Archive or delete”.")}</p>}
      {group(t("The trip"), ["trip", "cover", "area", "look", "cats", "langs"])}
      {group(t("Who is on it"), ["people", "online", "assist"])}
      {group(t("What it holds"), ["history", "stats", "export", "import", "raw"])}
      {group(t("More"), ["danger", "about"])}
      <p><a className="btn" href="/#trips">{t("All your trips")}</a></p>
    </>
  );
}

const SCREENS: Record<Screen, () => ReactNode> = {
  trip: () => <Basics />, cover: () => <Cover />, area: () => <AreaSettings />, look: () => <Look />, cats: () => <CategoryEditor />, langs: () => <Languages />,
  people: () => <PeopleBody />, online: () => <Devices />, assist: () => <AssistantRights />, history: () => <ActivityBody />, stats: () => <StatsBody />,
  export: () => <Export />, import: () => <Import />, raw: () => <Raw />, danger: () => <Danger />, about: () => <About />,
};
/** Some of these forms take many minutes to fill in: one stray press must not empty them. */
function Leaving() {
  const t = useT(), go = useApp((s) => s.leaving), stay = () => useApp.setState({ leaving: null });
  if (!go) return null;
  return (
    <Dialog title={t("Leave without saving?")} onClose={stay}>
      <p>{t("Your changes on this screen are not saved yet.")}</p>
      <div className="row"><button type="button" className="btn primary" autoFocus onClick={stay}>{t("Stay here")}</button>
        <button type="button" className="btn danger" id="leaveUnsaved" onClick={() => { useApp.setState({ leaving: null, unsaved: false }); go(); }}>{t("Leave without saving")}</button></div>
    </Dialog>
  );
}
export default function AdminBody() {
  const t = useT(), role = useApp((s) => s.role), tab = useApp((s) => s.adminTab), loaded = useApp((s) => s.loaded), last = useRef(tab);
  // What was pressed is gone with its screen: the focus goes to the new one's title, and on the way back to its row.
  useEffect(() => {
    const was = last.current;
    last.current = tab;
    if (was !== tab) document.getElementById(tab === "menu" ? `at-${was}` : "adminTitle")?.focus({ preventScroll: tab !== "menu" });
  }, [tab]);
  if (role !== "owner") return <div className="status">{t("Only the trip owner can open this.")}</div>;
  // The forms start from the settings as they are: not before those are here.
  if (!loaded) return <div className="status">{t("Loading…")}</div>;
  return <div className={`admin${tab === "menu" ? "" : ` a-${tab}`}`}>{tab === "menu" ? <Rows /> : SCREENS[tab]()}<Leaving /></div>;
}
