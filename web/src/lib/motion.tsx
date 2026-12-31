// How things come and go. They come by styles (the animations in styles/base.css); what React takes out of the page fades
// here, as a copy that nobody can press or hear. Only opacity and position are moved, and nothing waits for it. For who
// asked the device for less motion, nothing moves.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { isWide, still } from "./layout";

// The same times and curve in the styles: styles/tokens.css (--leave, --state, --move, --ease).
const LEAVE_MS = 100;
export const STATE_MS = 160;
export const MOVE_MS = 240;
export const EASE = "cubic-bezier(0.2, 0.85, 0.25, 1)";
/** Nearly nothing. (Not 0: what doesn't show can't get the focus.) */
const SEEN = 0.01;

/** Leaves a picture of this element where it stands, which fades away. within: the class of what it stands in, for one whose
 *  styles depend on that. at: where it stood, when what is around it may have changed already. Answers with the picture and its fading, for who wants to do more with them. */
export function fadeAway(el: HTMLElement, within?: string, at = el.getBoundingClientRect()) {
  const { left, top, width, height } = at;
  if (still() || document.hidden || !width) return null;
  // (A div, also for a dialog: other parts look for an open one.)
  const copy = document.createElement("div");
  copy.className = `${el.className} going`;
  copy.append(...[...el.childNodes].map((child) => child.cloneNode(true)));
  for (const part of copy.querySelectorAll("[id]")) part.removeAttribute("id");
  copy.setAttribute("aria-hidden", "true");
  copy.setAttribute("inert", "");
  Object.assign(copy.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
    height: `${height}px`,
  });
  let out: HTMLElement = copy;
  if (within) {
    out = document.createElement("div");
    out.className = within;
    out.append(copy);
  }
  document.body.append(out);
  // What was scrolled is copied at its start.
  const parts = copy.querySelectorAll("*");
  el.querySelectorAll("*").forEach((was, i) => {
    if (was.scrollLeft) parts[i].scrollLeft = was.scrollLeft;
    if (was.scrollTop) parts[i].scrollTop = was.scrollTop;
  });
  copy.scrollTop = el.scrollTop;
  const { opacity } = getComputedStyle(el); // (it may still be on its way in)
  const fading = copy.animate([{ opacity }, { opacity: 0 }], { duration: LEAVE_MS, fill: "forwards" });
  fading.onfinish = () => out.remove();
  return { copy, fading };
}
/** What stands below this element moves aside for it when it comes, or up into its place when it goes. */
export function makeRoom(el: HTMLElement, comes: boolean) {
  const next = el.nextElementSibling as HTMLElement | null;
  if (still() || !next) return;
  const by = (next.offsetTop - el.offsetTop) * (comes ? -1 : 1);
  for (let part: Element | null = next; part; part = part.nextElementSibling)
    part.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: MOVE_MS, easing: EASE });
}
/** Something that is ready now shows softly. */
export const fadeIn = (el: Element) => {
  if (!still()) el.animate([{ opacity: SEEN }, { opacity: 1 }], { duration: MOVE_MS, easing: "ease-out" });
};
/** The mark of what is chosen moves from the one before to this one: both are drawn by the styles, as this pseudo-element.
 *  was: where the one before stands. */
export function slideFrom(was: Element | null, el: Element | null, pseudoElement: "::before" | "::after") {
  if (still() || !was || !el || was === el) return;
  const [a, b] = [was.getBoundingClientRect(), el.getBoundingClientRect()];
  if (!a.width || !b.width) return;
  const x = a.left + a.width / 2 - (b.left + b.width / 2);
  el.animate([{ transform: `translateX(${x}px) scaleX(${a.width / b.width})` }, { transform: "none" }], {
    duration: MOVE_MS,
    easing: EASE,
    pseudoElement,
  });
}
/** The first child of something that fades when it is taken away. (First: the others are still there then.) */
export function FadesAway({ of }: { of: RefObject<HTMLElement | null> }) {
  // React sets the parent's ref after a child's layout effects, and takes it away before their end: so it is noted between.
  const el = useRef<HTMLElement | null>(null);
  useEffect(() => {
    el.current = of.current;
  }, []);
  useLayoutEffect(
    () => () => {
      if (el.current?.isConnected) fadeAway(el.current);
    },
    [],
  );
  return null;
}

/* ---------- beside the map, with a mouse ---------- */
/** There a photo grows out of its small one. A phone hasn't that: it is slower, and a finger is quicker. */
const hasRoom = () => isWide() && matchMedia("(hover: hover) and (pointer: fine)").matches;

/** Where the small photo stood that was pressed, until the next screen is there. */
let from: DOMRect | null = null;
/** A press on this small photo opens its place: the large one there grows out of it. */
export function growFrom(photo: Element | null) {
  from = photo?.getBoundingClientRect() ?? null;
}
/** The large photo begins as the small one, a square of its middle, and opens to its own size. */
function grow(gallery: HTMLElement, small: DOMRect) {
  const { left, top, width, height } = gallery.getBoundingClientRect();
  if (!height || !small.height) return false;
  const scale = small.height / height;
  const side = Math.max(0, (width - small.width / scale) / 2);
  const x = small.left - left - side * scale;
  gallery.animate(
    [
      {
        transformOrigin: "0 0",
        transform: `translate(${x}px, ${small.top - top}px) scale(${scale})`,
        clipPath: `inset(0 ${side}px round ${10 / scale}px)`,
        zIndex: 4,
      },
      { transformOrigin: "0 0", transform: "none", clipPath: "inset(0 0 round 0px)", zIndex: 4 },
    ],
    { duration: 380, easing: EASE },
  );
  return true;
}

/** Another screen is shown in these elements: it comes softly. It is there at once, for a finger and for the focus (which
 *  goes only to what shows, so it doesn't start from nothing). */
export function comeIn(...elements: (HTMLElement | null)[]) {
  const photo = from;
  from = null;
  if (still()) return;
  if (hasRoom()) {
    const [head, body] = elements;
    head?.animate([{ opacity: SEEN }, { opacity: 1 }], { duration: MOVE_MS, easing: "ease-out" });
    if (!body) return;
    const gallery = body.querySelector<HTMLElement>(".gallery");
    const grown = photo && gallery && grow(gallery, photo) ? gallery : null;
    for (const part of body.children) if (!grown || !part.contains(grown)) fadeIn(part);
    return;
  }
  for (const el of elements)
    el?.animate(
      [
        { opacity: 0.3, transform: "translateY(5px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: STATE_MS, easing: "ease-out" },
    );
}
