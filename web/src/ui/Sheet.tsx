// The bottom sheet that holds every screen on a phone: drag or tap its header to move between closed, half and full;
// on a wide screen it is a side panel. By keyboard: the handle is a button (Enter, arrows, Home, End), and the focus follows
// the screens (lib/focus.ts).
import { t } from "../i18n";
import { useFocusOnView } from "../lib/focus";
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { useApp } from "../data/store";
import { isWide, setSheetVisible, useWide, visFor } from "../lib/layout";

/** A tap on the handle or the header: closed → half → full → half. */
const cycle = () => {
  const s = useApp.getState();
  s.setSnap(s.snap === 0 ? 1 : s.snap === 1 ? 2 : 1);
};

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
  const headEl = useRef<HTMLDivElement>(null);
  const sc = useRef<HTMLDivElement>(null);
  const snap = useApp((s) => s.snap);
  const wide = useWide();
  const closedRef = useRef(30);

  // The sheet's height only changes on resize: measure it then, not on every touch move (that forced a layout each time).
  const hRef = useRef(0);
  const sheetH = () =>
    hRef.current || (hRef.current = sheet.current?.getBoundingClientRect().height || innerHeight * 0.9);
  const appEl = () => document.getElementById("app") || document.documentElement;
  const applyVis = (v: number) => {
    const el = sheet.current!;
    const H = sheetH();
    const C = closedRef.current;
    const app = appEl();
    v = Math.min(Math.max(v, C), H);
    el.classList.toggle("closed", v <= C + 4);
    el.classList.toggle("tall", v > innerHeight - 130);
    el.style.setProperty("--ty", H - v + "px");
    app.style.setProperty("--vis", v + "px");
    app.classList.toggle("sheet-high", v > innerHeight * 0.7);
    app.classList.toggle("sheet-low", v <= C + 4);
    setSheetVisible(v);
  };
  const setH = (n: number) => {
    if (isWide()) {
      // (also a tablet that was turned: nothing of the drawer may stay behind)
      const el = sheet.current!;
      setSheetVisible(0);
      el.style.removeProperty("--ty");
      el.classList.remove("closed", "tall");
      appEl().classList.remove("sheet-high", "sheet-low");
      if (sc.current) sc.current.style.touchAction = "";
      return;
    }
    // Closed, only the handle shows, above the strip that a phone keeps for its own swipe up.
    closedRef.current =
      Math.max(30, Math.round(grab.current?.offsetHeight || 30)) +
      (parseFloat(getComputedStyle(sheet.current!).paddingBottom) || 0);
    if (sc.current) sc.current.style.touchAction = n >= 2 ? "pan-y" : "none";
    applyVis(visFor(n, sheetH(), closedRef.current));
  };
  useLayoutEffect(() => {
    setH(snap);
  }, [snap]);
  useEffect(() => {
    const r = () => {
      hRef.current = 0;
      setH(useApp.getState().snap);
    };
    addEventListener("resize", r);
    return () => removeEventListener("resize", r);
  }, []);
  // The Tab key moved to something below the edge of the screen: bring the drawer up.
  useEffect(() => {
    const el = sheet.current!;
    const on = (e: FocusEvent) => {
      const x = e.target as HTMLElement;
      if (
        !isWide() &&
        useApp.getState().snap === 1 &&
        x.matches(":focus-visible") &&
        x.getBoundingClientRect().bottom > innerHeight
      )
        useApp.getState().setSnap(2);
    };
    el.addEventListener("focusin", on);
    return () => el.removeEventListener("focusin", on);
  }, []);
  // Each view starts at the top, except the list, which comes back where you left it.
  const pos = useRef<Record<string, number>>({});
  const keyRef = useRef(scrollKey);
  useLayoutEffect(() => {
    keyRef.current = scrollKey;
    if (sc.current) sc.current.scrollTop = scrollKey === "list" ? pos.current.list || 0 : 0;
  }, [scrollKey]);
  useEffect(() => {
    const el = sc.current!;
    const on = () => {
      pos.current[keyRef.current] = el.scrollTop;
    };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);
  useFocusOnView(scrollKey, sheet);

  useEffect(() => {
    const el = sheet.current!;
    const list = sc.current!;
    const g = grab.current!;
    const h = headEl.current!;
    type Track = {
      id?: number;
      x0: number;
      y0: number;
      lastY: number;
      lastT: number;
      vel: number;
      v0: number;
      drag: boolean;
      inHead?: boolean;
      target?: Element;
      top?: boolean;
      done?: boolean;
    };
    let st: Track | null = null;
    let t: Track | null = null;
    let quiet = 0;
    let pressed = 0; // until then a click (on the handle: a click there) is only the end of a touch that has done its work
    const cur = () => sheetH() - (parseFloat(el.style.getPropertyValue("--ty")) || 0);
    const startDrag = () => {
      hRef.current = 0;
      el.classList.add("dragging");
      appEl().classList.add("sheet-dragging");
    };
    const track = (o: Track, y: number) => {
      const now = performance.now();
      o.vel = (y - o.lastY) / Math.max(1, now - o.lastT);
      if (now - o.lastT > 80) o.vel *= 0.5;
      o.lastY = y;
      o.lastT = now;
      pendingV = o.v0 - (y - o.y0);
      if (!raf)
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (pendingV !== null) applyVis(pendingV);
          pendingV = null;
        });
    };
    let raf = 0;
    let pendingV: number | null = null;
    const settle = (vel: number) => {
      if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
        if (pendingV !== null) applyVis(pendingV);
        pendingV = null;
      }
      el.classList.remove("dragging");
      appEl().classList.remove("sheet-dragging");
      const v = cur();
      const vs = [0, 1, 2].map((n) => visFor(n, sheetH(), closedRef.current));
      let n: number;
      if (vel < -0.35) {
        const i = vs.findIndex((x) => x > v + 8);
        n = i < 0 ? 2 : i;
      } else if (vel > 0.35) {
        let i = vs.length - 1;
        while (i > 0 && vs[i] >= v - 8) i--;
        n = i;
      } else n = vs.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(vs[b] - v) ? i : b), 0);
      const s = useApp.getState();
      if (s.snap === n) setH(n);
      else s.setSnap(n);
    };
    const down = (e: PointerEvent) => {
      quiet = pressed = 0; // a new touch
      if (isWide() || e.button > 0 || st) return;
      const target = e.target as Element;
      if (target.closest("input,select,textarea,.menu")) return;
      const inHead = g.contains(target) || h.contains(target);
      if (!inHead && useApp.getState().snap >= 2) return;
      st = {
        id: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        lastY: e.clientY,
        lastT: performance.now(),
        vel: 0,
        v0: cur(),
        drag: false,
        inHead,
        target,
      };
    };
    const move = (e: PointerEvent) => {
      if (!st || e.pointerId !== st.id) return;
      const dy = e.clientY - st.y0;
      if (!st.drag) {
        if (Math.abs(dy) < 6 && Math.abs(e.clientX - st.x0) < 6) return;
        if (Math.abs(e.clientX - st.x0) > Math.abs(dy) * 1.2) {
          st = null;
          return;
        }
        st.drag = true;
        st.y0 = e.clientY;
        st.lastY = e.clientY;
        st.v0 = cur();
        startDrag();
        try {
          el.setPointerCapture(e.pointerId);
        } catch {}
      }
      if (e.cancelable) e.preventDefault();
      track(st, e.clientY);
    };
    const up = (e: PointerEvent) => {
      if (!st || e.pointerId !== st.id) return;
      const o = st;
      st = null;
      if (o.drag) {
        quiet = performance.now() + 400;
        settle(e.type === "pointercancel" ? 0 : o.vel);
        return;
      }
      // (The handle is a button, but not every tap makes a click: a browser swallows the one right after a fling.)
      if (
        e.type === "pointerup" &&
        o.inHead &&
        (o.target!.closest("#handle") || !o.target!.closest("button,a,label"))
      ) {
        pressed = performance.now() + 400;
        cycle();
      }
    };
    const click = (e: MouseEvent) => {
      if (performance.now() < ((e.target as Element).closest("#handle") ? Math.max(quiet, pressed) : quiet)) {
        quiet = pressed = 0;
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const ts = (e: TouchEvent) => {
      t = null;
      if (isWide() || useApp.getState().snap < 2 || e.touches.length > 1) return;
      const y = e.touches[0].clientY;
      t = {
        top: list.scrollTop <= 0,
        x0: 0,
        y0: y,
        lastY: y,
        lastT: performance.now(),
        vel: 0,
        v0: cur(),
        drag: false,
        done: false,
      };
    };
    const tm = (e: TouchEvent) => {
      if (!t) return;
      const y = e.touches[0].clientY;
      const dy = y - t.y0;
      if (!t.done) {
        if (dy === 0) return;
        t.done = true;
        if (t.top && dy > 0 && list.scrollTop <= 0) {
          t.drag = true;
          t.y0 = y;
          t.lastY = y;
          startDrag();
        } else {
          t = null;
          return;
        }
      }
      if (t.drag) {
        if (e.cancelable) e.preventDefault();
        track(t, y);
      }
    };
    const te = () => {
      if (t && t.drag) {
        quiet = performance.now() + 400;
        settle(t.vel);
      }
      t = null;
    };
    el.addEventListener("pointerdown", down);
    addEventListener("pointermove", move, { passive: false });
    addEventListener("pointerup", up);
    addEventListener("pointercancel", up);
    el.addEventListener("click", click, true);
    list.addEventListener("touchstart", ts, { passive: true });
    list.addEventListener("touchmove", tm, { passive: false });
    list.addEventListener("touchend", te);
    list.addEventListener("touchcancel", te);
    return () => {
      el.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      removeEventListener("pointercancel", up);
      el.removeEventListener("click", click, true);
      list.removeEventListener("touchstart", ts);
      list.removeEventListener("touchmove", tm);
      list.removeEventListener("touchend", te);
      list.removeEventListener("touchcancel", te);
    };
  }, []);

  const keys = (e: ReactKeyboardEvent) => {
    const to = { ArrowUp: Math.min(2, snap + 1), ArrowDown: Math.max(0, snap - 1), Home: 2, End: 0 }[e.key];
    if (to === undefined || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    useApp.getState().setSnap(to);
  };
  const shut = snap === 0 && !wide; // what is off the screen is out of reach for the keyboard and screen readers too
  return (
    <section className="sheet" id="sheet" ref={sheet} aria-label={scrollKey === "list" ? t("Places") : t("Panel")}>
      <div className="grab" id="grab" ref={grab}>
        <button
          type="button"
          className="handle"
          id="handle"
          aria-expanded={snap > 0}
          onClick={cycle}
          onKeyDown={keys}
          aria-label={
            snap === 0
              ? t("Panel closed: open it")
              : snap === 1
                ? t("Panel half open: make it full")
                : t("Panel full: make it smaller")
          }
        >
          <span />
        </button>
        {badge}
      </div>
      <div className="sheethead" id="sheethead" ref={headEl} inert={shut}>
        {head}
      </div>
      <div className="scroll" id="scroll" ref={sc} inert={shut}>
        {children}
      </div>
    </section>
  );
}
