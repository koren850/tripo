// Blocks shared by a place's page and a stay's page: the address, and edit / history / delete.
import { useState } from "react";
import { TRIP } from "../../lib/trip";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import { type Place } from "../../lib/places";
import { field, useT, locale } from "../../i18n";
import { Icon } from "../icons";

export function Address({ p }: { p: Place }) {
  const t = useT();
  if (!p.address) return null;
  return (
    <div className="block"><h4>{t("Address")}</h4>
      <div className="addr"><span>{p.address}</span>
        <button className="btn" id="cpAddr" style={{ height: 32, padding: "0 10px" }} aria-label={t("Copy address")}
          onClick={async () => { try { await navigator.clipboard.writeText(p.address!); useApp.getState().toast(t("Address copied")); } catch { useApp.getState().toast(p.address!); } }}><Icon n="copy" size={16} /></button>
      </div>
    </div>
  );
}
export function EditRow({ id, p, canEdit }: { id: string; p: Place; canEdit: boolean }) {
  const t = useT();
  const owner = useApp((s) => s.role === "owner");
  const [sure, setSure] = useState(false);
  const del = () => {
    const name = field(p, "name");
    db.deletePlace(id);
    useApp.setState({ view: "list", sel: null });
    useApp.getState().toast(t("Deleted {name}. Bring it back from Activity.", { name }));
  };
  return (
    <>
      <div className="row" style={{ marginTop: 16 }}>
        {canEdit && <button className="btn" id="edit" onClick={() => useApp.getState().openForm(id)}><Icon n="edit" size={16} /> {t("Edit")}</button>}
        <button className="btn" id="hist" onClick={() => useApp.getState().openHistory(id)}><Icon n="clock" size={16} /> {t("History")}</button>
        {owner && (sure
          ? <><button className="btn danger" id="delYes" onClick={del}>{t("Delete {name}?", { name: field(p, "name") })}</button><button className="btn" onClick={() => setSure(false)}>{t("Keep")}</button></>
          : <button className="btn danger" id="del" aria-label={t("Delete")} onClick={() => setSure(true)}><Icon n="trash" size={16} /></button>)}
      </div>
      {p.updatedAt && <p className="small">{p.updatedBy && !String(p.updatedBy).startsWith("u_")
        ? t("Last edited {when} by {who}", { when: new Date(p.updatedAt).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TRIP.tz }), who: String(p.updatedBy) })
        : t("Last edited {when}", { when: new Date(p.updatedAt).toLocaleString(locale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: TRIP.tz }) })}</p>}
    </>
  );
}
