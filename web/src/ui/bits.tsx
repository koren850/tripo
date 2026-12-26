// Small pieces used on several screens: the category's dot, and a place's photo with a placeholder for a missing one. (All
// photos of a place, to swipe and to open: detail/Gallery.tsx.)
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { catName, categoryColor, imgSrc, type Place } from "../lib/places";
import { useT } from "../i18n";
import { CatIcon } from "./icons";

/** The dot of a category's colour, with its name. */
export const CatDot = ({ c }: { c: string }) => {
  useT();
  return (
    <span className="cat">
      <i style={{ ["--c" as string]: categoryColor(c) }} />
      {catName(c)}
    </span>
  );
};

/** With the next connection: what didn't come is worth another try. */
export function useOnline(again: () => void) {
  const now = useRef(again);
  now.current = again;
  useEffect(() => {
    const online = () => now.current();
    addEventListener("online", online);
    return () => removeEventListener("online", online);
  }, []);
}

const followOnline = (changed: () => void) => {
  addEventListener("online", changed);
  addEventListener("offline", changed);
  return () => {
    removeEventListener("online", changed);
    removeEventListener("offline", changed);
  };
};
/** Whether the phone says that it is online. */
export const useIsOnline = () => useSyncExternalStore(followOnline, () => navigator.onLine);

/* ---------- photos ---------- */
/** The pictures that have been on the screen since the app was opened: they are there at once. */
const seen = new Set<string>();
/** One that comes sooner than this was on the phone already: it just shows. Another one fades in. */
const AT_ONCE_MS = 120;
/** How a picture comes: the class for it (styles/list.css), and what to call once it is there. */
export function useArrival(url: string) {
  const [, again] = useState(0);
  const asked = useRef({ url: "", at: 0, how: "" });
  if (asked.current.url !== url) asked.current = { url, at: performance.now(), how: seen.has(url) ? "" : "coming" };
  const arrived = () => {
    seen.add(url);
    if (asked.current.how !== "coming") return;
    asked.current.how = performance.now() - asked.current.at < AT_ONCE_MS ? "" : "came";
    again((n) => n + 1);
  };
  return { how: asked.current.how, known: seen.has(url), arrived };
}

/** A place's photo, over a quiet card with the icon of its category. That card stays when there is none, or when it can't be
 *  shown, until the phone is online again. */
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
  // A small version may not exist yet (e.g. older uploads): try the full one before giving up.
  const url = (fallback ? imgSrc(p, false) : src) || "";
  const { how, known, arrived } = useArrival(url);
  const none = !src || bad === src;
  return (
    <>
      <span className={`${cls} ph`} style={{ color: categoryColor(p.cat) }}>
        <CatIcon c={p.cat} />
      </span>
      {!none && (
        <img
          className={`${cls} ${how}`}
          src={url}
          alt=""
          loading="lazy"
          decoding={known ? "sync" : "async"}
          draggable={false}
          referrerPolicy="no-referrer"
          onLoad={arrived}
          onError={() => (small && !fallback ? setFallback(true) : setBad(src))}
        />
      )}
    </>
  );
}
