// A row of chips that is longer than the screen. A finger pushes it sideways. With a mouse the wheel does, and an arrow
// shows at each end that has more.
import { useEffect, useRef, useState, type FocusEvent, type ReactNode, type WheelEvent } from "react";
import { still } from "../../lib/layout";

const WITH_MOUSE = "(hover: hover) and (pointer: fine)";
/** One line of a wheel that counts in lines, in pixels. */
const LINE = 16;
/** Sideways, towards the end of the row (negative: its start), in either reading direction. */
const push = (row: HTMLElement, pixels: number, behavior: ScrollBehavior) =>
  row.scrollBy({ left: getComputedStyle(row).direction === "rtl" ? -pixels : pixels, behavior });

/** Whether there is more before and after what shows. Only asked with a mouse: it measures the row. */
function useMore(children: ReactNode) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ before: false, after: false });
  const look = () => {
    const el = row.current;
    if (!el || !matchMedia(WITH_MOUSE).matches) return;
    const at = Math.abs(el.scrollLeft); // (from right to left it counts down from 0)
    const before = at > 4;
    const after = at < el.scrollWidth - el.clientWidth - 4;
    setMore((was) => (was.before === before && was.after === after ? was : { before, after }));
  };
  useEffect(look, [children]);
  useEffect(() => {
    const el = row.current!;
    const size = new ResizeObserver(look);
    size.observe(el);
    el.addEventListener("scroll", look, { passive: true });
    return () => {
      size.disconnect();
      el.removeEventListener("scroll", look);
    };
  }, []);
  return { row, more };
}

/** The row. id, label: of the chips themselves; second: it is the row under the first one. */
export function ChipRow({
  id,
  label,
  second,
  children,
}: {
  id: string;
  label: string;
  second?: boolean;
  children: ReactNode;
}) {
  const { row, more } = useMore(children);
  const onWheel = (e: WheelEvent) => {
    if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return; // it goes sideways already
    push(e.currentTarget as HTMLElement, e.deltaY * (e.deltaMode ? LINE : 1), "auto");
  };
  // The Tab key came to a chip: browsers leave one near the end half under the arrow. (Not for a press with the mouse: the
  // chip would move away from under it.)
  const onFocus = ({ target }: FocusEvent) => {
    if (target.matches(":focus-visible")) target.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  // The arrows are for the mouse alone: the Tab key and a screen reader go through the chips.
  const arrow = (end: "before" | "after", sign: string, pixels: number) =>
    more[end] && (
      <button
        type="button"
        className={`chipmore ${end}`}
        tabIndex={-1}
        aria-hidden="true"
        onClick={() => push(row.current!, pixels * row.current!.clientWidth, still() ? "auto" : "smooth")}
      >
        {sign}
      </button>
    );
  return (
    <div className={`chiprow${second ? " row2" : ""}`}>
      <div className="chips" id={id} role="toolbar" aria-label={label} ref={row} onWheel={onWheel} onFocus={onFocus}>
        {children}
      </div>
      {arrow("before", "‹", -0.7)}
      {arrow("after", "›", 0.7)}
    </div>
  );
}
