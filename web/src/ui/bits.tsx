// Small pieces used on several screens: category dot, badges (Claude pick, booking) and the place photo with a coloured
// placeholder.
import { useState } from "react";
import { catName, col, imgSrc, type Place } from "../lib/places";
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
