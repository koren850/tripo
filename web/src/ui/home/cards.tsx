// A trip on the home screen: as a card with its picture, or as a line in the lists further down.
import { Fragment, type ReactNode } from "react";
import { lang, locale, t as tt, tn, useT } from "../../i18n";
import { Icon } from "../icons";
import { Scene, colorOf } from "./Scene";
import type { HomeItem } from "./useTrips";
import { dates, when } from "./when";

/** What a trip is called, in the person's language. */
export const nameOf = (trip: HomeItem) => trip.local?.[lang()]?.title || trip.name || trip.slug || "";

/** A place and dates in one line, "Lisbon · 1 – 5 May", without what isn't known; null when nothing is. Each in its own
 *  direction: in Hebrew the days would otherwise go to the English name. */
export function placeAndDates(...facts: (string | null | undefined)[]) {
  const known = facts.filter(Boolean);
  if (!known.length) return null;
  return known.map((fact, i) => (
    <Fragment key={i}>
      {i > 0 && " · "}
      <bdi>{fact}</bdi>
    </Fragment>
  ));
}
/** Its city and dates, as far as they are known and not its name already. */
export const factsOf = (trip: HomeItem) =>
  placeAndDates(
    ...[trip.local?.[lang()]?.city || trip.city, dates(trip, locale())].filter((fact) => fact !== nameOf(trip)),
  );

/** "Day 3 of 6", "In 12 days", "Over". now: the trip is under way. */
function whenText(trip: HomeItem): { text: string; now?: boolean } | null {
  const time = when(trip);
  switch (time.kind) {
    case "now":
      return { text: time.of ? tt("Day {n} of {total}", { n: time.day, total: time.of }) : tt("Now"), now: true };
    case "soon":
      return { text: time.days === 1 ? tt("Tomorrow") : tn(time.days, "In {n} day", "In {n} days") };
    case "past":
      return { text: tt("Over") };
    default:
      return null;
  }
}

/** The ⋯ button of a trip. */
function MoreButton({ name, onClick }: { name: string; onClick: () => void }) {
  const t = useT();
  return (
    <button
      type="button"
      className="tmore"
      aria-haspopup="dialog"
      aria-label={t("More for {name}", { name })}
      onClick={onClick}
    >
      <i />
      <i />
      <i />
    </button>
  );
}

/** What of the trip works without a connection, or that it can't be opened. */
function Reach({ trip }: { trip: HomeItem }) {
  const t = useT();
  if (trip.status === "unavailable") return t("Can’t be reached right now");
  if (!trip.offline?.copy) return null;
  return (
    <>
      <Icon n="check" size={14} sw={3} />
      {trip.offline.map ? t("Places and map work offline") : t("Places work offline")}
    </>
  );
}

/** A trip of this phone. first: the large one on top. */
export function TripCard({ trip, first, onMore }: { trip: HomeItem; first?: boolean; onMore?: () => void }) {
  const t = useT();
  const time = whenText(trip);
  const name = nameOf(trip);
  const facts = factsOf(trip);
  return (
    <li className={`tcard${first ? " first" : ""}`} data-trip={trip.id}>
      <a href={trip.slug ? `/${trip.slug}/` : undefined}>
        <Scene kind={trip.preset} color={colorOf(trip)} />
        <span className="tbody">
          {time && <span className={`tbadge${time.now ? " now" : ""}`}>{time.text}</span>}
          <b className="tname">
            <bdi>{name || t("A trip")}</bdi>
          </b>
          {facts && <span className="tfacts">{facts}</span>}
          <span className="tmeta">
            <Reach trip={trip} />
          </span>
        </span>
      </a>
      {onMore && <MoreButton name={name} onClick={onMore} />}
    </li>
  );
}

/** A trip in one line. It opens the trip, if this device is in it and it is still there. */
export function TripLine({
  trip,
  note,
  onMore,
  children,
}: {
  trip: HomeItem;
  note?: ReactNode;
  onMore?: () => void;
  children?: ReactNode;
}) {
  const inner = (
    <>
      <Scene kind={trip.preset} color={colorOf(trip)} />
      <span>
        <b>
          <bdi>{nameOf(trip)}</bdi>
        </b>
        {note && <small>{note}</small>}
      </span>
    </>
  );
  const opens = trip.slug && !trip.elsewhere && trip.status !== "deleted";
  return (
    <li className="tline" data-trip={trip.id}>
      {opens ? <a href={`/${trip.slug}/`}>{inner}</a> : <div>{inner}</div>}
      {children}
      {onMore && <MoreButton name={nameOf(trip)} onClick={onMore} />}
    </li>
  );
}
