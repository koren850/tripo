// The cards of a list, in portions. A trip can have 1,500 places, and to draw them all at once stops a phone for seconds:
// so what is on the screen is drawn at once, with a screen more above and below it, and the rest while nothing else is to
// be done. Until then a gap of the same height stands for it. Back on the list, the cards that were on the screen are there
// at once, where they were.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { cardToFocus } from "../../lib/focus";
import { comeInTurn } from "../../lib/motion";
import type { Row } from "../../lib/visible";

/** Cards in a portion: on a phone about two screens. */
const SIZE = 16;
/** So many portions at a time while the phone has nothing else to do. */
const AHEAD = 2;
/** Between two cards, in pixels: --s-2, the gap of .list, which a large screen has larger (styles/desktop.css). */
const between = () => Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--s-2")) || 8;
/** The height of a card before one has been measured. */
const CARD = 98;

/** What was on the screen when a list was left, to have it back. heights: of the portions, in pixels. */
type Left = { asked: string; near: number[]; heights: Map<number, number>; card: number };
const left = new Map<string, Left>();

/** Whether the browser is idle: then this is done, else a little later. Returns how to stop it. */
function whenIdle(work: () => void) {
  if (!("requestIdleCallback" in window)) {
    const timer = setTimeout(work, 60);
    return () => clearTimeout(timer);
  }
  const idle = requestIdleCallback(work, { timeout: 1000 });
  return () => cancelIdleCallback(idle);
}

/** name: which list this is. asked: what it answers (the category, the filters, the search): with another question it is
 *  another list, drawn from the start. */
export function Cards({
  name,
  id,
  asked,
  rows,
  card,
}: {
  name: string;
  id?: string;
  asked: string;
  rows: Row[];
  card: (row: Row) => ReactNode;
}) {
  const list = useRef<HTMLDivElement>(null);
  const [BETWEEN] = useState(between);
  const first = (): { asked: string; drawn: Set<number> } => {
    const before = left.get(name);
    const drawn = new Set(before?.asked === asked ? before.near : [0]);
    // (the arrow keys may have led to a place far from there: its card is about to get the focus)
    const at = rows.findIndex(([place]) => place === cardToFocus());
    if (at >= 0) drawn.add(Math.floor(at / SIZE));
    return { asked, drawn };
  };
  const [state, setState] = useState(first);
  // Another question: from the start, in this same drawing.
  const now = state.asked === asked ? state : { asked, drawn: new Set([0]) };
  if (now !== state) setState(now);
  const { drawn } = now;
  const count = Math.ceil(rows.length / SIZE);
  const known = useRef<Left>(null!);
  if (known.current?.asked !== asked) {
    const before = left.get(name);
    known.current = before?.asked === asked ? before : { asked, near: [0], heights: new Map(), card: CARD };
    left.set(name, known.current);
  }
  const heightOf = (portion: number) =>
    known.current.heights.get(portion) ?? Math.min(SIZE, rows.length - portion * SIZE) * (known.current.card + BETWEEN);

  const draw = (portions: number[]) =>
    setState((s) => (s.asked === asked ? { asked, drawn: new Set([...s.drawn, ...portions]) } : s));
  /** Draws what has come near the screen, and notes what is there now. */
  const look = () => {
    const box = list.current;
    if (!box || !rows.length) return;
    const near: number[] = [];
    const missing: number[] = [];
    let bottom = box.getBoundingClientRect().top;
    const starts = startsOf(box);
    for (let i = 0; i < count; i++) {
      const start = starts.get(i);
      const next = starts.get(i + 1);
      if (start && next) known.current.heights.set(i, next - start);
      const top = start ?? bottom;
      bottom = top + heightOf(i);
      if (bottom < -innerHeight || top > 2 * innerHeight) continue;
      near.push(i);
      if (!drawn.has(i)) missing.push(i);
    }
    known.current.near = near;
    const { heights } = known.current;
    if (heights.size)
      known.current.card = [...heights.values()].reduce((a, b) => a + b) / heights.size / SIZE - BETWEEN;
    if (missing.length) draw(missing);
  };
  /** Where the drawn portions begin on the screen. */
  const startsOf = (box: HTMLElement) => {
    const starts = new Map<number, number>();
    let child = 0;
    for (let i = 0; i < count; i++) {
      const part = box.children[child];
      if (part) starts.set(i, part.getBoundingClientRect().top);
      child += drawn.has(i) ? SIZE : 1;
      while (!drawn.has(i) && i + 1 < count && !drawn.has(i + 1)) i++; // (one gap for all of them)
    }
    return starts;
  };

  const lookNow = useRef(look);
  lookNow.current = look;
  const whole = drawn.size >= count;
  useLayoutEffect(() => lookNow.current(), [now, rows]);
  // Another question: the cards of the new list come one after another. (Not at each letter that is typed.)
  const shown = useRef(asked);
  useLayoutEffect(() => {
    if (shown.current === asked) return;
    shown.current = asked;
    if (list.current && !document.activeElement?.matches("input")) comeInTurn(list.current);
  }, [asked]);
  useEffect(() => {
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => lookNow.current());
    };
    const scroller = list.current?.closest("#scroll");
    scroller?.addEventListener("scroll", soon, { passive: true });
    addEventListener("resize", soon);
    return () => {
      cancelAnimationFrame(frame);
      scroller?.removeEventListener("scroll", soon);
      removeEventListener("resize", soon);
    };
  }, []);
  useEffect(() => {
    if (whole) return;
    return whenIdle(() => {
      const rest: number[] = [];
      for (let i = 0; i < count && rest.length < AHEAD; i++) if (!drawn.has(i)) rest.push(i);
      draw(rest);
    });
  }, [now, count]);

  const parts: ReactNode[] = [];
  for (let i = 0; i < count; i++) {
    if (drawn.has(i)) {
      parts.push(
        ...rows.slice(i * SIZE, (i + 1) * SIZE).map((row, j) => (
          <div key={row[0]} role="listitem" aria-setsize={rows.length} aria-posinset={i * SIZE + j + 1}>
            {card(row)}
          </div>
        )),
      );
      continue;
    }
    const from = i;
    let height = heightOf(i);
    while (i + 1 < count && !drawn.has(i + 1)) height += heightOf(++i);
    parts.push(<div key={`gap ${from}`} data-gap="" style={{ height: height - BETWEEN }} />);
  }
  return (
    <div className="list" id={id} ref={list} role="list">
      {parts}
    </div>
  );
}
