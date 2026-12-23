// The round buttons that float on the map.
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { locateTap, useLoc } from "../../lib/locate";
import { mayEdit } from "../../lib/roster";
import { Icon } from "../icons";

export function Fab() {
  const t = useT();
  const canEdit = useApp((s) => mayEdit(s.role)), viewer = useApp((s) => s.role === "viewer"), homeId = useApp((s) => s.homeId), owner = useApp((s) => s.role === "owner"), sec = useApp((s) => s.secUnseen);
  const loc = useLoc((s) => s.mode);
  return (
    <div className="fab">
      <button className={`iconbtn loc ${loc}`} id="locBtn" aria-pressed={loc !== "off"}
        aria-label={loc === "off" ? t("Show where I am now") : t("Centre on me · tap again to turn off")} onClick={locateTap}><Icon n="locate" /></button>
      <button className="iconbtn" id="homeBtn" aria-label={t("Show where I stay")} onClick={() => {
        const s = useApp.getState();
        if (homeId && s.places.has(homeId)) s.openDetail(homeId); else dispatchEvent(new Event("pt:home"));
      }}><Icon n="home" /></button>
      {!viewer && <button className="iconbtn" id="meetBtn" aria-label={t("Meet here: share a pin for everyone")} onClick={() => { useApp.setState({ meetSel: null }); useApp.getState().setView("meet"); }}><Icon n="pin" /></button>}
      <button className="iconbtn" id="tripBtn2" aria-label={t("Trip info: flights, stays, to-dos")} onClick={() => useApp.getState().setView("trip")}><Icon n="bag" /></button>
      {/* Activity: admins have it inside Admin (History tab), so they get one button, not two. */}
      {!owner && <button className="iconbtn" id="actBtn" aria-label={t("Activity: who changed what")} onClick={() => useApp.getState().setView("activity")}><Icon n="clock" /></button>}
      {owner && <button className="iconbtn" id="adminBtn" aria-label={sec ? t("Admin: {n} refused sign-ins to check", { n: String(sec) }) : t("Admin: people, devices, history, settings")}
        onClick={() => { if (sec) { useApp.setState({ actKind: "access" }); useApp.getState().openAdmin("history"); } else useApp.getState().openAdmin(); }}><Icon n="gear" />{sec > 0 && <b className="secbadge">{sec}</b>}</button>}
      {canEdit && <button className="iconbtn add" id="addBtn" aria-label={t("Add a place")} onClick={() => useApp.getState().openForm(null)}><Icon n="plus" sw={2.4} /></button>}
    </div>
  );
}
