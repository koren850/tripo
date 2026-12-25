// Three things that browsers of a few years ago lack, added only where they are missing. main.tsx imports this first, so the
// rest of the app uses them as if every browser had them.
//   AbortSignal.timeout         missing before Safari and iOS 16, Chrome 103, Firefox 100: every request would fail
//   AbortSignal throwIfAborted  missing before Chrome 100: saving the map would fail
//   Element.checkVisibility     missing before Safari and iOS 17.4, Chrome 105, Firefox 106: opening a place would fail
// The app itself needs Safari or iOS 15.4, Chrome 98 or Firefox 98 (static/start.js tells older ones so). When that becomes
// iOS 17.4 or newer, this file can go.

if (!("timeout" in AbortSignal))
  Object.assign(AbortSignal, {
    timeout(ms: number) {
      const stop = new AbortController();
      setTimeout(() => stop.abort(new DOMException("The time is over", "TimeoutError")), ms);
      return stop.signal;
    },
  });

if (!("throwIfAborted" in AbortSignal.prototype))
  Object.assign(AbortSignal.prototype, {
    throwIfAborted(this: AbortSignal) {
      if (this.aborted) throw this.reason;
    },
  });

/** Whether an element shows, as far as lib/focus.ts asks: it has a box, and neither it nor anything around it hides it. */
function checkVisibility(this: Element, { visibilityProperty = false, opacityProperty = false } = {}) {
  if (!this.isConnected || !this.getClientRects().length) return false; // (display: none, also of something around it)
  // An element takes "visibility" over from what is around it, unless it has its own: so its own value says it all.
  if (visibilityProperty && getComputedStyle(this).visibility !== "visible") return false;
  if (opacityProperty)
    for (let el: Element | null = this; el; el = el.parentElement)
      if (getComputedStyle(el).opacity === "0") return false;
  return true;
}
if (typeof Element !== "undefined" && !("checkVisibility" in Element.prototype))
  Object.assign(Element.prototype, { checkVisibility });

export {}; // (a module, though it has nothing to give)
