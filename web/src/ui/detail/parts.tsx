// Blocks shared by a place's page and a stay's page: a text under a heading, the address, and history / delete.
import { useState, type ReactNode } from "react";
import { TRIP } from "../../lib/trip";
import { useApp } from "../../data/store";
import { byAssistant, gmapsUrl, linksOf, type Place } from "../../lib/places";
import { isVisitor, nameOf, useGroup, useMayDelete, useMayEdit } from "../../lib/roster";
import { field, useT, locale } from "../../i18n";
import { useBackStep } from "../../lib/nav";
import { useFocusBack } from "../add/useFocusBack";
import { Icon, named } from "../icons";
import { removePlace } from "./remove";
import { Words } from "./Words";

/** A text under a heading, and what else belongs to it. */
export const TextBlock = ({ title, text, children }: { title: string; text: string; children?: ReactNode }) => (
  <div className="block">
    <h3>{title}</h3>
    <Words text={text} />
    {children}
  </div>
);

/** The place in Google Maps: for its reviews, so it stands with the rating or the address. */
export function ReviewsLink({ p }: { p: Place }) {
  const t = useT();
  return (
    <a className="reviews" id="gmaps" href={gmapsUrl(p)} target="_blank" rel="noopener noreferrer">
      {t("Reviews on Google Maps")} ↗
    </a>
  );
}

/** The address. children: what else belongs to it, also without one. */
export function Address({ p, children }: { p: Place; children?: ReactNode }) {
  const t = useT();
  if (!p.address) return children ? <div className="block">{children}</div> : null;
  return (
    <div className="block">
      <h3>{t("Address")}</h3>
      <div className="addr">
        <span>{p.address}</span>
        <button
          className="btn"
          id="cpAddr"
          {...named(t("Copy address"))}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(p.address!);
              useApp.getState().toast(t("Address copied"));
            } catch {
              useApp.getState().toast(p.address!);
            }
          }}
        >
          <Icon n="copy" size={16} />
        </button>
      </div>
      {children}
    </div>
  );
}
/** The place's links, each opening in a new tab. */
export function Links({ p }: { p: Place }) {
  const t = useT();
  const links = linksOf(p);
  if (!links.length) return null;
  return (
    <div className="block">
      <h3>{t("Links")}</h3>
      <div className="reels">
        {links.map((link, i) => (
          <a key={i} href={link.url} target="_blank" rel="noopener noreferrer">
            <bdi>{link.title}</bdi> ↗
          </a>
        ))}
      </div>
    </div>
  );
}

/** History and delete, at the end of the page. (Edit is in its heading.) */
export function EditRow({ id, p }: { id: string; p: Place }) {
  const t = useT();
  const mayDelete = useMayDelete(p);
  const canEdit = useMayEdit();
  const group = useGroup();
  const addedBy = group && !byAssistant(p) ? nameOf(p.by) : ""; // (someone who is on the trip still)
  const name = field(p, "name");
  const [sure, setSure] = useState(false);
  const asker = useFocusBack(sure);
  useBackStep(sure, () => setSure(false)); // (Escape, too, closes only the question)
  return (
    <>
      <div className="row lastrow">
        <button className="btn" id="hist" onClick={() => useApp.getState().openHistory(id)}>
          <Icon n="clock" size={16} /> {t("History")}
        </button>
        {mayDelete &&
          (sure ? (
            <>
              <button className="btn danger" id="delYes" autoFocus onClick={() => removePlace(id, name)}>
                {t("Delete {name}?", { name })}
              </button>
              <button className="btn" onClick={() => setSure(false)}>
                {t("Keep")}
              </button>
            </>
          ) : (
            <button className="btn danger" id="del" ref={asker} onClick={() => setSure(true)}>
              <Icon n="trash" size={16} /> {t("Delete")}
            </button>
          ))}
      </div>
      {canEdit && !mayDelete && (
        <p className="small" id="noDelete">
          {t("Only an owner, or who added it, can delete this place.")}
        </p>
      )}
      {addedBy && (
        <p className="small" id="addedBy">
          {t("Added by {name}", { name: addedBy })}
        </p>
      )}
      {p.updatedAt && <LastEdit at={p.updatedAt} by={p.updatedBy} />}
    </>
  );
}

/** When the place was last changed, and by whom, if that is a name and not a person's id. */
function LastEdit({ at, by }: { at: NonNullable<Place["updatedAt"]>; by: Place["updatedBy"] }) {
  const t = useT();
  const when = new Date(at).toLocaleString(locale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: TRIP.tz,
  });
  return (
    <p className="small">
      {by && !String(by).startsWith("u_")
        ? t("Last edited {when} by {who}", { when, who: isVisitor(by) ? t("The site’s admin") : String(by) })
        : t("Last edited {when}", { when })}
    </p>
  );
}
