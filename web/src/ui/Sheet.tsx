// The bottom sheet that holds every screen on a phone: drag or tap its header to move between closed, half and full;
// on a wide screen it is a side panel. By keyboard: the handle is a button (Enter, arrows, Home, End), and the focus follows
// the screens (lib/focus.ts). How high it stands is in sheet/position.ts, and the dragging in sheet/drag.ts.
import { t, tk } from "../i18n";
import { useFocusOnView } from "../lib/focus";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { useApp } from "../data/store";
import { SNAP, isWide, useWide } from "../lib/layout";
import { cycle, makeDraggable } from "./sheet/drag";
import { sheetPosition } from "./sheet/position";

/** What the handle says, for each position: closed, half and full. */
const HANDLE = [tk("Panel closed: open it"), tk("Panel half open: make it full"), tk("Panel full: make it smaller")];

/** Each view starts at the top, except the list, which comes back where you left it. */
function useScrollMemory(view: string, scroller: RefObject<HTMLElement | null>) {
  const tops = useRef<Record<string, number>>({});
  const shown = useRef(view);
  useLayoutEffect(() => {
    shown.current = view;
    if (scroller.current) scroller.current.scrollTop = view === "list" ? tops.current.list || 0 : 0;
  }, [view]);
  useEffect(() => {
    const el = scroller.current!;
    const onScroll = () => {
      tops.current[shown.current] = el.scrollTop;
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, []);
}

/** The Tab key moved to something below the edge of the screen: bring the drawer up. */
function useOpenForFocus(sheet: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = sheet.current!;
    const onFocus = (e: FocusEvent) => {
      const target = e.target as HTMLElement;
      if (
        !isWide() &&
        useApp.getState().snap === SNAP.half &&
        target.matches(":focus-visible") &&
        target.getBoundingClientRect().bottom > innerHeight
      )
        useApp.getState().setSnap(SNAP.full);
    };
    el.addEventListener("focusin", onFocus);
    return () => el.removeEventListener("focusin", onFocus);
  }, []);
}

/* Bottom sheet on phones (left panel on wide screens). Moved with transform (GPU). Snaps: closed (thin handle) / half / full.
   Drag the handle or header any time, or anywhere on the sheet while it is not full; when full the list scrolls natively and
   pulling down at the top drags the sheet. Fast flicks jump a snap. A tap on the header cycles closed → half → full → half. */
export default function Sheet({
  head,
  children,
  scrollKey,
  badge,
}: {
  head: ReactNode;
  children: ReactNode;
  scrollKey: string;
  badge?: ReactNode;
}) {
  const sheet = useRef<HTMLElement>(null);
  const grab = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const snap = useApp((s) => s.snap);
  const wide = useWide();
  const [position] = useState(() => sheetPosition(sheet, grab, scroller));

  useLayoutEffect(() => {
    position.moveTo(snap);
  }, [snap]);
  useEffect(() => {
    const onResize = () => {
      position.remeasure();
      position.moveTo(useApp.getState().snap);
    };
    addEventListener("resize", onResize);
    // What stands beside the handle can make its row higher (ui/frame/NotSaved.tsx), and all of that row shows when closed.
    const row = new ResizeObserver(() => {
      if (!sheet.current!.classList.contains("dragging")) position.moveTo(useApp.getState().snap);
    });
    row.observe(grab.current!);
    return () => {
      removeEventListener("resize", onResize);
      row.disconnect();
    };
  }, []);
  useOpenForFocus(sheet);
  useScrollMemory(scrollKey, scroller);
  useFocusOnView(scrollKey, sheet);
  useEffect(
    () =>
      makeDraggable(
        { sheet: sheet.current!, grab: grab.current!, head: heading.current!, list: scroller.current! },
        position,
      ),
    [],
  );

  const onHandleKey = (e: ReactKeyboardEvent) => {
    const to = {
      ArrowUp: Math.min(SNAP.full, snap + 1),
      ArrowDown: Math.max(SNAP.closed, snap - 1),
      Home: SNAP.full,
      End: SNAP.closed,
    }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    useApp.getState().setSnap(to);
  };
  const shut = snap === SNAP.closed && !wide; // what is off the screen is out of reach for the keyboard and screen readers too
  return (
    <main className="sheet" id="sheet" ref={sheet} aria-label={scrollKey === "list" ? t("Places") : t("Panel")}>
      <div className="grab" id="grab" ref={grab}>
        <button
          type="button"
          className="handle"
          id="handle"
          aria-expanded={snap > SNAP.closed}
          onClick={cycle}
          onKeyDown={onHandleKey}
          aria-label={t(HANDLE[snap])}
        >
          <span />
        </button>
        {badge}
      </div>
      <div className="sheethead" id="sheethead" ref={heading} inert={shut}>
        {head}
      </div>
      <div className="scroll" id="scroll" ref={scroller} inert={shut}>
        {children}
      </div>
    </main>
  );
}
