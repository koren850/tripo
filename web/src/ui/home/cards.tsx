// A trip on the home screen: as a card with its picture, or as a line in the lists further down.
import { Fragment, type MouseEvent, type ReactNode } from "react";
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

/** Without a connection: whether a trip can't be opened, because this device has no copy of it. */
export const isAway = (trip: HomeItem) => !!trip.elsewhere || !trip.offline?.copy;

/** What of the trip works without a connection, or that it can't be opened. */
function Reach({ trip, offline }: { trip: HomeItem; offline?: boolean }) {
  const t = useT();
  if (offline && isAway(trip)) return t("Needs a connection");
  if (trip.status === "unavailable") return t("Can’t be reached right now");
  if (!trip.offline?.copy) return null;
  return (
    <>
      <Icon n="check" size={14} sw={3} />
      {trip.offline.map ? t("Places and map work offline") : t("Places work offline")}
    </>
  );
}

/** Where a press on a trip leads. The host opens one they aren't in with a request (onOpen); its address does the same, for
 *  a new tab. Null: it can't be opened. */
function linkTo(trip: HomeItem, onOpen?: () => void) {
  if (!trip.slug || trip.status === "deleted") return null;
  if (!trip.elsewhere) return { href: `/${trip.slug}/` };
  return {
    href: `/#open/${trip.id}`,
    onClick: (e: MouseEvent) => {
      if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      onOpen();
    },
  };
}

/** A trip as a card. first: the large one on top. offline: there is no connection now. onOpen: for one that the host isn't in. busy: it is being opened. */
export function TripCard({
  trip,
  first,
  offline,
  busy,
  onOpen,
  onMore,
}: {
  trip: HomeItem;
  first?: boolean;
  offline?: boolean;
  busy?: boolean;
  onOpen?: () => void;
  onMore?: () => void;
}) {
  const t = useT();
  const time = whenText(trip);
  const name = nameOf(trip);
  const facts = factsOf(trip);
  return (
    <li
      className={`tcard${first ? " first" : ""}${offline && isAway(trip) ? " away" : ""}`}
      data-trip={trip.id}
      aria-busy={busy}
    >
      <a {...linkTo(trip, onOpen)}>
        <Scene kind={trip.preset} color={colorOf(trip)} />
        <span className="tbody">
          {time && <span className={`tbadge${time.now ? " now" : ""}`}>{time.text}</span>}
          <b className="tname">
            <bdi>{name || t("A trip")}</bdi>
          </b>
          {facts && <span className="tfacts">{facts}</span>}
          <span className="tmeta">
            {busy ? (
              t("Opening…")
            ) : trip.elsewhere && !offline ? (
              t("You’re not in it. Open it as the admin")
            ) : (
              <Reach trip={trip} offline={offline} />
            )}
          </span>
        </span>
      </a>
      {onMore && <MoreButton name={name} onClick={onMore} />}
    </li>
  );
}

/** A trip in one line. It opens the trip, unless it is deleted, or leads to `href`. note: under its name. end: a word at
 *  the end of the line. away: it can't be opened now. onOpen: for one that the host isn't in.
 *  busy: it is being opened. */
export function TripLine({
  trip,
  note,
  href,
  end,
  away,
  busy,
  onOpen,
  onMore,
  children,
}: {
  trip: HomeItem;
  note?: ReactNode;
  href?: string;
  end?: string;
  away?: boolean;
  busy?: boolean;
  onOpen?: () => void;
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
        {(busy || note) && <small>{busy ? tt("Opening…") : note}</small>}
      </span>
      {end && <span className="tend">{end}</span>}
    </>
  );
  const link = href ? { href } : linkTo(trip, onOpen);
  return (
    <li className={`tline${away ? " away" : ""}`} data-trip={trip.id} aria-busy={busy}>
      {link ? <a {...link}>{inner}</a> : <div>{inner}</div>}
      {children}
      {onMore && <MoreButton name={nameOf(trip)} onClick={onMore} />}
    </li>
  );
}

/** A trip in the lists "Coming up" and "Past trips": where and when, what stands in the way of opening it, and at the end how long it
 *  is until then, or that it is archived. offline: there is no connection now. */
export function DatedLine({ trip, offline, ...rest }: { trip: HomeItem; offline?: boolean } & LineWays) {
  const away = !!offline && isAway(trip);
  const time = whenText(trip);
  const facts = factsOf(trip);
  const reach = away || trip.status === "unavailable";
  return (
    <TripLine
      trip={trip}
      away={away}
      note={
        reach ? (
          <>
            {facts}
            {facts && " · "}
            <Reach trip={trip} offline={offline} />
          </>
        ) : (
          facts
        )
      }
      end={trip.status === "archived" ? tt("Archived") : when(trip).kind === "past" ? undefined : time?.text}
      {...rest}
    />
  );
}
type LineWays = { busy?: boolean; onOpen?: () => void; onMore?: () => void };
