// The rating and crowd block on a place's page.
import { CROWD, type Place } from "../../lib/places";
import { field, useT } from "../../i18n";
import { own } from "../../lib/own";
import { fmtN } from "../list/badges";

/** The rating, and how full it gets. */
export function RatingCrowd({ p }: { p: Place }) {
  const t = useT();
  const c = own(CROWD, p.crowd);
  if (typeof p.rating !== "number" && !c) return null;
  const full = typeof p.rating === "number" ? Math.round(p.rating * 2) / 2 : 0;
  return (
    <div className="rc" id="rc">
      {typeof p.rating === "number" && (
        <div className="rcrow">
          <span className="starsbig" role="img" aria-label={t("{r} out of 5 stars", { r: p.rating.toFixed(1) })}>
            {[1, 2, 3, 4, 5].map((i) => (
              <span key={i} className={full >= i ? "on" : full >= i - 0.5 ? "half" : ""}>
                ★
              </span>
            ))}
          </span>
          <b>{p.rating.toFixed(1)}</b>
          <span className="small">
            {p.ratingCount ? t("{n} reviews", { n: fmtN(p.ratingCount) }) : ""}
            {p.ratingSrc ? ` · ${p.ratingSrc}` : ""}
          </span>
        </div>
      )}
      {c && (
        <div className="rcrow">
          <span className="crowdlvl" style={{ ["--cl" as string]: c[1] }}>
            {[1, 2, 3, 4].map((i) => (
              <i key={i} className={i <= ["quiet", "moderate", "busy", "packed"].indexOf(p.crowd!) + 1 ? "on" : ""} />
            ))}
          </span>
          <b>{t(c[0])}</b>
          <span className="small est">{t("Estimate for the trip dates")}</span>
          {p.crowdTimes && <span className="small">{field(p, "crowdTimes")}</span>}
        </div>
      )}
    </div>
  );
}
