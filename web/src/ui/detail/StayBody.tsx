// The page of a stay (where someone sleeps), in place of the ordinary one: DetailView.tsx shows it.
import { useApp } from "../../data/store";
import { gmapsUrl, stayLabel, type Place } from "../../lib/places";
import { mayEdit, namesOf, useGroup, useMyId, useRoster } from "../../lib/roster";
import { field, names, useT } from "../../i18n";
import { Icon } from "../icons";
import { CatDot } from "../bits";
import { Facts } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { Actions } from "./Actions";
import { Gallery } from "./Gallery";
import { keepRanges } from "./Open";
import { Address, EditRow, TextBlock } from "./parts";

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
  const distance = from.phone || id !== homeId ? fromText(t, p, from) : "";
  return (
    <>
      <h2 className={`dtitle${label.length > 60 ? " long" : ""}`}>{label}</h2>
      <div className="meta what">
        <CatDot c="stay" />
        {id === homeId && <span className="badge b-done">{t("Where you stay")}</span>}
        {distance && <span className="dotted">{distance}</span>}
      </div>
      <Actions id={id} p={p} name={name} />
      <Gallery key={id} p={p} name={name} onAdd={canEdit ? () => useApp.getState().openForm(id) : undefined} />
      <div className="staybox">
        {name !== label && (
          <p>
            <b>
              <bdi>{name}</bdi>
            </b>
          </p>
        )}
        {group && (
          <p>
            {guests.length
              ? t("Staying here: {names}", { names: names(guests) })
              : t("No one is linked to this stay yet.")}
          </p>
        )}
        {p.hours && <p>{keepRanges(field(p, "hours"))}</p>}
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
      {p.tips && <TextBlock title={t("Good to know")} text={field(p, "tips")} />}
      <Address p={p} />
      {p.notes && <TextBlock title={group ? t("Our notes") : t("My notes")} text={field(p, "notes")} />}
      <EditRow id={id} p={p} />
    </>
  );
}
