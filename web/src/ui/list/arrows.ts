// The arrow keys beside the map: ↑ and ↓ go from card to card in the list, and with a place open to the one before or after
// it there. Not where they have work of their own: in a field, a menu, a row of choices, on the map. (The search leads to
// the first card itself: TopBar.tsx.)
import { useEffect, useRef } from "react";
import { useApp } from "../../data/store";
import { isWide } from "../../lib/layout";
import { inParts, useIsOver, type Row } from "../../lib/visible";

/** What uses the arrow keys itself, or lies over the list. (What has handled one says so: defaultPrevented.) */
const THEIRS = "input,select,textarea,[contenteditable],[role=radio],[role=tab],.menu,#map";

/** The next card gets the focus, and is scrolled to. From elsewhere: the first one that shows. */
function nextCard(by: 1 | -1) {
  const list = document.getElementById("scroll");
  const cards = [...(list?.querySelectorAll<HTMLElement>(".card[data-id]") ?? [])];
  const at = cards.indexOf(document.activeElement as HTMLElement);
  if (at >= 0) cards[at + by]?.focus();
  else {
    const top = list!.getBoundingClientRect().top;
    cards.find((card) => card.getBoundingClientRect().top >= top)?.focus();
  }
  return cards.length > 0;
}
/** The place before or after the open one, in the order of the list. isHeld: the key is held down, and one press is one
 *  place. Answers whether the open one is in the list: else the key does what it always does. */
function nextPlace(rows: Row[], over: boolean, by: 1 | -1, isHeld: boolean) {
  const { sel, q, filters, today, doneOpen, openDetail } = useApp.getState();
  const { open, done } = inParts(rows, { q, day: filters.day, today, over });
  const ids = [...open, ...(doneOpen ? done : [])].map(([id]) => id);
  const at = ids.indexOf(sel || "");
  const next = at < 0 || isHeld ? undefined : ids[at + by];
  if (next) openDetail(next);
  return at >= 0;
}

/** rows: the places of the list. */
export function useArrows(rows: Row[]) {
  const over = useIsOver();
  const now = useRef({ rows, over });
  now.current = { rows, over };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const by = ({ ArrowDown: 1, ArrowUp: -1 } as const)[e.key];
      if (!by || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !isWide()) return;
      const { view, picking } = useApp.getState();
      if (picking || (e.target as Element).closest?.(THEIRS) || document.querySelector("dialog[open]")) return;
      const { rows, over } = now.current;
      const done = view === "list" ? nextCard(by) : view === "detail" && nextPlace(rows, over, by, e.repeat);
      if (done) e.preventDefault(); // (or the list scrolls as well)
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);
}
