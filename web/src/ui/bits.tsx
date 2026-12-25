// Small pieces used on several screens: the category's dot, and a place's photo with a placeholder for a missing one. (All
// photos of a place, to swipe and to open: detail/Gallery.tsx.)
import { useEffect, useState } from "react";
import { catName, categoryColor, imgSrc, type Place } from "../lib/places";
import { useT } from "../i18n";
import { CatIcon } from "./icons";

/** The dot of a category's colour, with its name. */
export const CatDot = ({ c }: { c: string }) => {
  useT();
  return (
    <span className="cat">
      <i style={{ background: categoryColor(c) }} />
      {catName(c)}
    </span>
  );
};

/** With the next connection: what didn't come is worth another try. */
export function useOnline(again: () => void) {
  useEffect(() => {
    addEventListener("online", again);
    return () => removeEventListener("online", again);
  }, []);
}

/** Photo with a coloured category placeholder; falls back to the placeholder if the image fails, until the phone is online
 *  again. */
export function Photo(props: { p: Place; cls: string; small?: boolean }) {
  // keyed by the image, so a new photo starts fresh (no leftover "failed" state)
  return <PhotoInner key={props.p.img || "none"} {...props} />;
}
/** The photo, or the category's icon when there is none or it can't be loaded. Tried again once back online. */
function PhotoInner({ p, cls, small }: { p: Place; cls: string; small?: boolean }) {
  const src = imgSrc(p, small);
  const [bad, setBad] = useState<string | null>(null);
  const [fallback, setFallback] = useState(false);
  useOnline(() => {
    setBad(null);
    setFallback(false);
  });
  if (!src || bad === src)
    return (
      <div className={`${cls} ph`} style={{ background: categoryColor(p.cat) }}>
        <CatIcon c={p.cat} />
      </div>
    );
  // A small version may not exist yet (e.g. older uploads): try the full one before giving up.
  const url = fallback ? imgSrc(p, false) : src;
  return (
    <img
      className={cls}
      src={url}
      alt=""
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      style={{ background: categoryColor(p.cat) }}
      onError={() => (small && !fallback ? setFallback(true) : setBad(src))}
    />
  );
}
