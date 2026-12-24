// Small pieces used on several screens: category dot, and the place's photos with their credit and a
// placeholder for a missing one.
import { useEffect, useRef, useState } from "react";
import { blobUrl, catName, catOf, categoryColor, creditOf, galleryOf, imgSrc, type Place } from "../lib/places";
import { useT } from "../i18n";
import { still } from "../lib/layout";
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
function useOnline(again: () => void) {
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
      referrerPolicy="no-referrer"
      style={{ background: categoryColor(p.cat) }}
      onError={() => (small && !fallback ? setFallback(true) : setBad(src))}
    />
  );
}

/** The category's colour with its icon on it. Stays are near-white in the dark, so theirs is dark then. */
const fill = (c: string) => ({ background: categoryColor(c), color: catOf(c) === "stay" ? "var(--panel)" : "#fff" });

/** One photo of the gallery. Without the full one (no connection) its small version stays; without that, a plain card
 *  that says so, until the phone is online again. */
function Pic({ p, a, alt, eager }: { p: Place; a: string; alt: string; eager: boolean }) {
  const t = useT();
  const [step, setStep] = useState(0);
  useOnline(() => setStep(0));
  if (step > 1)
    return (
      <div className="nopic" style={fill(p.cat)} role="img" aria-label={alt}>
        <CatIcon c={p.cat} />
        <span>{navigator.onLine ? t("This photo can’t be shown.") : t("This photo isn’t on this phone yet.")}</span>
      </div>
    );
  return (
    <img
      src={blobUrl(a, step === 1)}
      alt={alt}
      decoding="async"
      loading={eager ? "eager" : "lazy"}
      referrerPolicy="no-referrer"
      style={{ backgroundColor: categoryColor(p.cat), backgroundImage: `url(${blobUrl(a, true)})` }}
      onError={() => setStep((n) => n + 1)}
    />
  );
}

/** The place's photos: the main one, then its gallery, swiped sideways (one at a time, snapping), with dots, and who made
 *  the one on screen. Only that one and the next load; each shows its small version until the full one arrives.
 *  onAdd: for someone who may add the first one. */
export function Gallery({ p, name, onAdd }: { p: Place; name: string; onAdd?: () => void }) {
  const t = useT();
  const main = typeof p.img === "string" && p.img.startsWith("asset:") ? [p.img] : [];
  const all = [...new Set([...main, ...galleryOf(p)])];
  const [at, setAt] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  if (!all.length)
    return onAdd ? (
      <button type="button" className="addphoto" id="addPhoto" onClick={onAdd}>
        <span style={fill(p.cat)}>
          <CatIcon c={p.cat} />
        </span>
        {t("Add a photo")}
      </button>
    ) : null;
  const onScroll = () => {
    const el = strip.current;
    if (el) setAt(Math.round(Math.abs(el.scrollLeft) / el.clientWidth));
  };
  const go = (i: number) => {
    const el = strip.current;
    if (el)
      el.scrollTo({
        left: (getComputedStyle(el).direction === "rtl" ? -1 : 1) * i * el.clientWidth,
        behavior: still() ? "auto" : "smooth",
      });
  };
  const credit = creditOf(p, all[Math.min(at, all.length - 1)]);
  const total = String(all.length);
  return (
    <figure className="photos">
      <div className="gallery" role="group" aria-label={t("Photos")}>
        <div className="gstrip" ref={strip} onScroll={onScroll} tabIndex={all.length > 1 ? 0 : undefined}>
          {all.map((a, i) => (
            <Pic
              key={a}
              p={p}
              a={a}
              eager={i <= at + 1}
              alt={all.length > 1 ? `${name}. ${t("Photo {n} of {total}", { n: String(i + 1), total })}` : name}
            />
          ))}
        </div>
        {all.length > 1 && (
          <div className="gdots">
            {all.map((a, i) => (
              <button
                key={a}
                aria-label={t("Photo {n} of {total}", { n: String(i + 1), total })}
                aria-current={i === at}
                onClick={() => go(i)}
              />
            ))}
          </div>
        )}
      </div>
      {credit && (
        <figcaption className="credit" id="credit">
          {[credit.author ? t("Photo: {author}", { author: credit.author }) : t("Photo"), credit.license]
            .filter(Boolean)
            .join(" · ")}
          {credit.source && (
            <>
              {" "}
              ·{" "}
              <a href={credit.source} target="_blank" rel="noopener noreferrer">
                {t("Source")}
              </a>
            </>
          )}
        </figcaption>
      )}
    </figure>
  );
}
