// Registers the service worker (one for the whole site) and switches to a new app version quietly the next time the app is
// in the background. The photos kept for offline use: data/media.ts.
import { useApp } from "./data/store";
import { reloadWouldLoseWork } from "./lib/editing";

/** So soon after the app was opened, and before the first touch, a new version may take over in front of the person. */
const OPENING_MS = 15_000;

/** Run this once, as soon as the app is in the background: now, if it already is. */
function whenHidden(run: () => void) {
  if (document.visibilityState === "hidden") return run();
  document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && run(), { once: true });
}
/** Run this once, when the form that is open now has been left. */
function whenDoneEditing(run: () => void) {
  const stop = useApp.subscribe(() => {
    if (reloadWouldLoseWork()) return;
    stop();
    run();
  });
}

/** Looks for a new version whenever the app comes back to the front. The answer: whether the app is just opening. */
function watchOpenings(registration: ServiceWorkerRegistration) {
  let shownAt = 0;
  let touched = false;
  const opened = () => {
    shownAt = performance.now();
    touched = false;
    addEventListener("pointerdown", () => (touched = true), { once: true, capture: true });
  };
  opened();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    opened();
    registration.update().catch(() => {});
  });
  return () => performance.now() - shownAt < OPENING_MS && !touched;
}

/** Loads the page again when a new version has taken over, but never while somebody uses it. */
function switchVersions(isOpening: () => boolean) {
  let reloading = false;
  // Never in the middle of an edit: what was typed would be lost. Then: when the edit is done.
  const reload = () => {
    if (reloading) return;
    if (reloadWouldLoseWork()) return whenDoneEditing(() => whenHidden(reload));
    reloading = true;
    location.reload();
  };
  // A page that came from the server itself, as on a phone's first visit, is already the newest: its first worker changes nothing.
  let isFirst = !navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloading) return;
    if (isFirst) {
      isFirst = false;
      return;
    }
    // Found while the app is just opening: switch now, so the phone shows the new version on this opening, not the one after.
    if (isOpening()) reload();
    else whenHidden(reload);
  });
}

/** Start the service worker (sw.template.js), and use a new version of the app when it is safe to. */
export function registerSW() {
  if (!("serviceWorker" in navigator)) return;
  const start = async () => {
    try {
      const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      switchVersions(watchOpenings(registration));
    } catch (e) {
      console.warn("sw", e);
    }
  };
  if (document.readyState === "complete") start();
  else addEventListener("load", start);
}
