// The rating and crowd block on a place's page.
import { CROWD, type Place } from "../../lib/places";
import { field, useT } from "../../i18n";
import { own } from "../../lib/own";
import { fmtN } from "../list/badges";
import { Icon } from "../icons";
import { keepRanges } from "./Open";
import { ReviewsLink } from "./parts";

/** The rating, and how full it gets. */
export function RatingCrowd({ p }: { p: Place }) {
  const t = useT();
  const crowd = own(CROWD, p.crowd);
  if (typeof p.rating !== "number" && !crowd) return null;
  const halves = typeof p.rating === "number" ? Math.round(p.rating * 2) / 2 : 0; // rounded to half a star
  const star = (n: number) => {
    if (halves >= n) return "on";
    return halves >= n - 0.5 ? "half" : "";
  };
  return (
    <div className="rc" id="rc">
      {typeof p.rating === "number" && (
        <div className="rcrow">
          <span className="starsbig" role="img" aria-label={t("{r} out of 5 stars", { r: p.rating.toFixed(1) })}>
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i} className={star(i)}>
                <Icon n="star" size={18} solid />
                {star(i) === "half" && <Icon n="star" size={18} solid />}
              </span>
            ))}
          </span>
          <b>{p.rating.toFixed(1)}</b>
          <span className="small">
            {p.ratingCount ? t("{n} reviews", { n: fmtN(p.ratingCount) }) : ""}
            {p.ratingSrc ? ` · ${p.ratingSrc}` : ""}
          </span>
          <ReviewsLink p={p} />
        </div>
      )}
      {crowd && (
        <div className="rcrow">
          <span className="crowdlvl" style={{ ["--cl" as string]: crowd[1] }}>
            {[1, 2, 3, 4].map((i) => (
              <i key={i} className={i <= ["quiet", "moderate", "busy", "packed"].indexOf(p.crowd!) + 1 ? "on" : ""} />
            ))}
          </span>
          <b>{t(crowd[0])}</b>
          <span className="small est">{t("Estimate for the trip dates")}</span>
          {p.crowdTimes && <span className="small">{keepRanges(field(p, "crowdTimes"))}</span>}
        </div>
      )}
    </div>
  );
}
