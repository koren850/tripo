// The bottom sheet that holds every screen on a phone: drag or tap its header to move between closed, half and full;
// on a wide screen it is a side panel.
import { t } from "../i18n";
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { useApp } from "../data/store";
import { isWide, setSheetVisible, visFor } from "../lib/layout";

/* Bottom sheet on phones (left panel on wide screens). Moved with transform (GPU). Snaps: closed (thin handle) / half / full.
   Drag the handle or header any time, or anywhere on the sheet while it is not full; when full the list scrolls natively and
   pulling down at the top drags the sheet. Fast flicks jump a snap. A tap on the header cycles closed → half → full → half. */
export default function Sheet({ head, children, scrollKey, badge }: { head: ReactNode; children: ReactNode; scrollKey: string; badge?: ReactNode }) {
  const sheet = useRef<HTMLElement>(null), grab = useRef<HTMLDivElement>(null), headEl = useRef<HTMLDivElement>(null), sc = useRef<HTMLDivElement>(null);
  const snap = useApp((s) => s.snap);
  const closedRef = useRef(30);

  // The sheet's height only changes on resize: measure it then, not on every touch move (that forced a layout each time).
  const hRef = useRef(0);
  const sheetH = () => hRef.current || (hRef.current = sheet.current?.getBoundingClientRect().height || innerHeight * 0.9);
  const appEl = () => document.getElementById("app") || document.documentElement;
  const applyVis = (v: number) => {
    const el = sheet.current!, H = sheetH(), C = closedRef.current, app = appEl();
    v = Math.min(Math.max(v, C), H);
    el.classList.toggle("closed", v <= C + 4);
    el.classList.toggle("tall", v > innerHeight - 130);
    el.style.setProperty("--ty", H - v + "px");
    app.style.setProperty("--vis", v + "px");
    app.classList.toggle("sheet-high", v > innerHeight * 0.7);
    setSheetVisible(v);
  };
  const setH = (n: number) => {
    if (isWide()) { setSheetVisible(0); return; }
    closedRef.current = Math.max(30, Math.round(grab.current?.offsetHeight || 30));
    if (sc.current) sc.current.style.touchAction = n >= 2 ? "pan-y" : "none";
    applyVis(visFor(n, sheetH(), closedRef.current));
  };
  useLayoutEffect(() => { setH(snap); }, [snap]);
  useEffect(() => {
    const r = () => { hRef.current = 0; isWide() ? sheet.current?.style.removeProperty("--ty") : setH(useApp.getState().snap); };
    addEventListener("resize", r); return () => removeEventListener("resize", r);
  }, []);
  // Each view starts at the top, except the list, which comes back where you left it.
  const pos = useRef<Record<string, number>>({}), keyRef = useRef(scrollKey);
  useLayoutEffect(() => {
    keyRef.current = scrollKey;
    if (sc.current) sc.current.scrollTop = scrollKey === "list" ? pos.current.list || 0 : 0;
  }, [scrollKey]);
  useEffect(() => {
    const el = sc.current!, on = () => { pos.current[keyRef.current] = el.scrollTop; };
    el.addEventListener("scroll", on, { passive: true });
    return () => el.removeEventListener("scroll", on);
  }, []);

  useEffect(() => {
    const el = sheet.current!, list = sc.current!, g = grab.current!, h = headEl.current!;
    type Track = { id?: number; x0: number; y0: number; lastY: number; lastT: number; vel: number; v0: number; drag: boolean; inHead?: boolean; target?: Element; top?: boolean; done?: boolean };
    let st: Track | null = null, t: Track | null = null, suppress = false;
    const cur = () => sheetH() - (parseFloat(el.style.getPropertyValue("--ty")) || 0);
    const startDrag = () => { hRef.current = 0; el.classList.add("dragging"); appEl().classList.add("sheet-dragging"); };
    const track = (o: Track, y: number) => {
      const now = performance.now();
      o.vel = (y - o.lastY) / Math.max(1, now - o.lastT); if (now - o.lastT > 80) o.vel *= 0.5;
      o.lastY = y; o.lastT = now;
      pendingV = o.v0 - (y - o.y0);
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; if (pendingV !== null) applyVis(pendingV); pendingV = null; });
    };
    let raf = 0, pendingV: number | null = null;
    const settle = (vel: number) => {
      if (raf) { cancelAnimationFrame(raf); raf = 0; if (pendingV !== null) applyVis(pendingV); pendingV = null; }
      el.classList.remove("dragging"); appEl().classList.remove("sheet-dragging");
      const v = cur(), vs = [0, 1, 2].map((n) => visFor(n, sheetH(), closedRef.current));
      let n: number;
      if (vel < -0.35) { const i = vs.findIndex((x) => x > v + 8); n = i < 0 ? 2 : i; }
      else if (vel > 0.35) { let i = vs.length - 1; while (i > 0 && vs[i] >= v - 8) i--; n = i; }
      else n = vs.reduce((b, x, i) => (Math.abs(x - v) < Math.abs(vs[b] - v) ? i : b), 0);
      const s = useApp.getState();
      if (s.snap === n) setH(n); else s.setSnap(n);
    };
    const down = (e: PointerEvent) => {
      if (isWide() || e.button > 0 || st) return;
      const target = e.target as Element;
      if (target.closest("input,select,textarea,.menu")) return;
      const inHead = g.contains(target) || h.contains(target);
      if (!inHead && useApp.getState().snap >= 2) return;
      st = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lastY: e.clientY, lastT: performance.now(), vel: 0, v0: cur(), drag: false, inHead, target };
    };
    const move = (e: PointerEvent) => {
      if (!st || e.pointerId !== st.id) return;
      const dy = e.clientY - st.y0;
      if (!st.drag) {
        if (Math.abs(dy) < 6 && Math.abs(e.clientX - st.x0) < 6) return;
        if (Math.abs(e.clientX - st.x0) > Math.abs(dy) * 1.2) { st = null; return; }
        st.drag = true; st.y0 = e.clientY; st.lastY = e.clientY; st.v0 = cur(); startDrag();
        try { el.setPointerCapture(e.pointerId); } catch {}
      }
      if (e.cancelable) e.preventDefault();
      track(st, e.clientY);
    };
    const up = (e: PointerEvent) => {
      if (!st || e.pointerId !== st.id) return;
      const o = st; st = null;
      if (o.drag) { suppress = true; setTimeout(() => (suppress = false), 400); settle(e.type === "pointercancel" ? 0 : o.vel); return; }
      if (e.type === "pointerup" && o.inHead && !o.target!.closest("button,a,label")) {
        const s = useApp.getState(); s.setSnap(s.snap === 0 ? 1 : s.snap === 1 ? 2 : 1);
      }
    };
    const click = (e: MouseEvent) => { if (suppress) { suppress = false; e.preventDefault(); e.stopPropagation(); } };
    const ts = (e: TouchEvent) => {
      t = null;
      if (isWide() || useApp.getState().snap < 2 || e.touches.length > 1) return;
      const y = e.touches[0].clientY;
      t = { top: list.scrollTop <= 0, x0: 0, y0: y, lastY: y, lastT: performance.now(), vel: 0, v0: cur(), drag: false, done: false };
    };
    const tm = (e: TouchEvent) => {
      if (!t) return;
      const y = e.touches[0].clientY, dy = y - t.y0;
      if (!t.done) {
        if (dy === 0) return;
        t.done = true;
        if (t.top && dy > 0 && list.scrollTop <= 0) { t.drag = true; t.y0 = y; t.lastY = y; startDrag(); } else { t = null; return; }
      }
      if (t.drag) { if (e.cancelable) e.preventDefault(); track(t, y); }
    };
    const te = () => { if (t && t.drag) { suppress = true; setTimeout(() => (suppress = false), 400); settle(t.vel); } t = null; };
    el.addEventListener("pointerdown", down);
    addEventListener("pointermove", move, { passive: false });
    addEventListener("pointerup", up); addEventListener("pointercancel", up);
    el.addEventListener("click", click, true);
    list.addEventListener("touchstart", ts, { passive: true });
    list.addEventListener("touchmove", tm, { passive: false });
    list.addEventListener("touchend", te); list.addEventListener("touchcancel", te);
    return () => {
      el.removeEventListener("pointerdown", down);
      removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up);
      el.removeEventListener("click", click, true);
      list.removeEventListener("touchstart", ts); list.removeEventListener("touchmove", tm);
      list.removeEventListener("touchend", te); list.removeEventListener("touchcancel", te);
    };
  }, []);

  return (
    <section className="sheet" id="sheet" ref={sheet} aria-label={t("Places")}>
      <div className="grab" id="grab" ref={grab}><span />{badge}</div>
      <div className="sheethead" id="sheethead" ref={headEl}>{head}</div>
      <div className="scroll" id="scroll" ref={sc}>{children}</div>
      <div className="attrib">© Esri, HERE, Garmin, OpenStreetMap</div>
    </section>
  );
}
