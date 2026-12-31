// A place's page (a stay has its own body). First what it is, whether it is open and what to do with it; then the rest.
import { useEffect, useState } from "react";
import { isBookingInDoubt } from "../../../../lib/booking.ts";
import { Tripo } from "../Tripo";
import { useApp } from "../../data/store";
import { db } from "../../data/sync";
import {
  subName,
  forWho,
  byAssistant,
  isStay,
  niceDate,
  safeUrl,
  stayLabel,
  tagsOf,
  tripToday,
  type Place,
} from "../../lib/places";
import { isDate, longDay } from "../../lib/days";
import { useWide } from "../../lib/layout";
import { useMayEdit, useMayNote, namesOf, useGroup, useMyId, useRoster } from "../../lib/roster";
import { own } from "../../lib/own";
import { picksName } from "../../lib/picks";
import { tripTitle } from "../../lib/trip";
import { field, tk, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { CatDot } from "../bits";
import { hasTrips } from "../home/remembered";
import { AssistantBadge, Facts, VegBadge } from "../list/badges";
import { fromText, useFrom } from "../list/from";
import { needsCheck } from "../list/status";
import { listTitle } from "../list/title";
import { WhatIMay } from "../people/Rights";
import { Actions, WhoWants, WhoWas, Wish } from "./Actions";
import { BookingInDoubt } from "./BookingInDoubt";
import { BackBtn } from "./BackBtn";
import { Comments } from "./Comments";
import { Gallery, hasPhoto } from "./Gallery";
import { ClosedThatDay, PlanDay } from "./PlanDay";
import { Names } from "./Names";
import { Notes } from "./Notes";
import { HoursBlock, OpenNow } from "./Open";
import { Address, EditRow, Links, ReviewsLink, TextBlock } from "./parts";
import { RatingCrowd } from "./RatingCrowd";
import { StayBody } from "./StayBody";
import { Words } from "./Words";

/** Whether the name in the page has scrolled out of sight. */
function useTitleGone(id: string | null) {
  const [gone, setGone] = useState(false);
  useEffect(() => {
    setGone(false);
    const title = document.querySelector("#scroll .dtitle");
    if (!title) return;
    const watch = new IntersectionObserver(([entry]) => setGone(!entry.isIntersecting), {
      root: document.getElementById("scroll"),
    });
    watch.observe(title);
    return () => watch.disconnect();
  }, [id]);
  return gone;
}

/** The heading of a place's page. On a wide screen it says the name once that has scrolled away. */
export function DetailHead() {
  const t = useT();
  const q = useApp((s) => s.q);
  const cat = useApp((s) => s.cat);
  const sub = useApp((s) => s.sub);
  const day = useApp((s) => s.filters.day);
  const id = useApp((s) => s.sel);
  const place = useApp((s) => s.places.get(s.sel || ""));
  // Someone with several trips sees in which one this place is, also when a link has led here: the way back has the trip's
  // name then, like the list it leads to.
  const [several] = useState(hasTrips);
  useApp((s) => s.trip); // (its name)
  const whole = cat === "all" && !q && !day;
  const there = !!place;
  const canEdit = useMayEdit();
  const me = useMyId();
  const titleGone = useTitleGone(there ? id : null);
  const wide = useWide();
  return (
    <>
      <BackBtn label={whole && several ? tripTitle() : listTitle(t, q, cat, sub, day)} />
      {wide && titleGone && place && (
        <span className="headname" aria-hidden="true">
          <bdi>{isStay(place) ? stayLabel(place, me) : field(place, "name")}</bdi>
        </span>
      )}
      {there && canEdit && (
        <button className="btn editbtn" id="edit" onClick={() => useApp.getState().openForm(id)}>
          <Icon n="edit" size={16} /> {t("Edit")}
        </button>
      )}
    </>
  );
}

/** From a place to the day it is planned for, from its start. (The list would come back where it was left.) */
function openDay(day: string) {
  useApp.getState().openDay(day);
  setTimeout(() => {
    const list = document.getElementById("scroll");
    if (list) list.scrollTop = 0;
  });
}

/** Everything about one place. */
export function DetailBody() {
  const t = useT();
  const id = useApp((s) => s.sel)!;
  const p = useApp((s) => s.places.get(s.sel || ""));
  const assistant = useApp((s) => s.assistant);
  const canEdit = useMayEdit();
  const canNote = useMayNote();
  const group = useGroup();
  useRoster();
  // The distance line names where it starts ("5 min walk from our Airbnb", or "from you").
  const from = useFrom();
  const wide = useWide();
  if (!p)
    return (
      <div className="empty">
        <Tripo />
        {t("This place was removed.")}
      </div>
    );
  if (isStay(p)) return <StayBody id={id} p={p} />;
  const distance = fromText(t, p, from);
  const name = field(p, "name");
  const sub = subName(p.cat, p.sub); // ("" also for one that the trip no longer has)
  const suits = group ? namesOf(forWho(p)) : [];
  const day = isDate(p.day) ? p.day : "";
  const planned = [day && longDay(day), p.time].filter(Boolean).join(", ");
  const gallery = <Gallery key={id} id={id} p={p} name={name} canAdd={canEdit} />;
  // Beside the map there is room for the photo first. In the drawer of a phone what to do with the place comes before it.
  const photoFirst = wide && hasPhoto(p);
  return (
    <>
      {photoFirst && gallery}
      <h2 className={`dtitle${name.length > 60 ? " long" : ""}`}>{name}</h2>
      {field(p, "short") && <p className="dshort">{field(p, "short")}</p>}
      <div className="meta what">
        <CatDot c={p.cat} />
        {sub && <span className="dotted">{sub}</span>}
        {distance && <span className="dotted">{distance}</span>}
      </div>
      <OpenNow p={p} />
      {planned && !day && (
        <p className="planned">
          <Icon n="clock" size={16} /> {planned}
        </p>
      )}
      {day && (
        <button className="planned" id="toDay" onClick={() => openDay(day)}>
          <Icon n="calendar" size={16} /> <span>{planned}</span>
        </button>
      )}
      <ClosedThatDay p={p} />
      {p.bookRef && !p.booked && <p className="planned">{t("Booking reference: {ref}", { ref: p.bookRef })}</p>}
      <Actions id={id} p={p} name={name} />
      {canEdit && <AddAnother key={`added ${id}`} id={id} />}
      <WhoWas p={p} />
      <WhoWants id={id} />
      {!canEdit && <WhatIMay />}
      {isBookingInDoubt(p) && <BookingInDoubt id={id} p={p} canEdit={canEdit} />}
      {canEdit && !p.done && <PlanDay key={`plan ${id}`} id={id} p={p} />}
      {(needsCheck(p) || p.status === "closed") && (
        <div className="note">
          <b>{p.status === "closed" ? t("Closed") : t("Check the details before you go")}:</b>{" "}
          {field(p, "note") || t("Not everything about this place is confirmed.")}
          {canEdit && p.status === "check" && (
            <p>
              <button
                className="btn small-btn"
                id="itsRight"
                onClick={() => {
                  if (db.patchPlace(id, { status: "ok", verified: tripToday(), note: null }))
                    useApp.getState().toast(t("Marked as checked"));
                }}
              >
                <Icon n="check" size={16} /> {t("I checked: the details are right")}
              </button>
            </p>
          )}
        </div>
      )}
      {!photoFirst && gallery}
      <Address p={p} />
      {group && canEdit && (
        <div className="row under">
          <Wish id={id} p={p} cls="btn" />
        </div>
      )}
      <div className="meta tight">
        <VegBadge p={p} />
        {suits.length > 0 && (
          <span className="badge b-for">
            <Names key={id} list={suits} say={(names) => t("Good for {names}", { names })} />
          </span>
        )}
        {p.done && !canNote && (
          <span className="badge b-done">
            <Icon n="check" size={12} sw={3} /> {t("Been there")}
          </span>
        )}
        {p.must && !canEdit && (
          <span className="badge b-must">
            <Icon n="star" size={12} solid /> {picksName()}
          </span>
        )}
        <AssistantBadge p={p} />
      </div>
      <Booking id={id} p={p} canEdit={canEdit} />
      <HoursBlock p={p} />
      <Facts p={p} />
      <RatingCrowd p={p} />
      <VegLine p={p} />
      {field(p, "tips") && <TextBlock title={t("Tips")} text={field(p, "tips")} />}
      <Notes key={`notes ${id}`} id={id} p={p} />
      <Comments key={`comments ${id}`} id={id} />
      {field(p, "about") && <TextBlock title={t("About")} text={field(p, "about")} />}
      {field(p, "why") && (
        <TextBlock title={t("Why go")} text={field(p, "why")}>
          {assistant && byAssistant(p) && p.whyFrom && (
            <p className="small">{t("Found via: {src}", { src: field(p, "whyFrom") })}</p>
          )}
        </TextBlock>
      )}
      {typeof p.rating !== "number" && (
        <div className="block">
          <ReviewsLink p={p} />
        </div>
      )}
      <Links p={p} />
      <Keywords p={p} />
      <Sources p={p} />
      <EditRow key={`edit ${id}`} id={id} p={p} />
    </>
  );
}

/** Right after a place was added: on to the next one, without the way back to the list. Gone once its page was left. */
function AddAnother({ id }: { id: string }) {
  const t = useT();
  const isNew = useApp((s) => s.added === id);
  useEffect(() => () => useApp.setState((s) => (s.added === id ? { added: null } : s)), [id]);
  if (!isNew) return null;
  return (
    <button className="btn addmore" id="addMore" onClick={() => useApp.getState().openForm(null)}>
      <Icon n="plus" size={18} /> {t("Add another place")}
    </button>
  );
}

/** A place to book ahead: how, where, and whether it is done. For one that isn't, only what is known about booking it. */
function Booking({ id, p, canEdit }: { id: string; p: Place; canEdit: boolean }) {
  const t = useT();
  const bookUrl = safeUrl(p.bookUrl);
  const isAsked = p.booked || (p.book && !p.done);
  if (isBookingInDoubt(p)) return null; // (then BookingInDoubt.tsx, further up)
  if (!isAsked && (p.book || (!bookUrl && !field(p, "bookHow")))) return null;
  return (
    <div className={`bookbox${p.booked ? " ok" : ""}`}>
      <h3>
        <Icon n={p.booked ? "check" : "calendar"} size={18} />{" "}
        {p.booked ? t("Booked") : isAsked ? t("Book before we go") : t("How to book")}
      </h3>
      {/* (once it is booked, "Call the day before" would read like something still to do) */}
      {p.booked && field(p, "bookHow") && <p className="small">{t("Booking details")}</p>}
      {field(p, "bookHow") && <Words text={field(p, "bookHow")} />}
      {p.booked && p.bookRef && <p>{t("Booking reference: {ref}", { ref: p.bookRef })}</p>}
      <div className="row">
        {bookUrl && (
          <a className="btn" href={bookUrl} target="_blank" rel="noopener noreferrer">
            {t("Book online")} ↗
          </a>
        )}
        {canEdit && isAsked && (
          <button
            className={`btn${p.booked ? "" : " primary"}`}
            id="tBooked"
            onClick={() => db.patchPlace(id, { booked: !p.booked })}
          >
            {p.booked ? t("Remove the “Booked” mark") : t("Mark as booked")}
          </button>
        )}
      </div>
    </div>
  );
}

/** What there is for vegetarians, for places to eat and drink. A place that is all vegetarian has a badge instead. */
function VegLine({ p }: { p: Place }) {
  const t = useT();
  if (!p.veg || p.veg === "great" || !["food", "drinks", "sweets"].includes(p.cat)) return null;
  if (p.veg === "ok" && !p.vegDish) return null;
  const text = () => {
    if (p.veg === "ok") return t("Vegetarian pick: {dish}", { dish: field(p, "vegDish") });
    if (p.veg !== "limited") return t("Not for vegetarians (almost all meat)");
    return p.vegDish ? t("Little for vegetarians: {dish}", { dish: field(p, "vegDish") }) : t("Little for vegetarians");
  };
  return (
    <div className={`vegline v-${p.veg}`}>
      <Icon n="leaf" size={16} /> <span>{text()}</span>
    </div>
  );
}

/** The place's keywords. A press searches for the others that have it. */
function Keywords({ p }: { p: Place }) {
  const t = useT();
  const tags = tagsOf(p);
  if (!tags.length) return null;
  return (
    <div className="tags" role="group" aria-label={t("Keywords")}>
      {tags.map((tag) => (
        <button
          key={tag}
          type="button"
          className="tag"
          onClick={() => {
            useApp.setState({ searching: true });
            useApp.getState().setQ(tag);
          }}
        >
          {tag}
        </button>
      ))}
    </div>
  );
}

const CONFIDENCE: Record<string, string> = {
  high: tk("High confidence"),
  medium: tk("Medium confidence"),
  low: tk("Low confidence"),
};
/** Where the facts come from, how sure they are and when they were checked. Folded. */
function Sources({ p }: { p: Place }) {
  const t = useT();
  const sources = (p.sources || []).filter((source) => safeUrl(source?.url));
  if (!p.confidence && !sources.length && !p.verified) return null;
  return (
    <details className="srcs">
      <summary>{t("Where this info comes from")}</summary>
      {p.verified && !needsCheck(p) && p.status !== "closed" && (
        <p className="okline">
          <Icon n="check" size={14} sw={2.6} /> {t("Address and hours checked {date}", { date: niceDate(p.verified) })}
          {p.note ? ` · ${field(p, "note")}` : ""}
        </p>
      )}
      {p.confidence && (
        <p className="small">
          {t(own(CONFIDENCE, p.confidence) || CONFIDENCE.medium)}
          {sources.length > 0 && ` · ${tn(sources.length, "from {n} source", "from {n} sources")}`}
        </p>
      )}
      {sources.map((source, i) => (
        <a key={i} className="srclink" href={safeUrl(source.url)} target="_blank" rel="noopener noreferrer">
          {source.title || source.url} ↗
        </a>
      ))}
    </details>
  );
}
