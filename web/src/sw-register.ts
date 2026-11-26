// Registers the service worker, keeps the map and photos saved for offline use (downloaded after start-up, never on
// metered/data-saver connections), and switches to a new app version quietly the next time the app is in the background.
import { t, tn } from "./i18n";
import { useApp } from "./data/store";
import { TRIP } from "./lib/trip";
import { mediaUrls } from "../../lib/tiles.js";

/** What to keep offline, from the app's own copy of the trip (so the service worker needs no request for the list). */
const offlineMedia = () => { const ps = [...useApp.getState().places.values()]; return mediaUrls(TRIP.offline, ps.map((p) => p.img), ps.map((p) => p.imgs), TRIP.mapStyle); };
/** Once the trip is loaded (from this phone's copy or the network). */
const whenLoaded = (go: () => void) => {
  if (useApp.getState().loaded) return go();
  const off = useApp.subscribe((s) => { if (s.loaded) { off(); setTimeout(go, 0); } });
};

export function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  addEventListener("load", async () => {
    try {
      const reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      // Don't compete with start-up, and don't spend mobile data when the phone says to save it.
      const precache = () => {
        const c = (navigator as any).connection;
        if (c?.saveData || c?.type === "cellular" && localStorage.getItem("pt.offline") !== "1" && !confirmCellular()) return;
        const go = () => whenLoaded(() => (reg.active || navigator.serviceWorker.controller)?.postMessage({ type: "sync-media", media: offlineMedia() }));
        "requestIdleCallback" in window ? (window as any).requestIdleCallback(go, { timeout: 5000 }) : setTimeout(go, 3000);
      };
      navigator.serviceWorker.addEventListener("message", (e) => {
        const d = e.data;
        if (d?.type === "media-progress" && d.final && d.fetched > 0) {
          let first = true;
          try { first = localStorage.getItem("pt.offline") !== "1"; localStorage.setItem("pt.offline", "1"); } catch {}
          useApp.getState().toast(first ? t("Saved for offline: map and photos ✓") : tn(d.fetched, "Updated {n} photo", "Updated {n} photos"));
        }
      });
      if (navigator.serviceWorker.controller || reg.active) precache(); // (a hard reload has no controller, but a worker)
      else navigator.serviceWorker.addEventListener("controllerchange", precache, { once: true });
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
  });
}

// The first download of the trip's map and photos on mobile data: only when the person agrees, once.
function confirmCellular() {
  try { const v = localStorage.getItem("pt.cellularOk"); if (v) return v === "1"; } catch {}
  const ok = confirm(t("Save the trip's map and all its photos on this phone for offline use? It's a large download on mobile data. (It happens by itself on Wi-Fi.)"));
  try { localStorage.setItem("pt.cellularOk", ok ? "1" : "0"); } catch {} // asked once; on Wi-Fi it always happens
  return ok;
}
