// One place in the list: its photo, name, one line about it, where and how far, and at most one status.
import { memo, type MouseEvent } from "react";
import { useApp } from "../../data/store";
import { growFrom } from "../../lib/motion";
import { picksName } from "../../lib/picks";
import { matchedTags, type Query } from "../../lib/search";
import { hoursNow, isOpenNow, useNow } from "../../lib/now";
import { hasPos, isStay, subName, walkingDistance, distanceText, type Place } from "../../lib/places";
import { field, tn, useT } from "../../i18n";
import { CatDot, Photo } from "../bits";
import { Icon } from "../icons";
import { Facts, Stars } from "./badges";
import { statusOf } from "./status";

/** wants: how many people want to go there; mine: the person here is one of them.
 *  said: how many comments there are; saidNew: some of them the person here hasn't seen. wide: beside the map. inDay: a day of the plan is
 *  open: the card has the time in front, and needn't say the day. now: it says whether the place is open now. lang, from: only to draw it again. */
export const Card = memo(function Card({
  id,
  p,
  q,
  bookMode,
  wants,
  mine,
  said,
  saidNew,
  wide,
  inDay,
  now,
}: {
  id: string;
  p: Place;
  q: Query;
  bookMode: boolean;
  wants: number;
  mine: boolean;
  said: number;
  saidNew: boolean;
  wide: boolean;
  inDay: boolean;
  now: boolean;
  lang: string;
  from: string;
}) {
  const t = useT();
  const metres = walkingDistance(p);
  const w = isStay(p) && !metres ? "" : distanceText(metres); // (the stay that the distances start from is not “next door”)
  const status = statusOf(p);
  const hours = useNow(() => (now && !p.done ? hoursNow(p) : ""));
  const time = inDay && p.time;
  const tags = matchedTags(p, q);
  const line = bookMode && !p.booked && p.bookHow ? field(p, "bookHow") : field(p, "short") || field(p, "about");
  const sub = subName(p.cat, p.sub); // ("" also for one that the trip no longer has)
  const hearts = wants > 0 && (
    <span
      className={`wants${mine ? " mine" : ""}`}
      role="img"
      aria-label={tn(wants, "{n} person wants to go", "{n} people want to go")}
    >
      <Icon n="heart" size={14} /> {wants}
    </span>
  );
  const comments = said > 0 && (
    <span
      className={`wants${saidNew ? " fresh" : ""}`}
      role="img"
      aria-label={[tn(said, "{n} comment", "{n} comments"), saidNew && t("New")].filter(Boolean).join(", ")}
    >
      <Icon n="comment" size={14} /> {said}
    </span>
  );
  const open = (e: MouseEvent<HTMLElement>) => {
    growFrom(e.currentTarget.querySelector("img.thumb"));
    useApp.getState().openDetail(id);
  };
  return (
    <button className={`card${p.done ? " done" : ""}`} data-id={id} onClick={open}>
      <span className="pic">
        <Photo p={p} cls="thumb" small />
        {p.must && (
          <span className="wish" role="img" aria-label={picksName()}>
            <Icon n="star" size={13} solid />
          </span>
        )}
      </span>
      <div className="ctext">
        <h3>
          {time && (
            <>
              <time dateTime={time}>{time}</time>{" "}
            </>
          )}
          {field(p, "name")}
        </h3>
        {line && <div className={bookMode && !p.booked ? "short two" : "short"}>{line}</div>}
        <div className="metaline">
          <div className="meta what">
            {/* the distance first: a long category must not push it out. The sub-category shows when there is room for all of it */}
            <span className="howfar">
              {w && (
                <span className="far">
                  <bdi>{w}</bdi>
                </span>
              )}
              {!hasPos(p) && (
                <span className="far">
                  <span className="nopin">{t("No pin")}</span>
                </span>
              )}
              <CatDot c={p.cat} />
            </span>
            {sub && <span className="dotted">{sub}</span>}
          </div>
          {wide && comments}
          {wide && hearts}
        </div>
        <Facts p={p} short inDay={inDay} hours={hours} open={!!hours && isOpenNow(p)} />
        {(status || ((hearts || comments) && !wide) || typeof p.rating === "number" || tags.length > 0) && (
          <div className="meta end">
            {status && <span className={`badge ${status.cls}`}>{t(status.label)}</span>}
            <Stars p={p} />
            {!wide && hearts}
            {!wide && comments}
            {tags.map((tg) => (
              <span key={tg} className="tagm">
                {tg}
              </span>
            ))}
          </div>
        )}
      </div>
    </button>
  );
});
