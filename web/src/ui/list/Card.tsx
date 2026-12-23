// One place in the list.
import { memo } from "react";
import { useApp } from "../../data/store";
import { matchedTags, type Query } from "../../lib/search";
import { subName, walk, walkTxt, type Place } from "../../lib/places";
import { field, useT } from "../../i18n";
import { BookBadge, CatDot, Photo } from "../bits";
import { AssistantBadge, CrowdDot, Facts, Stars, VegBadge } from "./badges";

export const Card = memo(function Card({ id, p, q, bookMode }: { id: string; p: Place; q: Query; bookMode: boolean; lang: string; from: string }) {
  const t = useT();
  const w = walkTxt(walk(p));
  return (
    <button className={`card${p.done ? " done" : ""}`} data-id={id} onClick={() => useApp.getState().openDetail(id)}>
      <Photo p={p} cls="thumb" small />
      <div style={{ minWidth: 0 }}>
        <h3>{field(p, "name")}</h3>
        {p.short && <div className="short">{field(p, "short")}</div>}
        <div className="meta"><CatDot c={p.cat} />{p.sub && <span className="subl">{subName(p.cat, p.sub)}</span>}{w && <span>{w}</span>}</div>
        <div className="meta" style={{ marginTop: 3 }}>
          <Stars p={p} /><CrowdDot p={p} />
          <VegBadge p={p} />
          {p.must && <span className="badge b-must">★ {t("Wishlist")}</span>}
          {p.done && <span className="badge b-done">✓ {t("Done")}</span>}
          {p.status === "check" && <span className="badge b-check">{t("Double-check")}</span>}
          {p.status === "closed" && <span className="badge b-check">{t("Closed")}</span>}
          <BookBadge p={p} /><AssistantBadge p={p} />
          {matchedTags(p, q).map((tg) => <span key={tg} className="tagm">{tg}</span>)}
        </div>
        {bookMode && p.bookHow && !p.booked ? <div className="line2">{field(p, "bookHow")}</div> : !p.short && <div className="line2">{field(p, "about")}</div>}
        <Facts p={p} short />
      </div>
    </button>
  );
});
