// The page of a stay (where someone sleeps), in place of the ordinary one: DetailView.tsx shows it.
import { useApp } from "../../data/store";
import { gmapsUrl, isOthers, stayLabel, type Place } from "../../lib/places";
import { useMayEdit, namesOf, useGroup, useMyId, useRoster, useVisiting } from "../../lib/roster";
import { field, names, useT } from "../../i18n";
import { Icon } from "../icons";
import { CatDot } from "../bits";
import { Facts } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { WhatIMay } from "../people/Rights";
import { Actions } from "./Actions";
import { Comments } from "./Comments";
import { Gallery } from "./Gallery";
import { Notes } from "./Notes";
import { keepRanges } from "./Open";
import { Address, EditRow, Links, TextBlock } from "./parts";
import { Words } from "./Words";

/** A stay (where someone sleeps): no star or "done", but who stays there, dates and practical info. */
export function StayBody({ id, p }: { id: string; p: Place }) {
  const t = useT();
  const me = useMyId();
  const homeId = useApp((s) => s.homeId);
  const from = useFrom();
  const group = useGroup();
  const canEdit = useMayEdit();
  useRoster();
  const guests = namesOf(p.guests);
  const visiting = useVisiting();
  // Someone with a bed of their own knows that this one isn't theirs. (homeOf finds others' only if they have none.)
  const hasNone = useApp((s) => {
    const home = homeId ? s.places.get(homeId) : undefined;
    return !!home && isOthers(home, me);
  });
  const notMe = group && !visiting && guests.length > 0 && hasNone && isOthers(p, me);
  const label = stayLabel(p, me);
  const name = field(p, "name");
  const distance = from.phone || id !== homeId ? fromText(t, p, from) : "";
  return (
    <>
      <h2 className={`dtitle${label.length > 60 ? " long" : ""}`}>{label}</h2>
      <div className="meta what">
        <CatDot c="stay" />
        {id === homeId && !notMe && <span className="badge b-done">{t("Where you stay")}</span>}
        {distance && <span className="dotted">{distance}</span>}
      </div>
      <Actions id={id} p={p} name={name} />
      {!canEdit && <WhatIMay />}
      <Gallery key={id} id={id} p={p} name={name} canAdd={canEdit} />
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
        {notMe && (
          <p id="notMyStay">
            {t("You’re not on the list for this stay.")} {canEdit && t("Is that wrong? Add yourself with Edit.")}
          </p>
        )}
        {field(p, "hours") && <p>{keepRanges(field(p, "hours"))}</p>}
        <p>
          <a className="btn" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer">
            <Icon n="map" size={18} />
            Google Maps
          </a>
        </p>
      </div>
      <Facts p={p} />
      {field(p, "about") && (
        <div className="block">
          <Words text={field(p, "about")} />
        </div>
      )}
      {field(p, "tips") && <TextBlock title={t("Good to know")} text={field(p, "tips")} />}
      <Address p={p} />
      <Links p={p} />
      <Notes key={`notes ${id}`} id={id} p={p} />
      <Comments key={`comments ${id}`} id={id} />
      {group && (
        <p className="small" id="whoSeesStay">
          {t("Only people on this trip can see this, and the person who runs this website.")}
        </p>
      )}
      <EditRow key={`edit ${id}`} id={id} p={p} />
    </>
  );
}
