// What the photos on a place's page (Gallery.tsx) and those over the whole screen (PhotoViewer.tsx) have in common: a row
// of pictures that is swiped sideways, one at a time.
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { useT } from "../../i18n";
import { still } from "../../lib/layout";
import { blobUrl, catOf, categoryColor, creditOf, type Place } from "../../lib/places";
import { useArrival, useOnline } from "../bits";
import { CatIcon, Icon, named } from "../icons";

/** The category's colour with its icon on it. Stays are near-white in the dark, so theirs is dark then. */
export const fill = (c: string) => ({
  background: categoryColor(c),
  color: catOf(c) === "stay" ? "var(--panel)" : "#fff",
});

/** One photo. whole: all of it shows, with nothing beside it. Without the full one (no connection) its small version stays;
 *  without that, a plain card that says so, until the phone is online again. */
export function Pic(props: { p: Place; a: string; alt: string; eager: boolean; whole?: boolean }) {
  const { p, a, alt, eager, whole } = props;
  const t = useT();
  const [step, setStep] = useState(0);
  useOnline(() => setStep(0));
  // The small version shows first, under the full one: the picture has come as soon as either is there.
  const small = blobUrl(a, true);
  const { how, known, arrived } = useArrival(small);
  useEffect(() => {
    if (whole || known) return;
    const first = new Image();
    first.onload = arrived;
    first.src = small;
    return () => {
      first.onload = null;
    };
  }, [small]);
  if (step > 1)
    return (
      <span className="nopic" style={fill(p.cat)} role="img" aria-label={alt}>
        <CatIcon c={p.cat} />
        <span>{navigator.onLine ? t("This photo can’t be shown.") : t("This photo isn’t on this device yet.")}</span>
      </span>
    );
  const picture = (
    <img
      className={whole ? undefined : how}
      src={blobUrl(a, step === 1)}
      alt={alt}
      decoding="async"
      loading={eager ? "eager" : "lazy"}
      draggable={false}
      referrerPolicy="no-referrer"
      style={{ backgroundImage: `url(${small})` }}
      onLoad={arrived}
      onError={() => setStep((n) => n + 1)}
    />
  );
  if (whole) return picture;
  return (
    <>
      <span className="ph" style={{ color: categoryColor(p.cat) }}>
        <CatIcon c={p.cat} />
      </span>
      {picture}
    </>
  );
}

/** A row of `count` pictures, each as wide as the row. start: the one it opens with. at: the one that shows. go: to another one. onKey: the arrow keys. */
export function useStrip(count: number, start = 0) {
  const [at, setAt] = useState(start);
  const strip = useRef<HTMLDivElement>(null);
  const isRtl = () => !!strip.current && getComputedStyle(strip.current).direction === "rtl";
  // While a button or key moves the row, "at" is already the picture it goes to: the next press counts from there.
  const moving = useRef(0);
  useEffect(() => () => clearTimeout(moving.current), []);
  const look = () => {
    const row = strip.current;
    if (row?.clientWidth) setAt(Math.min(count - 1, Math.round(Math.abs(row.scrollLeft) / row.clientWidth)));
  };
  /** Once the row has stood still for a moment, what it shows counts again. */
  const lookSoon = () => {
    clearTimeout(moving.current);
    moving.current = window.setTimeout(() => {
      moving.current = 0;
      look();
    }, 200);
  };
  const onScroll = () => (moving.current ? lookSoon() : look());
  const go = (to: number, atOnce = still()) => {
    const row = strip.current;
    const next = Math.max(0, Math.min(count - 1, to));
    row?.scrollTo({ left: (isRtl() ? -1 : 1) * next * row.clientWidth, behavior: atOnce ? "auto" : "smooth" });
    setAt(next);
    lookSoon();
    return next;
  };
  // The row got another width: it opened, or the phone was turned. The same picture stays.
  const latest = useRef({ at, go });
  latest.current = { at, go };
  useEffect(() => {
    let width = 0;
    const watch = new ResizeObserver(() => {
      const now = strip.current?.clientWidth;
      if (!now || now === width) return;
      width = now;
      latest.current.go(latest.current.at, true);
    });
    watch.observe(strip.current!);
    return () => watch.disconnect();
  }, []);
  /** The picture that this key leads to, if it is one of ours. */
  const keyTo = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return undefined;
    const forward = isRtl() ? "ArrowLeft" : "ArrowRight";
    const back = isRtl() ? "ArrowRight" : "ArrowLeft";
    return { [forward]: at + 1, [back]: at - 1, Home: 0, End: count - 1 }[e.key];
  };
  return { at, strip, onScroll, go, keyTo };
}

/** The buttons for the one before and the one after. At an end the button stays, so that it keeps the focus, and does
 *  nothing. */
export function BeforeAndAfter({ at, count, go }: { at: number; count: number; go: (to: number) => void }) {
  const t = useT();
  if (count < 2) return null;
  return (
    <>
      <button
        type="button"
        className="gnav before"
        {...named(t("Previous photo"))}
        aria-disabled={at === 0}
        onClick={() => go(at - 1)}
      >
        <Icon n="back" size={22} sw={2.4} />
      </button>
      <button
        type="button"
        className="gnav after"
        {...named(t("Next photo"))}
        aria-disabled={at === count - 1}
        onClick={() => go(at + 1)}
      >
        <Icon n="back" size={22} sw={2.4} />
      </button>
    </>
  );
}

/** Who made a photo, and where it is from. Nothing when that isn't known. */
export function CreditText({ p, a }: { p: Place; a: string }) {
  const t = useT();
  const credit = creditOf(p, a);
  if (!credit) return null;
  const { author, license, source } = credit;
  return (
    <>
      {[author ? t("Photo: {author}", { author }) : t("Photo"), license].filter(Boolean).join(" · ")}
      {source && (
        <>
          {" · "}
          <a href={source} target="_blank" rel="noopener noreferrer">
            {t("Source")}
          </a>
        </>
      )}
    </>
  );
}
