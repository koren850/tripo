// Registers the service worker (one for the whole site) and switches to a new app version quietly the next time the app is
// in the background. The photos kept for offline use: data/media.ts.
import { useApp } from "./data/store";

export function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const go = async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      // Look for a new version whenever the app comes back to the front.
      let shownAt = performance.now(), touched = false;
      addEventListener("pointerdown", () => { touched = true; }, { once: true, capture: true });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible") return;
        shownAt = performance.now(); touched = false;
        addEventListener("pointerdown", () => { touched = true; }, { once: true, capture: true });
        reg.update().catch(() => {});
      });
      // A new version took over: reload quietly the next time the app is in the background (never mid-use).
      // Not on a phone's first visit (offline mode just switched on: the page is already the newest).
      let refreshing = !navigator.serviceWorker.controller && !reg.active;
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        if (refreshing) { refreshing = false; return; }
        // Never in the middle of an edit (a place form or the brief): their typed text would be lost. Then: when the edit is done.
        const editing = () => !!document.querySelector("#app form, #bt");
        const go = () => {
          if (refreshing) return;
          if (editing()) { const off = useApp.subscribe(() => { if (!editing()) { off(); document.visibilityState === "hidden" ? go() : document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && go(), { once: true }); } }); return; }
          refreshing = true; location.reload();
        };
        // Found while the app is just opening (nothing touched yet): switch now, so the phone shows the new version
        // on this opening, not the one after.
        if (document.visibilityState === "hidden" || (performance.now() - shownAt < 15_000 && !touched)) go();
        else document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && go(), { once: true });
      });
    } catch (e) { console.warn("sw", e); }
  };
  if (document.readyState === "complete") go(); else addEventListener("load", go);
}
