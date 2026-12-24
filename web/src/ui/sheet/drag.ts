// Dragging the drawer with a finger or the mouse. By its handle or heading at any time (pointer events), or anywhere on it
// while it is not full. When it is full the list scrolls by itself, and pulling down at its top drags the drawer (touch
// events: only they can take a scroll over). A fast flick goes on to the next stop, a slow end to the nearest one.
import { useApp } from "../../data/store";
import { SNAP, isWide } from "../../lib/layout";
import { appElement, type SheetPosition } from "./position";

/** A finger on the drawer: where it was put down (startY, with so much of the drawer visible), and how fast it goes. */
type Gesture = {
  startY: number;
  startVisible: number;
  lastY: number;
  lastTime: number;
  speed: number; // pixels per millisecond, down is positive
  dragging: boolean;
};
type PointerGesture = Gesture & { id: number; startX: number; inHead: boolean; target: Element };
/** atTop: the list was at its top. decided: it is known whether this scrolls the list or drags the drawer. */
type ListGesture = Gesture & { atTop: boolean; decided: boolean };

const FLICK = 0.35; // pixels per millisecond
const QUIET_MS = 400; // the click that a browser may make after a touch comes within this time

/** A tap on the handle or the header: closed → half → full → half. */
export const cycle = () => {
  const s = useApp.getState();
  s.setSnap(s.snap === SNAP.half ? SNAP.full : SNAP.half);
};

/** Which stop (SNAP) a drawer let go here ends at. */
function stopAfter(visible: number, speed: number, stops: number[]) {
  if (speed < -FLICK) {
    const higher = stops.findIndex((stop) => stop > visible + 8);
    return higher < 0 ? SNAP.full : higher;
  }
  if (speed > FLICK) {
    let lower = stops.length - 1;
    while (lower > 0 && stops[lower] >= visible - 8) lower--;
    return lower;
  }
  return stops.reduce((best, stop, i) => (Math.abs(stop - visible) < Math.abs(stops[best] - visible) ? i : best), 0);
}

type Parts = { sheet: HTMLElement; grab: HTMLElement; head: HTMLElement; list: HTMLElement };

/** Let the drawer be dragged. The answer stops it. */
export function makeDraggable({ sheet, grab, head, list }: Parts, position: SheetPosition) {
  let pointer: PointerGesture | null = null;
  let touch: ListGesture | null = null;
  // Until then a click is only the end of a touch that has done its work.
  let quietUntil = 0;
  let handleQuietUntil = 0; // the same, for a click on the handle

  /* ---------- moving and letting go ---------- */
  let frame = 0;
  let waiting: number | null = null; // how much to show at the next frame
  const showWaiting = () => {
    frame = 0;
    if (waiting !== null) position.show(waiting);
    waiting = null;
  };
  const gestureAt = (y: number): Gesture => ({
    startY: y,
    lastY: y,
    lastTime: performance.now(),
    speed: 0,
    startVisible: position.visible(),
    dragging: false,
  });
  const startDrag = () => {
    position.remeasure();
    sheet.classList.add("dragging");
    appElement().classList.add("sheet-dragging");
  };
  const follow = (gesture: Gesture, y: number) => {
    const now = performance.now();
    gesture.speed = (y - gesture.lastY) / Math.max(1, now - gesture.lastTime);
    if (now - gesture.lastTime > 80) gesture.speed *= 0.5; // the finger was resting
    gesture.lastY = y;
    gesture.lastTime = now;
    waiting = gesture.startVisible - (y - gesture.startY);
    if (!frame) frame = requestAnimationFrame(showWaiting);
  };
  const letGo = (speed: number) => {
    if (frame) {
      cancelAnimationFrame(frame);
      showWaiting();
    }
    sheet.classList.remove("dragging");
    appElement().classList.remove("sheet-dragging");
    const snap = stopAfter(position.visible(), speed, position.stops());
    const s = useApp.getState();
    if (s.snap === snap) position.moveTo(snap);
    else s.setSnap(snap);
  };

  /* ---------- the handle and the heading, and all of it while it is not full ---------- */
  const onPointerDown = (e: PointerEvent) => {
    quietUntil = handleQuietUntil = 0; // a new touch
    if (isWide() || e.button > 0 || pointer) return;
    const target = e.target as Element;
    if (target.closest("input,select,textarea,.menu")) return;
    const inHead = grab.contains(target) || head.contains(target);
    if (!inHead && useApp.getState().snap >= SNAP.full) return;
    pointer = { ...gestureAt(e.clientY), id: e.pointerId, startX: e.clientX, inHead, target };
  };
  const onPointerMove = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    if (!pointer.dragging) {
      const dx = Math.abs(e.clientX - pointer.startX);
      const dy = Math.abs(e.clientY - pointer.startY);
      if (dy < 6 && dx < 6) return;
      if (dx > dy * 1.2) {
        pointer = null; // sideways: not for the drawer
        return;
      }
      pointer.dragging = true;
      pointer.startY = e.clientY;
      pointer.lastY = e.clientY;
      pointer.startVisible = position.visible();
      startDrag();
      try {
        sheet.setPointerCapture(e.pointerId);
      } catch {}
    }
    if (e.cancelable) e.preventDefault();
    follow(pointer, e.clientY);
  };
  const onPointerEnd = (e: PointerEvent) => {
    if (!pointer || e.pointerId !== pointer.id) return;
    const { dragging, speed, inHead, target } = pointer;
    pointer = null;
    if (dragging) {
      quietUntil = performance.now() + QUIET_MS;
      letGo(e.type === "pointercancel" ? 0 : speed);
      return;
    }
    // (The handle is a button, but not every tap makes a click: a browser swallows the one right after a fling.)
    if (e.type === "pointerup" && inHead && (target.closest("#handle") || !target.closest("button,a,label"))) {
      handleQuietUntil = performance.now() + QUIET_MS;
      cycle();
    }
  };
  const onClick = (e: MouseEvent) => {
    const onHandle = (e.target as Element).closest("#handle");
    if (performance.now() < (onHandle ? Math.max(quietUntil, handleQuietUntil) : quietUntil)) {
      quietUntil = handleQuietUntil = 0;
      e.preventDefault();
      e.stopPropagation();
    }
  };

  /* ---------- the list of a full drawer ---------- */
  const onTouchStart = (e: TouchEvent) => {
    touch = null;
    if (isWide() || useApp.getState().snap < SNAP.full || e.touches.length > 1) return;
    touch = { atTop: list.scrollTop <= 0, ...gestureAt(e.touches[0].clientY), decided: false };
  };
  const onTouchMove = (e: TouchEvent) => {
    if (!touch) return;
    const y = e.touches[0].clientY;
    const dy = y - touch.startY;
    if (!touch.decided) {
      if (dy === 0) return;
      touch.decided = true;
      if (!(touch.atTop && dy > 0 && list.scrollTop <= 0)) {
        touch = null; // the list scrolls
        return;
      }
      touch.dragging = true;
      touch.startY = y;
      touch.lastY = y;
      startDrag();
    }
    if (touch.dragging) {
      if (e.cancelable) e.preventDefault();
      follow(touch, y);
    }
  };
  const onTouchEnd = () => {
    if (touch?.dragging) {
      quietUntil = performance.now() + QUIET_MS;
      letGo(touch.speed);
    }
    touch = null;
  };

  sheet.addEventListener("pointerdown", onPointerDown);
  addEventListener("pointermove", onPointerMove, { passive: false });
  addEventListener("pointerup", onPointerEnd);
  addEventListener("pointercancel", onPointerEnd);
  sheet.addEventListener("click", onClick, true);
  list.addEventListener("touchstart", onTouchStart, { passive: true });
  list.addEventListener("touchmove", onTouchMove, { passive: false });
  list.addEventListener("touchend", onTouchEnd);
  list.addEventListener("touchcancel", onTouchEnd);
  return () => {
    sheet.removeEventListener("pointerdown", onPointerDown);
    removeEventListener("pointermove", onPointerMove);
    removeEventListener("pointerup", onPointerEnd);
    removeEventListener("pointercancel", onPointerEnd);
    sheet.removeEventListener("click", onClick, true);
    list.removeEventListener("touchstart", onTouchStart);
    list.removeEventListener("touchmove", onTouchMove);
    list.removeEventListener("touchend", onTouchEnd);
    list.removeEventListener("touchcancel", onTouchEnd);
  };
}
