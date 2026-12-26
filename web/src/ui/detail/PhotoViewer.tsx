// A place's photos over the whole screen, each one whole. Swipe, the buttons or the arrow keys go to the next; Escape, the
// phone's Back and the button at the top close it.
import { useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n";
import { still } from "../../lib/layout";
import { EASE, MOVE_MS, fadeAway } from "../../lib/motion";
import type { Place } from "../../lib/places";
import { Icon, named } from "../icons";
import { Dialog } from "../people/sure";
import { BeforeAndAfter, CreditText, Pic, useStrip } from "./photos";

/** At least so many pixels of it show, or it is no place to come from. */
const SEEN = 40;
/** How the row has to be moved and scaled for its photo to lie on the small one. Nothing when that can't be seen. */
function onSmall(row: Element, small: HTMLImageElement | null | undefined) {
  if (still() || !small?.naturalWidth) return null;
  const to = small.getBoundingClientRect();
  const box = row.getBoundingClientRect();
  const x = to.left + to.width / 2;
  const y = to.top + to.height / 2;
  if (!box.width || to.bottom < SEEN || to.top > innerHeight - SEEN || x < 0 || x > innerWidth) return null;
  // Here all of it shows, there it fills its frame and is cut off at two sides.
  const { naturalWidth, naturalHeight } = small;
  const whole = Math.min(box.width / naturalWidth, box.height / naturalHeight);
  const filled = Math.max(to.width / naturalWidth, to.height / naturalHeight);
  const right = x - box.left - box.width / 2;
  const down = y - box.top - box.height / 2;
  return `translate(${right}px, ${down}px) scale(${filled / whole})`;
}
const TIMING = { duration: MOVE_MS, easing: EASE };

/** start: the photo it opens with. small: the picture of one on the page, which it grows out of, and shrinks back to unless
 *  another one was looked at meanwhile. onClose gets the one that was looked at last. */
export function PhotoViewer(props: {
  p: Place;
  name: string;
  all: string[];
  start: number;
  small: (i: number) => HTMLImageElement | null | undefined;
  onClose: (last: number) => void;
}) {
  const { p, name, all, start, small, onClose } = props;
  const t = useT();
  const count = all.length;
  const { at, strip, onScroll, go, keyTo } = useStrip(count, start);
  const shown = Math.min(at, count - 1);
  const last = useRef(shown);
  last.current = shown;
  useLayoutEffect(() => {
    const from = onSmall(strip.current!, small(start));
    if (from) strip.current!.animate([{ transform: from }, { transform: "none" }], TIMING);
  }, []);
  const leaves = (dialog: HTMLElement) => {
    const row = dialog.querySelector(".vstrip")!;
    const { transform } = getComputedStyle(row); // (it may still be growing)
    row.getAnimations().forEach((growing) => growing.cancel());
    const to = last.current === start && onSmall(row, small(start));
    const left = fadeAway(dialog);
    if (!to || !left) return;
    left.fading.effect!.updateTiming({ duration: MOVE_MS });
    left.copy.querySelector(".vstrip")!.animate([{ transform }, { transform: to }], { ...TIMING, fill: "forwards" });
  };
  const position = (i: number) => t("Photo {n} of {total}", { n: String(i + 1), total: String(count) });
  const onKey = (e: KeyboardEvent) => {
    const to = keyTo(e);
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };
  // (Not inside the drawer, which would be dragged by a swipe in here.)
  return createPortal(
    <Dialog title={name} leaves={leaves} onClose={() => onClose(shown)}>
      <div className="viewer" onKeyDown={onKey}>
        <button type="button" className="vclose" id="photoClose" {...named(t("Close"))} onClick={() => onClose(shown)}>
          <Icon n="close" size={22} />
        </button>
        <div className="vstrip" ref={strip} onScroll={onScroll} role="group" aria-label={t("Photos")} tabIndex={-1}>
          {all.map((a, i) => (
            <Pic
              key={a}
              p={p}
              a={a}
              whole
              eager={Math.abs(i - shown) <= 1}
              alt={count > 1 ? `${name}. ${position(i)}` : name}
            />
          ))}
        </div>
        <BeforeAndAfter at={shown} count={count} go={go} />
        <p className="vfoot">
          <span className="credit">
            <CreditText p={p} a={all[shown]} />
          </span>
          {count > 1 && (
            <span className="vcount" role="status" aria-label={position(shown)}>
              {shown + 1}/{count}
            </span>
          )}
        </p>
      </div>
    </Dialog>,
    document.body,
  );
}
