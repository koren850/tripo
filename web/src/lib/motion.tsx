// How things come and go. They come by styles (the animations in styles/base.css); what React takes out of the page fades
// here, as a copy that nobody can press or hear. Only opacity and position are moved, and nothing waits for it. For who
// asked the device for less motion, nothing moves.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { still } from "./layout";

// The same times and curve in the styles: styles/tokens.css (--leave, --state, --move, --ease).
const LEAVE_MS = 100;
export const STATE_MS = 160;
export const MOVE_MS = 240;
export const EASE = "cubic-bezier(0.2, 0.85, 0.25, 1)";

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
  if (!still()) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MOVE_MS, easing: "ease-out" });
};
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

/** Another screen is shown in these elements: it comes softly. It is there at once, for a finger and for the focus (which
 *  goes only to what shows, so it doesn't start from nothing). */
export function comeIn(...elements: (HTMLElement | null)[]) {
  if (still()) return;
  for (const el of elements)
    el?.animate(
      [
        { opacity: 0.3, transform: "translateY(5px)" },
        { opacity: 1, transform: "none" },
      ],
      { duration: STATE_MS, easing: "ease-out" },
    );
}
