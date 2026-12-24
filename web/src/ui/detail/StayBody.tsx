import { useApp } from "../../data/store";
import { gmapsUrl, stayLabel, type Place } from "../../lib/places";
import { mayEdit, namesOf, useGroup, useMyId, useRoster } from "../../lib/roster";
import { field, names, useT } from "../../i18n";
import { Icon } from "../icons";
import { CatDot, Gallery } from "../bits";
import { Facts } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { Actions } from "./Actions";
import { Address, EditRow } from "./parts";

/** A stay (where someone sleeps): no wishlist or "done", but who stays there, dates and practical info. */
export function StayBody({ id, p }: { id: string; p: Place }) {
  const t = useT();
  const me = useMyId();
  const homeId = useApp((s) => s.homeId);
  const from = useFrom();
  const group = useGroup();
  const canEdit = useApp((s) => mayEdit(s.role));
  useRoster();
  const guests = namesOf(p.guests);
  const label = stayLabel(p, me);
  const name = field(p, "name");
  const w = from.phone || id !== homeId ? fromText(t, p, from) : "";
  return (
    <>
      <h2 className={`dtitle${label.length > 60 ? " long" : ""}`}>{label}</h2>
      <div className="meta what">
        <CatDot c="stay" />
        {id === homeId && <span className="badge b-done">{t("Where you stay")}</span>}
        {w && <span className="dotted">{w}</span>}
      </div>
      <Actions id={id} p={p} name={name} />
      <Gallery key={id} p={p} name={name} onAdd={canEdit ? () => useApp.getState().openForm(id) : undefined} />
      <div className="staybox">
        {name !== label && (
          <p>
            <b>{name}</b>
          </p>
        )}
        {group && (
          <p>
            {guests.length
              ? t("Staying here: {names}", { names: names(guests) })
              : t("No one is linked to this stay yet.")}
          </p>
        )}
        {p.hours && <p>{field(p, "hours")}</p>}
        <p>
          <a className="btn" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer">
            <Icon n="map" size={18} />
            Google Maps
          </a>
        </p>
      </div>
      <Facts p={p} />
      {p.about && (
        <div className="block">
          <p>{field(p, "about")}</p>
        </div>
      )}
      {p.tips && (
        <div className="block">
          <h3>{t("Good to know")}</h3>
          <p>{field(p, "tips")}</p>
        </div>
      )}
      <Address p={p} />
      {p.notes && (
        <div className="block">
          <h3>{group ? t("Our notes") : t("My notes")}</h3>
          <p>{field(p, "notes")}</p>
        </div>
      )}
      <EditRow id={id} p={p} />
    </>
  );
}
