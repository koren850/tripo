// A place's photos over the whole screen, each one whole. Swipe, the buttons or the arrow keys go to the next; Escape, the
// phone's Back and the button at the top close it.
import { useEffect, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useT } from "../../i18n";
import type { Place } from "../../lib/places";
import { Icon } from "../icons";
import { Dialog } from "../people/sure";
import { BeforeAndAfter, CreditText, Pic, useStrip } from "./photos";

/** start: the photo it opens with. onClose gets the one that was looked at last. */
export function PhotoViewer(props: {
  p: Place;
  name: string;
  all: string[];
  start: number;
  onClose: (last: number) => void;
}) {
  const { p, name, all, start, onClose } = props;
  const t = useT();
  const count = all.length;
  const { at, strip, onScroll, go, keyTo } = useStrip(count, start);
  const shown = Math.min(at, count - 1);
  const position = (i: number) => t("Photo {n} of {total}", { n: String(i + 1), total: String(count) });
  useEffect(() => {
    go(start, true); // (now that the dialog is open and has a width)
    // A phone that is turned: the same photo, at its new width.
    const row = strip.current!;
    let width = row.clientWidth;
    const turned = new ResizeObserver(() => {
      if (row.clientWidth === width) return;
      const was = Math.round(Math.abs(row.scrollLeft) / (width || 1));
      width = row.clientWidth;
      go(was, true);
    });
    turned.observe(row);
    return () => turned.disconnect();
  }, []);
  const onKey = (e: KeyboardEvent) => {
    const to = keyTo(e);
    if (to === undefined) return;
    e.preventDefault();
    go(to);
  };
  // (Not inside the drawer, which would be dragged by a swipe in here.)
  return createPortal(
    <Dialog title={name} onClose={() => onClose(shown)}>
      <div className="viewer" onKeyDown={onKey}>
        <button type="button" className="vclose" id="photoClose" aria-label={t("Close")} onClick={() => onClose(shown)}>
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
