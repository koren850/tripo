// The short messages at the bottom ("Saved"), and where they and "Undo" stand: over the map's own buttons, or, where the
// drawer or large letters leave no room for that, at the bottom of the screen, above a Save bar.
import { useEffect, useLayoutEffect, useRef } from "react";
import { useApp } from "../../data/store";
import { isWide, sheetVisible } from "../../lib/layout";
import { FadesAway } from "../../lib/motion";

const GAP = 8;
/** How often it is looked again while a message shows: the drawer, the keyboard or a form may come meanwhile. */
const LOOK_MS = 200;

const one = (selector: string) => document.querySelector<HTMLElement>(selector);
/** How far something reaches up from the drawer it stands on. */
const reach = (selector: string) => {
  const el = one(selector);
  return el?.offsetHeight ? el.offsetHeight + (parseFloat(getComputedStyle(el).bottom) || 0) : 0;
};
/** How much of the drawer's lower end a form's Save bar takes, or the +. (On a low screen the bar is the end of the form: 0
 *  until that is on the screen.) */
function saveBar() {
  const bar = one("#scroll .formbar")?.getBoundingClientRect();
  const list = one("#scroll")!.getBoundingClientRect();
  if (bar && bar.top < list.bottom) return Math.min(bar.height, list.bottom - bar.top);
  return one("#addOver")?.offsetHeight || 0; // (the + over a full list, ui/list/Fab.tsx)
}
/** What the keyboard on the screen covers. */
function keyboard() {
  const seen = window.visualViewport;
  if (!seen || seen.scale > 1.01) return 0;
  const covered = innerHeight - seen.height - seen.offsetTop;
  return covered > 80 ? covered : 0;
}
/** Tells the styles (.toast and .undobar in base.css) what is in the way. */
function place() {
  const app = one("#app");
  if (!app || !one("#scroll")) return;
  const toast = one("#toast")?.offsetHeight || 0;
  const undo = one(".undobar")?.offsetHeight || 0;
  const pickbar = reach(".pickbar");
  let foot = Math.max(reach(".mapfoot"), isWide() ? 0 : reach(".fab"), pickbar);
  const free = app.clientHeight - sheetVisible() - (one(".top")?.getBoundingClientRect().bottom || 0);
  const needed = toast + undo + 3 * GAP;
  let low = free - foot < needed;
  if (low && (pickbar || isWide())) {
    foot = pickbar; // (its two buttons are what matters while a pin is put down)
    low = false;
  }
  app.classList.toggle("msg-low", low);
  const set = (name: string, pixels: number) => app.style.setProperty(name, `${Math.round(pixels)}px`);
  set("--foot", foot);
  set("--savebar", saveBar());
  set("--keyboard", keyboard());
  set("--undo", undo && undo + GAP);
  // One that has just come is where it belongs at once; only from then on it moves there.
  requestAnimationFrame(() => {
    for (const el of [one("#toast"), one(".undobar")]) {
      if (el?.offsetHeight) el.classList.add("rides"); // (asking for its height puts it there first)
    }
  });
}

function Toast({ text }: { text: string }) {
  const el = useRef<HTMLDivElement>(null);
  return (
    <div className="toast" id="toast" ref={el}>
      <FadesAway of={el} />
      {text}
    </div>
  );
}

/** The message that shows now. */
export function Messages() {
  const text = useApp((s) => s.toastMsg);
  const undo = useApp((s) => s.undo);
  useApp((s) => `${s.view} ${s.snap} ${s.steps} ${s.searching}`); // (what is in the way changes with these)
  useLayoutEffect(place);
  const some = !!(text || undo);
  useEffect(() => {
    if (!some) return;
    const timer = setInterval(place, LOOK_MS);
    return () => clearInterval(timer);
  }, [some]);
  return (
    // always there, so that a new message is read out
    <div id="messages" role="status">
      {text && <Toast key={text} text={text} />}
    </div>
  );
}
