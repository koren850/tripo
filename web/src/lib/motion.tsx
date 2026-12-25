// How things come and go. They come by styles (the animations in styles/base.css); what React takes out of the page fades
// here, as a copy that nobody can press or hear. Only opacity and position are moved, and nothing waits for it. For who
// asked the device for less motion, nothing moves.
import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { still } from "./layout";

const GOES_MS = 100;
const COMES_MS = 160;

/** Leaves a picture of this element where it stands, which fades away. */
function fadeAway(el: HTMLElement) {
  const { left, top, width, height } = el.getBoundingClientRect();
  if (still() || document.hidden || !width) return;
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
  document.body.append(copy);
  copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: GOES_MS, fill: "forwards" });
  setTimeout(() => copy.remove(), GOES_MS);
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
      { duration: COMES_MS, easing: "ease-out" },
    );
}
