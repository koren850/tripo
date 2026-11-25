// Small pieces used on several screens: category dot, badges (Claude pick, booking) and the place photo with a coloured
// placeholder.
import { useRef, useState } from "react";
import { blobUrl, catName, col, galleryOf, imgSrc, type Place } from "../lib/places";
import { useT } from "../i18n";
import { CatIcon } from "./icons";

export const CatDot = ({ c }: { c: string }) => { useT(); return <span className="cat"><i style={{ background: col(c) }} />{catName(c)}</span>; };
export const ClaudeBadge = ({ p }: { p: Place }) => { const t = useT(); return p.by === "claude" ? <span className="badge b-claude">✨ {t("Claude pick")}</span> : null; };
export const BookBadge = ({ p }: { p: Place }) => {
  const t = useT();
  return p.booked ? <span className="badge b-booked">✓ {t("Booked")}</span> : p.book ? <span className="badge b-book">📅 {t("Book ahead")}</span> : null;
};

/** Photo with a coloured category placeholder; falls back to the placeholder if the image fails. */
export function Photo(props: { p: Place; cls: string; small?: boolean }) {
  // keyed by the image, so a new photo starts fresh (no leftover "failed" state)
  return <PhotoInner key={props.p.img || "none"} {...props} />;
}
function PhotoInner({ p, cls, small }: { p: Place; cls: string; small?: boolean }) {
  const src = imgSrc(p, small);
  const [bad, setBad] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  if (!src || bad === src) return <div className={`${cls} ph`} style={{ background: col(p.cat) }}><CatIcon c={p.cat} /></div>;
  // A small version may not exist yet (e.g. older uploads): try the full one before giving up.
  const url = fallback ? imgSrc(p, false) : src;
  return (
    <img className={cls} src={url} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" style={{ background: col(p.cat) }}
      onError={() => (small && !fallback ? setFallback(true) : setBad(src))} />
  );
}

/** The place's photos: the main one, then its gallery, swiped sideways (one at a time, snapping), with dots. Only the
 *  photo on screen and the next load; each shows its small version until the full one arrives. */
export function Gallery({ p }: { p: Place }) {
  const t = useT();
  const main = p.img && typeof p.img === "string" && p.img.startsWith("asset:") ? [p.img] : [];
  const all = [...new Set([...main, ...galleryOf(p)])]; // main first, each photo once
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  if (all.length < 2) return <Photo p={p} cls="hero" />;
  const onScroll = () => { const el = strip.current; if (el) setAt(Math.round(Math.abs(el.scrollLeft) / el.clientWidth)); };
  const go = (i: number) => { const el = strip.current; if (el) el.scrollTo({ left: (getComputedStyle(el).direction === "rtl" ? -1 : 1) * i * el.clientWidth, behavior: "smooth" }); };
  return (
    <div className="gallery" role="group" aria-roledescription="carousel" aria-label={t("Photos")}>
      <div className="gstrip" ref={strip} onScroll={onScroll}>
        {all.map((a, i) => <img key={a} src={blobUrl(a)} alt="" decoding="async" loading={i <= at + 1 ? "eager" : "lazy"} referrerPolicy="no-referrer"
          style={{ backgroundColor: col(p.cat), backgroundImage: `url(${blobUrl(a, true)})` }} aria-label={t("Photo {n} of {total}", { n: String(i + 1), total: String(all.length) })} />)}
      </div>
      <div className="gdots">{all.map((a, i) => <button key={a} aria-label={t("Photo {n} of {total}", { n: String(i + 1), total: String(all.length) })} aria-current={i === at} onClick={() => go(i)} />)}</div>
    </div>
  );
}
