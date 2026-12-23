import { useApp } from "../../data/store";
import { dirUrl, gmapsUrl, hasPos, stayLabel, walk, walkTxt, type Place } from "../../lib/places";
import { namesOf, useMyId, useRoster } from "../../lib/roster";
import { field, names, useT } from "../../i18n";
import { Icon } from "../icons";
import { CatDot, Photo } from "../bits";
import { Facts } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { Address, EditRow } from "./parts";

/** A stay (where someone sleeps): no wishlist or "done", but who stays there, dates and practical info. */
export function StayBody({ id, p, canEdit }: { id: string; p: Place; canEdit: boolean }) {
  const t = useT();
  const me = useMyId(), homeId = useApp((s) => s.homeId), from = useFrom();
  useRoster();
  const guests = namesOf(p.guests);
  const w = from.phone || id !== homeId ? walkTxt(walk(p)) : "";
  return (
    <>
      <Photo p={p} cls="hero" />
      <h2 className="dtitle">{stayLabel(p, me)}</h2>
      <div className="meta"><CatDot c="stay" />{id === homeId && <span className="badge b-done">{t("Where you stay")}</span>}{w && <span>{fromText(t, w, from)}</span>}</div>
      <div className="staybox">
        {field(p, "name") !== stayLabel(p, me) && <p><b>{field(p, "name")}</b></p>}
        <p>{guests.length ? t("Staying here: {names}", { names: names(guests) }) : t("No one is linked to this stay yet.")}</p>
        {p.hours && <p>{field(p, "hours")}</p>}
      </div>
      <Facts p={p} />
      <div className="actions">
        {hasPos(p) && <a className="act primary" href={dirUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="nav" />{t("Directions")}</a>}
        <a className="act" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer"><Icon n="map" />Google Maps</a>
      </div>
      {p.about && <div className="block"><p>{field(p, "about")}</p></div>}
      {p.tips && <div className="block"><h4>{t("Good to know")}</h4><p>{field(p, "tips")}</p></div>}
      <Address p={p} />
      {p.notes && <div className="block"><h4>{t("Our notes")}</h4><p>{field(p, "notes")}</p></div>}
      <EditRow id={id} p={p} canEdit={canEdit} />
    </>
  );
}
