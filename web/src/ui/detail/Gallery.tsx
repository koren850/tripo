// The photos on a place's page: the main one, then the others, swiped sideways, or with the buttons and the arrow keys. A
// press opens the one that shows over the whole screen (PhotoViewer.tsx).
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useApp } from "../../data/store";
import { useT } from "../../i18n";
import { creditOf, galleryOf, type Place } from "../../lib/places";
import { Progress } from "../add/parts";
import { CatIcon, Icon, named } from "../icons";
import { addPhoto, added, forgetProblem, mayAddNow, roomFor, useAdding } from "./addPhoto";
import { PhotoViewer } from "./PhotoViewer";
import { BeforeAndAfter, CreditText, Pic, fill, useStrip } from "./photos";

/** More photos than this are counted ("3/12"), and not shown as dots: a dot needs room for a finger. */
const MOST_DOTS = 8;

/** All photos of a place, the main one first. */
function photosOf(p: Place) {
  const main = typeof p.img === "string" && p.img.startsWith("asset:") ? [p.img] : [];
  return [...new Set([...main, ...galleryOf(p)])];
}
/** Whether a place has a photo. */
export const hasPhoto = (p: Place) => photosOf(p).length > 0;

/** The photos of a place, with who made the one that shows. Only that one and the next load; each shows its small version
 *  until the full one arrives. canAdd: this person may add one, which goes from the phone's own list of photos straight to
 *  the place (addPhoto.ts). */
export function Gallery({ id, p, name, canAdd }: { id: string; p: Place; name: string; canAdd: boolean }) {
  const t = useT();
  const adding = useAdding((s) => s[id]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => () => forgetProblem(id), []);
  const all = photosOf(p);
  if (!all.length && !canAdd) return null;
  const choose = () => {
    if (mayAddNow(id)) input.current?.click();
  };
  const preview = adding?.preview && (
    // (a file that isn't a picture shows nothing: the upload says what is wrong with it)
    <img src={adding.preview} alt="" onError={(e) => (e.currentTarget.hidden = true)} />
  );
  return (
    <>
      {all.length > 0 && (
        <Photos p={p} name={name} all={all}>
          {canAdd && roomFor(p) && (
            <button
              type="button"
              className="gadd"
              id="addPhoto"
              {...named(t("Add a photo"))}
              aria-disabled={!!preview}
              onClick={choose}
            >
              <Icon n="plus" size={22} sw={2.4} />
            </button>
          )}
        </Photos>
      )}
      {!all.length && preview && <div className="gcoming">{preview}</div>}
      {!all.length && !preview && (
        <button type="button" className="addphoto" id="addPhoto" onClick={choose}>
          <span style={fill(p.cat)}>
            <CatIcon c={p.cat} />
          </span>
          {t("Add a photo")}
        </button>
      )}
      {canAdd && (
        <div className="addsay">
          {all.length > 0 && preview}
          <Progress id="addPhotoMsg" text={adding?.text || ""} failed={adding?.failed} />
          <input
            ref={input}
            id="photoFile"
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = ""; // so that the same photo can be chosen again
              if (file) addPhoto(id, file);
            }}
          />
        </div>
      )}
    </>
  );
}

/** The photos on a place's page, as a strip to swipe; pressing one opens it over the whole screen. children: a button that lies on
 *  them. */
function Photos({ p, name, all, children }: { p: Place; name: string; all: string[]; children: ReactNode }) {
  const t = useT();
  const count = all.length;
  const { at, strip, onScroll, go, keyTo } = useStrip(count);
  const [open, setOpen] = useState(false);
  const shown = Math.min(at, count - 1); // (one may have been taken away meanwhile)
  const position = (i: number) => t("Photo {n} of {total}", { n: String(i + 1), total: String(count) });
  const focusOn = (i: number) => (strip.current?.children[i] as HTMLElement).focus({ preventScroll: true });

  // One that was just added from here shows at once.
  useEffect(() => {
    const at = all.indexOf(added.photo);
    if (at < 0) return;
    added.photo = "";
    go(at);
  }, [all.join()]);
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
        {children}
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
