// The photos on a place's page: the main one, then the others, swiped sideways, or with the buttons and the arrow keys. A
// press opens the one that shows over the whole screen (PhotoViewer.tsx).
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { creditOf, galleryOf, type Place } from "../../lib/places";
import { CatIcon } from "../icons";
import { PhotoViewer } from "./PhotoViewer";
import { BeforeAndAfter, CreditText, Pic, fill, useStrip } from "./photos";

/** More photos than this are counted ("3/12"), and not shown as dots: a dot needs room for a finger. */
const MOST_DOTS = 8;

/** Instead of photos, for someone who may add the first one. */
function AddPhoto({ p, onAdd }: { p: Place; onAdd: () => void }) {
  const t = useT();
  return (
    <button type="button" className="addphoto" id="addPhoto" onClick={onAdd}>
      <span style={fill(p.cat)}>
        <CatIcon c={p.cat} />
      </span>
      {t("Add a photo")}
    </button>
  );
}

/** The photos of a place, with who made the one that shows. Only that one and the next load; each shows its small version
 *  until the full one arrives. onAdd: for someone who may add the first one. */
export function Gallery({ p, name, onAdd }: { p: Place; name: string; onAdd?: () => void }) {
  const main = typeof p.img === "string" && p.img.startsWith("asset:") ? [p.img] : [];
  const all = [...new Set([...main, ...galleryOf(p)])];
  if (all.length) return <Photos p={p} name={name} all={all} />;
  return onAdd ? <AddPhoto p={p} onAdd={onAdd} /> : null;
}

/** The photos on a place's page, as a strip to swipe; pressing one opens it over the whole screen. */
function Photos({ p, name, all }: { p: Place; name: string; all: string[] }) {
  const t = useT();
  const count = all.length;
  const { at, strip, onScroll, go, keyTo } = useStrip(count);
  const [open, setOpen] = useState(false);
  const shown = Math.min(at, count - 1); // (one may have been taken away meanwhile)
  const position = (i: number) => t("Photo {n} of {total}", { n: String(i + 1), total: String(count) });
  const focusOn = (i: number) => (strip.current?.children[i] as HTMLElement).focus({ preventScroll: true });

  /** The picture of this one here, out of which the large one grows. */
  const small = (i: number) => strip.current?.children[i]?.querySelector("img");

  const onKey = (e: KeyboardEvent) => {
    const to = keyTo(e);
    if (to === undefined || count < 2) return;
    e.preventDefault();
    focusOn(go(to));
  };
  /** The viewer closes: the photo that was looked at last, and how far the drawer is open. */
  const left = useRef<{ last: number; snap: number } | null>(null);
  const onClose = (last: number) => {
    left.current = { last, snap: useApp.getState().snap };
    setOpen(false);
  };
  // Back on the page, at that photo. (The dialog is gone by now: closing, it gave the focus to the photo that opened it.)
  useLayoutEffect(() => {
    if (open || !left.current) return;
    const { last, snap } = left.current;
    left.current = null;
    focusOn(go(last, true));
    // Safari takes this for the Tab key, for which the drawer opens fully (ui/Sheet.tsx): it stays as it was.
    useApp.getState().setSnap(snap);
  }, [open]);
  return (
    <figure className="photos">
      <div className="gallery" role="group" aria-label={t("Photos")}>
        <div className="gstrip" ref={strip} onScroll={onScroll} onKeyDown={onKey}>
          {all.map((a, i) => (
            <button
              key={a}
              type="button"
              className="gpic"
              aria-haspopup="dialog"
              tabIndex={i === shown ? 0 : -1}
              onClick={(e) => {
                e.currentTarget.parentElement!.toggleAttribute("data-tapped", e.detail > 0); // (0: a key)
                setOpen(true);
              }}
            >
              <Pic p={p} a={a} eager={i <= at + 1} alt={count > 1 ? `${name}. ${position(i)}` : name} />
            </button>
          ))}
        </div>
        <BeforeAndAfter at={shown} count={count} go={go} />
        {count > 1 && count <= MOST_DOTS && (
          <div className="gdots">
            {all.map((a, i) => (
              <button key={a} type="button" aria-label={position(i)} aria-current={i === shown} onClick={() => go(i)} />
            ))}
          </div>
        )}
        {count > MOST_DOTS && (
          <div className="gcount" aria-hidden="true">
            {shown + 1}/{count}
          </div>
        )}
      </div>
      {creditOf(p, all[shown]) && (
        <figcaption className="credit" id="credit">
          <CreditText p={p} a={all[shown]} />
        </figcaption>
      )}
      {open && <PhotoViewer p={p} name={name} all={all} start={shown} small={small} onClose={onClose} />}
    </figure>
  );
}
